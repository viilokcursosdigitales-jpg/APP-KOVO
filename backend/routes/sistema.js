'use strict';

/**
 * Estado del sistema: capacidad, límites y fallos que pueden dejar a Kovo (o a sus clientes) sin servicio.
 *
 *   GET /api/sistema          → medidores, conexiones de clientes y alertas (guardado 60 s)
 *   GET /api/sistema?nuevo=1  → vuelve a medir
 *
 * Solo para el dueño de la herramienta y solo dentro de su empresa Kovo. Todo son lecturas.
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const { ENCRYPTED_SQL } = require('../db/encryptStoredTokens');

const FOUNDER_EMAIL = 'cavimo25@gmail.com';
const KOVO_ORG_ID = 14;
const CACHE_MS = 60_000;
const MB = 1024 * 1024;

/** Límites del plan contratado. Si se cambia de plan, se ajustan en las variables de entorno de Render. */
function limits() {
  return {
    dbMb: Number(process.env.DB_LIMIT_MB) || 500,
    memoryMb: Number(process.env.SERVER_MEMORY_MB) || 512,
  };
}

/** Fechas de retiro publicadas por Meta para versiones de su API. */
const META_VERSION_END = { 'v21.0': '2027-01-21' };

const TABLE_NAMES = {
  presentation_files: 'Presentaciones',
  org_files: 'Archivos',
  pancake_conversations: 'Conversaciones de WhatsApp',
  dropi_orders: 'Pedidos de Dropi',
  meta_daily_snapshots: 'Historial de Meta',
  organizations: 'Empresas y logos',
  order_change_logs: 'Historial de cambios en pedidos',
};

function levelFor(pct, warnAt, criticalAt) {
  if (pct >= criticalAt) return 'critical';
  if (pct >= warnAt) return 'warning';
  return 'ok';
}

const daysUntil = (isoDate) => Math.ceil((new Date(`${isoDate}T00:00:00Z`).getTime() - Date.now()) / 86_400_000);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Una consulta que falla (tabla que aún no existe, etc.) no debe tumbar todo el informe. */
async function safeRows(pool, sql, params = []) {
  try {
    return (await pool.query(sql, params)).rows;
  } catch (e) {
    console.warn('[sistema]', e.message);
    return null;
  }
}

async function buildReport({ pool, proofsDir, mailConfigured, shopifyApiVersion, metaGraphVersion }) {
  const alerts = [];
  const add = (id, level, title, detail, action) => alerts.push({ id, level, title, detail, action });
  const lim = limits();

  const startedAt = Date.now();
  await pool.query('SELECT 1');
  const dbMs = Date.now() - startedAt;

  // ── Capacidad ────────────────────────────────────────────────────────────
  const [sizes] = (await safeRows(
    pool,
    `SELECT pg_database_size(current_database())::bigint AS bytes,
            current_setting('max_connections')::int AS max_conn,
            (SELECT count(*)::int FROM pg_stat_activity WHERE backend_type = 'client backend') AS conn`,
  )) || [null];
  const meters = [];
  if (sizes) {
    const usedMb = Number(sizes.bytes) / MB;
    const pct = (usedMb / lim.dbMb) * 100;
    meters.push({
      id: 'db',
      label: 'Base de datos',
      provider: 'Supabase',
      used: Math.round(usedMb * 10) / 10,
      max: lim.dbMb,
      unit: 'MB',
      pct,
      level: levelFor(pct, 70, 85),
      help: 'Pedidos, usuarios, empresas y presentaciones. Si se llena, la base queda en solo lectura y nadie puede guardar.',
    });
    if (pct >= 70) {
      add(
        'db-llena',
        levelFor(pct, 70, 85),
        `La base de datos está al ${Math.round(pct)} %`,
        `Usa ${Math.round(usedMb)} MB de ${lim.dbMb} MB.`,
        'Sube el plan de Supabase o borra información antigua antes de llegar al 100 %.',
      );
    }

    const connPct = (sizes.conn / sizes.max_conn) * 100;
    meters.push({
      id: 'conexiones',
      label: 'Conexiones a la base',
      provider: 'Supabase',
      used: sizes.conn,
      max: sizes.max_conn,
      unit: '',
      pct: connPct,
      level: levelFor(connPct, 70, 90),
      help: 'Canales abiertos entre KOVO y su base de datos (no son Meta ni Dropi). Si se agotan, la app muestra errores.',
    });
    if (connPct >= 70) {
      add('conexiones', levelFor(connPct, 70, 90), 'Muchas conexiones abiertas a la base', `${sizes.conn} de ${sizes.max_conn}.`, 'Revisa si hay procesos atascados o sube el plan de Supabase.');
    }
  }

  const memMb = process.memoryUsage().rss / MB;
  const memPct = (memMb / lim.memoryMb) * 100;
  meters.push({
    id: 'memoria',
    label: 'Memoria del servidor',
    provider: 'Render',
    used: Math.round(memMb),
    max: lim.memoryMb,
    unit: 'MB',
    pct: memPct,
    level: levelFor(memPct, 75, 90),
    help: 'Si se llena, el servidor se reinicia y la app deja de responder unos minutos.',
  });
  if (memPct >= 75) {
    add('memoria', levelFor(memPct, 75, 90), `La memoria del servidor está al ${Math.round(memPct)} %`, `Usa ${Math.round(memMb)} MB de ${lim.memoryMb} MB.`, 'Sube la instancia en Render.');
  }

  if (dbMs > 2000) {
    add('db-lenta', 'warning', 'La base de datos responde lento', `Tardó ${(dbMs / 1000).toFixed(1)} s en contestar.`, 'Si se repite, revisa el estado de Supabase.');
  }

  const tableRows =
    (await safeRows(
      pool,
      `SELECT relname AS name, pg_total_relation_size(relid)::bigint AS bytes
         FROM pg_catalog.pg_statio_user_tables WHERE schemaname = 'public'
        ORDER BY bytes DESC LIMIT 5`,
    )) || [];
  const tables = tableRows.map((t) => ({ name: TABLE_NAMES[t.name] || t.name, mb: Math.round((Number(t.bytes) / MB) * 100) / 100 }));

  const [totals] = (await safeRows(
    pool,
    `SELECT (SELECT count(*)::int FROM organizations WHERE deleted_at IS NULL) AS orgs,
            (SELECT count(*)::int FROM users) AS users`,
  )) || [null];

  // ── Conexiones de los clientes ───────────────────────────────────────────
  const sources = [
    { id: 'meta', label: 'Meta (anuncios)', table: 'meta_connections', hasError: false, staleHours: null },
    { id: 'dropi', label: 'Dropi', table: 'dropi_connections', hasError: true, staleHours: 4 },
    { id: 'pancake', label: 'Pancake (WhatsApp)', table: 'pancake_connections', hasError: true, staleHours: 3 },
    { id: 'shopify', label: 'Shopify', table: 'shopify_connections', hasError: false, staleHours: null },
    { id: 'shopify2', label: 'Shopify (app propia)', table: 'shopify_connections_v2', hasError: false, staleHours: null },
    { id: 'whop', label: 'Whop', table: 'whop_data_connections', hasError: true, staleHours: null },
  ];
  const integrations = [];
  for (const s of sources) {
    const rows = await safeRows(
      pool,
      `SELECT c.organization_id AS org_id, o.name AS org, c.status
              ${s.hasError ? ', c.last_error, c.last_sync_at' : ''}
              ${s.id === 'meta' ? ', c.token_expires_at, c.disconnect_reason' : ''}
         FROM ${s.table} c JOIN organizations o ON o.id = c.organization_id AND o.deleted_at IS NULL`,
    );
    if (!rows) continue;
    const problems = [];
    let connected = 0;
    for (const r of rows) {
      // «disconnected» es una desconexión hecha a propósito: no es un fallo.
      if (r.status === 'disconnected') continue;
      let problem = null;
      if (r.status !== 'connected') problem = 'La conexión está en error';
      else if (r.last_error) problem = 'La última sincronización falló';
      else if (s.staleHours && r.last_sync_at && Date.now() - new Date(r.last_sync_at).getTime() > s.staleHours * 3_600_000) {
        problem = `Sin sincronizar hace más de ${s.staleHours} horas`;
      } else if (s.id === 'meta' && r.token_expires_at) {
        const left = Math.ceil((new Date(r.token_expires_at).getTime() - Date.now()) / 86_400_000);
        if (left <= 0) problem = 'El permiso de Meta venció';
        else if (left <= 10) problem = `El permiso de Meta vence en ${plural(left, 'día', 'días')}`;
      }
      if (r.status === 'connected') connected += 1;
      if (!problem) continue;
      const detail = String(r.last_error || r.disconnect_reason || '').slice(0, 200);
      problems.push({ org: r.org, problem, detail });
      add(
        `${s.id}-${r.org_id}-${problems.length}`,
        'warning',
        `${s.label}: ${r.org}`,
        detail ? `${problem}. ${detail}` : `${problem}.`,
        'Entra a esa empresa y vuelve a conectar la integración, o avisa al cliente.',
      );
    }
    integrations.push({ id: s.id, label: s.label, connected, problems });
  }

  const [snap] = (await safeRows(
    pool,
    `SELECT max(s.fetched_at) AS last,
            (SELECT count(*)::int FROM meta_connections WHERE status = 'connected') AS active
       FROM meta_daily_snapshots s`,
  )) || [null];
  if (snap && snap.active > 0 && snap.last && Date.now() - new Date(snap.last).getTime() > 36 * 3_600_000) {
    add('meta-diario', 'warning', 'El resumen diario de Meta no se está guardando', 'Han pasado más de 36 horas desde el último.', 'Revisa los registros del servidor en Render.');
  }

  // ── Funcionamiento ───────────────────────────────────────────────────────
  if (['1', 'true', 'yes', 'on'].includes(String(process.env.DISABLE_CRONS || '').trim().toLowerCase())) {
    add('tareas', 'critical', 'Las tareas automáticas están apagadas', 'No se sincroniza Dropi, Pancake ni Meta.', 'Quita DISABLE_CRONS en las variables de Render.');
  }
  if (!mailConfigured) {
    add('correo', 'critical', 'El envío de correos no está configurado', 'No salen códigos ni invitaciones.', 'Revisa RESEND_API_KEY en Render.');
  }

  const proofs =
    (await safeRows(
      pool,
      `SELECT payment_proof_rel_path AS p FROM commission_payment_cuts
        WHERE payment_proof_rel_path IS NOT NULL AND payment_proof_rel_path <> ''`,
    )) || [];
  const lost = proofs.filter((r) => !fs.existsSync(path.join(proofsDir, String(r.p)))).length;
  if (lost > 0) {
    add(
      'comprobantes',
      'warning',
      `${plural(lost, 'comprobante de pago perdido', 'comprobantes de pago perdidos')}`,
      'Se guardan en el disco de Render, que se borra con cada publicación.',
      'Vuelve a subirlos y pide que se guarden en la base de datos o en un almacenamiento externo.',
    );
  }

  // ── Privacidad y claves ──────────────────────────────────────────────────
  const [plain] = (await safeRows(
    pool,
    `SELECT (SELECT count(*)::int FROM shopify_connections WHERE access_token <> '' AND access_token !~ $1)
          + (SELECT count(*)::int FROM meta_connections WHERE access_token <> '' AND access_token !~ $1) AS n`,
    [ENCRYPTED_SQL],
  )) || [null];
  if (plain && plain.n > 0) {
    add('claves-sin-cifrar', 'warning', `${plural(plain.n, 'clave guardada sin cifrar', 'claves guardadas sin cifrar')}`, 'Son claves de Shopify o de Meta de tus clientes.', 'Se cifran al reiniciar el servidor; si siguen, revisa las claves de cifrado en Render.');
  }

  const dataRequests =
    (await safeRows(
      pool,
      `SELECT id, shop_domain, created_at FROM shopify_privacy_requests
        WHERE topic = 'customers/data_request' AND created_at > now() - interval '30 days' ORDER BY id`,
    )) || [];
  for (const r of dataRequests) {
    add(
      `datos-shopify-${r.id}`,
      'warning',
      `Shopify pide los datos de un comprador de ${r.shop_domain}`,
      `Llegó el ${new Date(r.created_at).toLocaleDateString('es-CO')}. Hay 30 días para responder.`,
      'Entrega al comerciante la información que KOVO tenga de ese comprador.',
    );
  }

  // ── Fechas que vencen ────────────────────────────────────────────────────
  const dates = [];
  const shopify = /^(\d{4})-(\d{2})$/.exec(String(shopifyApiVersion || ''));
  if (shopify) {
    // Shopify mantiene cada versión al menos 12 meses desde que sale.
    dates.push({ id: 'shopify-api', label: `Versión de Shopify ${shopifyApiVersion}`, date: `${Number(shopify[1]) + 1}-${shopify[2]}-01` });
  }
  if (META_VERSION_END[metaGraphVersion]) {
    dates.push({ id: 'meta-api', label: `Versión de Meta ${metaGraphVersion}`, date: META_VERSION_END[metaGraphVersion] });
  }
  for (const d of dates) {
    d.daysLeft = daysUntil(d.date);
    if (d.daysLeft <= 120) {
      add(
        d.id,
        d.daysLeft <= 30 ? 'critical' : 'warning',
        d.daysLeft > 0 ? `${d.label} vence en ${plural(d.daysLeft, 'día', 'días')}` : `${d.label} ya venció`,
        'Cuando se retira la versión, esa integración puede dejar de funcionar.',
        'Pide que se actualice la versión en KOVO.',
      );
    }
  }

  const order = { critical: 0, warning: 1 };
  alerts.sort((a, b) => order[a.level] - order[b.level]);

  return {
    generatedAt: new Date().toISOString(),
    meters,
    tables,
    totals: totals || null,
    server: { uptimeSeconds: Math.round(process.uptime()), dbMs },
    integrations,
    dates,
    alerts,
  };
}

function createSistemaRouter({ pool, verifyToken, scopeToOrganization, proofsDir, getMailTransportInfo, shopifyApiVersion, metaGraphVersion }) {
  const router = express.Router();
  let cache = null;

  router.use(verifyToken, scopeToOrganization, (req, res, next) => {
    const email = String(req.user?.email || '').trim().toLowerCase();
    if (email !== FOUNDER_EMAIL || Number(req.organizationId) !== KOVO_ORG_ID) {
      return res.status(403).json({ error: 'No tienes acceso a este módulo.' });
    }
    return next();
  });

  router.get('/', async (req, res) => {
    try {
      if (!cache || req.query.nuevo || Date.now() - cache.at > CACHE_MS) {
        const data = await buildReport({
          pool,
          proofsDir,
          mailConfigured: getMailTransportInfo().configured,
          shopifyApiVersion,
          metaGraphVersion,
        });
        cache = { at: Date.now(), data };
      }
      res.set('Cache-Control', 'no-store');
      return res.json(cache.data);
    } catch (e) {
      console.error('[sistema]', e);
      return res.status(500).json({ error: 'No se pudo revisar el sistema. La base de datos puede estar caída.' });
    }
  });

  return router;
}

module.exports = { createSistemaRouter, buildReport };

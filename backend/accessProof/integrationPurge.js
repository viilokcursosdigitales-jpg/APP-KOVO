'use strict';

/**
 * Borrado de lo importado por las integraciones cuando una empresa deja de tener acceso a Kovo:
 *  - a los 23 días sin acceso se le avisa por correo al dueño;
 *  - a los 30 días, y nunca antes de 7 días después de ese aviso, se borran conexiones y datos importados.
 * Sin aviso enviado no se borra nada. Si la empresa vuelve a pagar, la cuenta empieza de cero.
 * No toca lo que el usuario escribió en Kovo (finanzas, costos, gastos, archivos, etc.).
 */
const mail = require('../mailService');

const DELETE_AFTER_DAYS = 30;
const NOTICE_DAYS = 7;

const TABLES = [
  'pancake_conversations',
  'pancake_orders',
  'pancake_crm_leads',
  'pancake_pages',
  'pancake_connections',
  'dropi_orders',
  'dropi_connections',
  'meta_daily_snapshots',
  'meta_connections',
  'shopify_order_local_fields',
  'shopify_connections',
  'whop_data_connections',
  'drive_connections',
];

// $1 = días de prueba gratis, $2 = correos protegidos. GREATEST ignora los NULL; sin ninguna fecha, la empresa no entra.
const ENDED_AT = `GREATEST(o.subscription_expires_at, o.trial_started_at + make_interval(days => $1::int))`;
const NO_ACCESS = `
  NOT (lower(COALESCE(o.subscription_status, '')) = 'active' AND COALESCE(o.subscription_expires_at > now(), false))
  AND o.business_model IS DISTINCT FROM 'personal'
  AND NOT EXISTS (
    SELECT 1 FROM organization_members pm JOIN users pu ON pu.id = pm.user_id
     WHERE pm.organization_id = o.id AND pm.role = 'owner' AND lower(pu.email) = ANY($2::text[]))`;
const HAS_DATA = `(${TABLES.map((t) => `EXISTS (SELECT 1 FROM ${t} x WHERE x.organization_id = o.id)`).join(' OR ')})`;

async function runIntegrationPurge(pool, { trialDays, protectedEmails, send = mail.sendIntegrationPurgeWarningEmail }) {
  const params = [trialDays, protectedEmails.map((e) => String(e).toLowerCase())];
  const out = { warned: 0, purged: 0 };

  // Quien volvió a tener acceso pierde el aviso anterior: si cancela otra vez, se le avisa de nuevo
  await pool.query(
    `UPDATE organizations o SET integration_purge_warned_at = NULL
      WHERE o.integration_purge_warned_at IS NOT NULL
        AND (${ENDED_AT} > now() - interval '${DELETE_AFTER_DAYS - NOTICE_DAYS} days')`,
    [trialDays],
  );

  const due = await pool.query(
    `SELECT o.id, o.name, u.email, u.name AS owner_name,
            GREATEST(${ENDED_AT} + interval '${DELETE_AFTER_DAYS} days', now() + interval '${NOTICE_DAYS} days') AS delete_on
       FROM organizations o
       JOIN LATERAL (
         SELECT u.email, u.name FROM organization_members m JOIN users u ON u.id = m.user_id
          WHERE m.organization_id = o.id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1) u ON true
      WHERE o.integration_purge_warned_at IS NULL
        AND o.deleted_at IS NULL
        AND ${ENDED_AT} < now() - interval '${DELETE_AFTER_DAYS - NOTICE_DAYS} days'
        AND ${NO_ACCESS} AND ${HAS_DATA}
      ORDER BY o.id LIMIT 40`,
    params,
  );
  for (const o of due.rows) {
    try {
      const r = await send({ to: o.email, name: o.owner_name, company: o.name, deleteOn: o.delete_on });
      if (!r || !r.ok) continue;
      await pool.query('UPDATE organizations SET integration_purge_warned_at = now() WHERE id = $1', [o.id]);
      out.warned += 1;
    } catch (e) {
      console.error(`[purge-integraciones] aviso a la empresa ${o.id}:`, e.message);
    }
  }

  const ready = await pool.query(
    `SELECT o.id FROM organizations o
      WHERE o.integration_purge_warned_at < now() - interval '${NOTICE_DAYS} days'
        AND ${ENDED_AT} < now() - interval '${DELETE_AFTER_DAYS} days'
        AND ${NO_ACCESS} AND ${HAS_DATA}
      ORDER BY o.id LIMIT 20`,
    params,
  );
  for (const { id } of ready.rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Se vuelve a comprobar con la fila bloqueada, por si acaba de pagar
      const still = await client.query(
        `SELECT 1 FROM organizations o
          WHERE o.id = $3 AND ${ENDED_AT} < now() - interval '${DELETE_AFTER_DAYS} days' AND ${NO_ACCESS}
          FOR UPDATE OF o`,
        [...params, id],
      );
      if (still.rows.length) {
        for (const t of TABLES) await client.query(`DELETE FROM ${t} WHERE organization_id = $1`, [id]);
        await client.query('UPDATE organizations SET shopify_shop_domain = NULL, integration_purge_warned_at = NULL WHERE id = $1', [id]);
        out.purged += 1;
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(`[purge-integraciones] empresa ${id}:`, e.message);
    } finally {
      client.release();
    }
  }

  // Esta tabla no tiene borrado en cascada: quedan prospectos de empresas que ya no existen
  await pool.query('DELETE FROM pancake_crm_leads l WHERE NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = l.organization_id)');
  if (out.warned || out.purged) console.log(`[purge-integraciones] avisos: ${out.warned}, empresas limpiadas: ${out.purged}`);
  return out;
}

module.exports = { runIntegrationPurge, TABLES, DELETE_AFTER_DAYS, NOTICE_DAYS };

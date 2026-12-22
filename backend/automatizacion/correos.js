'use strict';

/**
 * Automatización de procesos · Correos automáticos.
 * El CRM de Pancake avisa a KOVO cuando cambia un prospecto (webhook del espacio de trabajo o acción «Enviar JSON API»).
 * KOVO lee el prospecto en el CRM, mira si su estado tiene una regla y le envía la plantilla de esa regla con el
 * servicio de envío que conectó la empresa (Brevo, Resend o SMTP). Cada empresa usa su propia cuenta y su dominio.
 *
 * auto_correo.config:
 *   { proveedor: 'brevo' | 'resend' | 'smtp', remitente_nombre, remitente_correo, responder_a,
 *     smtp: { host, port, secure, user }, zona_horaria,
 *     modo: 'prueba' | 'real', correos_prueba: [..],
 *     reglas: [{ id, status, plantilla, on }], plantillas: [{ id, nombre, asunto, cuerpo }] }
 * La clave (API key o contraseña SMTP) va cifrada en clave_enc y nunca vuelve a la pantalla.
 * Cada regla se envía una sola vez por prospecto (auto_correo_envios). Si el envío falla, se reintenta hasta 3 veces
 * (5, 15 y 45 min); para reintentar solo se guarda el id del prospecto y de la regla, no sus datos.
 */

const crypto = require('crypto');
const { encryptShopifyToken, decryptShopifyToken } = require('../shopifyTokenCrypto');
const { crmRequest, fetchLeads, fetchLeadStatuses, statusResolver } = require('../pancake/pancakeCrm');

const PROVEEDORES = ['brevo', 'resend', 'smtp'];
const MAX_INTENTOS = 3;
const ESPERA_MIN = [5, 15, 45];
const TIMEOUT_MS = 20_000;
const MAX_REGLAS = 20;
const MAX_PLANTILLAS = 20;

const nuevoToken = () => crypto.randomBytes(24).toString('base64url');
const nuevoId = () => crypto.randomBytes(6).toString('hex');
const norm = (v) => String(v == null ? '' : v).normalize('NFC').trim().toLowerCase();
const esCorreo = (v) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(v || '').trim());
const texto = (v, max) => String(v == null ? '' : v).slice(0, max);

function configPorDefecto() {
  return {
    proveedor: 'brevo',
    remitente_nombre: '',
    remitente_correo: '',
    responder_a: '',
    smtp: { host: '', port: 587, secure: false, user: '' },
    zona_horaria: 'America/Bogota',
    modo: 'prueba',
    correos_prueba: [],
    reglas: [],
    plantillas: [],
  };
}

function limpiarConfig(input) {
  const c = input && typeof input === 'object' ? input : {};
  const base = configPorDefecto();
  const smtp = c.smtp && typeof c.smtp === 'object' ? c.smtp : {};
  const plantillas = (Array.isArray(c.plantillas) ? c.plantillas : [])
    .filter((p) => p && typeof p === 'object')
    .slice(0, MAX_PLANTILLAS)
    .map((p) => ({
      id: /^[a-z0-9]{4,24}$/i.test(String(p.id || '')) ? String(p.id) : nuevoId(),
      nombre: texto(p.nombre, 120).trim() || 'Plantilla sin nombre',
      asunto: texto(p.asunto, 300),
      cuerpo: texto(p.cuerpo, 20000),
    }));
  const ids = new Set(plantillas.map((p) => p.id));
  const reglas = (Array.isArray(c.reglas) ? c.reglas : [])
    .filter((r) => r && typeof r === 'object')
    .slice(0, MAX_REGLAS)
    .map((r) => ({
      id: /^[a-z0-9]{4,24}$/i.test(String(r.id || '')) ? String(r.id) : nuevoId(),
      status: texto(r.status, 120),
      plantilla: ids.has(String(r.plantilla || '')) ? String(r.plantilla) : '',
      on: Boolean(r.on),
    }));
  let zona = String(c.zona_horaria || base.zona_horaria);
  try {
    new Intl.DateTimeFormat('es', { timeZone: zona });
  } catch {
    zona = base.zona_horaria;
  }
  return {
    proveedor: PROVEEDORES.includes(c.proveedor) ? c.proveedor : base.proveedor,
    remitente_nombre: texto(c.remitente_nombre, 120).replace(/[<>"\r\n]/g, '').trim(),
    remitente_correo: esCorreo(c.remitente_correo) ? String(c.remitente_correo).trim() : '',
    responder_a: esCorreo(c.responder_a) ? String(c.responder_a).trim() : '',
    smtp: {
      host: texto(smtp.host, 200).trim(),
      port: Math.min(65535, Math.max(1, parseInt(smtp.port, 10) || 587)),
      secure: Boolean(smtp.secure),
      user: texto(smtp.user, 200).trim(),
    },
    zona_horaria: zona,
    modo: c.modo === 'real' ? 'real' : 'prueba',
    correos_prueba: [...new Set([].concat(c.correos_prueba || []).map((t) => String(t).trim().toLowerCase()).filter(esCorreo))].slice(0, 10),
    reglas,
    plantillas,
  };
}

// ---------------------------------------------------------------- plantillas

const ALIAS = { nombre: 'name', correo: 'email', telefono: 'phone_number', 'teléfono': 'phone_number' };
const escapar = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/** Valor legible de un campo del prospecto: listas unidas, fechas en la zona horaria de la empresa. */
function valorLegible(v, zona) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x) => valorLegible(x, zona)).filter(Boolean).join(', ');
  if (typeof v === 'object') return String(v.value || v.name || v.text || '');
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    // El CRM guarda las fechas en UTC aunque no lleven «Z».
    const d = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString('es', { timeZone: zona, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
    }
  }
  return s;
}

/** Sustituye {{variable}} por el dato del prospecto. Variables: nombre, correo, telefono o el código de cualquier campo. */
function rellenar(plantilla, lead, zona, { html = false } = {}) {
  return String(plantilla || '').replace(/\{\{\s*([\wÀ-ÿ.-]+)\s*\}\}/g, (_, nombre) => {
    const key = ALIAS[norm(nombre)] || nombre;
    let v = lead ? lead[key] : '';
    if (key === 'name' && v) v = String(v).trim();
    const out = valorLegible(v, zona);
    return html ? escapar(out) : out;
  });
}

/** Cuerpo en texto plano → HTML sencillo: párrafos por línea en blanco, saltos de línea y **negrita**. */
function cuerpoHtml(cuerpo, lead, zona) {
  const lleno = rellenar(escapar(cuerpo), lead, zona, { html: true });
  const parrafos = lleno.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const html = parrafos.map((p) => `<p style="margin:0 0 14px">${p.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')}</p>`).join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2433;max-width:620px">${html}</div>`;
}

function componer(plantilla, lead, zona) {
  return {
    asunto: rellenar(plantilla.asunto, lead, zona).replace(/[\r\n]+/g, ' ').trim() || plantilla.nombre,
    html: cuerpoHtml(plantilla.cuerpo, lead, zona),
    texto: rellenar(plantilla.cuerpo, lead, zona).replace(/\*\*(.+?)\*\*/g, '$1'),
  };
}

// ---------------------------------------------------------------- envío

async function postJson(url, headers, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
  } catch {
    throw new Error('No se pudo contactar con el servicio de envío');
  } finally {
    clearTimeout(timer);
  }
  const json = await res.json().catch(() => null);
  return { res, json };
}

/** Envía un correo con el servicio de la empresa. Devuelve el id del mensaje; lanza error con un motivo legible. */
async function enviar(config, clave, { para, asunto, html, texto: txt }) {
  if (!clave) throw new Error('Falta la clave del servicio de envío');
  if (!config.remitente_correo) throw new Error('Falta el correo del remitente');
  const nombre = config.remitente_nombre || config.remitente_correo;
  const responder = config.responder_a || config.remitente_correo;
  if (config.proveedor === 'brevo') {
    const { res, json } = await postJson('https://api.brevo.com/v3/smtp/email', { 'api-key': clave }, {
      sender: { name: nombre, email: config.remitente_correo },
      to: [{ email: para.email, ...(para.nombre ? { name: para.nombre } : {}) }],
      replyTo: { email: responder },
      subject: asunto,
      htmlContent: html,
      textContent: txt,
    });
    if (!res.ok) {
      const motivo = (json && json.message) || `respuesta ${res.status}`;
      // Brevo también contesta 401 cuando no reconoce la IP: se muestra su motivo para no confundirlo con una clave mala.
      let why = motivo;
      if (res.status === 401) {
        if (/\bIP\b/i.test(motivo)) why = `Brevo bloqueó la IP del servidor de KOVO (${motivo})`;
        else if (/^xsmtpsib-/i.test(clave)) why = 'pegaste una clave SMTP (xsmtpsib-); hace falta una clave de API (xkeysib-)';
        else why = `la clave de API no es válida (${motivo})`;
      }
      throw new Error(`Brevo: ${why}`);
    }
    return (json && json.messageId) || '';
  }
  if (config.proveedor === 'resend') {
    const { res, json } = await postJson('https://api.resend.com/emails', { Authorization: `Bearer ${clave}` }, {
      from: `${nombre} <${config.remitente_correo}>`,
      to: [para.email],
      reply_to: responder,
      subject: asunto,
      html,
      text: txt,
    });
    if (!res.ok) {
      const why = res.status === 401 || res.status === 403 ? (json && json.message) || 'la clave de API de Resend no es válida' : (json && json.message) || `respuesta ${res.status}`;
      throw new Error(`Resend: ${why}`);
    }
    return (json && json.id) || '';
  }
  if (!config.smtp.host || !config.smtp.user) throw new Error('Faltan el servidor o el usuario SMTP');
  const nodemailer = require('nodemailer');
  const transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure || config.smtp.port === 465,
    auth: { user: config.smtp.user, pass: clave },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
  try {
    const info = await transport.sendMail({
      from: { name: nombre, address: config.remitente_correo },
      to: para.nombre ? { name: para.nombre, address: para.email } : para.email,
      replyTo: responder,
      subject: asunto,
      html,
      text: txt,
    });
    return info.messageId || '';
  } catch (e) {
    const why = e && (e.responseCode === 535 || e.code === 'EAUTH') ? 'usuario o contraseña SMTP no válidos' : (e && e.message) || 'error desconocido';
    throw new Error(`SMTP: ${String(why).slice(0, 200)}`);
  }
}

// ---------------------------------------------------------------- CRM

async function conexionCrm(pool, orgId) {
  for (const table of ['pancake_connections', 'auto_conexiones']) {
    const q = await pool.query(`SELECT crm_config, crm_api_key_enc FROM ${table} WHERE organization_id = $1`, [orgId]);
    const row = q.rows[0];
    const workspaceId = row && row.crm_config && row.crm_config.workspace_id;
    if (row && row.crm_api_key_enc && workspaceId) return { workspaceId: String(workspaceId), apiKey: decryptShopifyToken(row.crm_api_key_enc) };
  }
  return null;
}

const claves = (o) => (o && typeof o === 'object' ? Object.keys(o).slice(0, 12).join(', ') : o === null ? 'null' : typeof o);

/**
 * Lee el prospecto por su id. La respuesta de /record no siempre trae el prospecto en «data» como dice la documentación:
 * se busca el objeto con ese id y, si no está, se recurre al listado de prospectos (el mismo que usa Cal.com → CRM).
 */
async function leerProspecto(auth, recordId) {
  const id = String(recordId);
  let pista = '';
  try {
    const json = await crmRequest(auth, `/record/${encodeURIComponent(id)}`, { params: { table_name: 'lead' }, entero: true });
    const d = json.data;
    const hit = [d, d && d.record, d && d.lead, d && d.data, d && d.entries, json.record, json.lead, json]
      .flat()
      .find((x) => x && typeof x === 'object' && String(x.id) === id);
    if (hit) return hit;
    pista = `respuesta: ${claves(json)}; data: ${claves(d)}`;
  } catch (e) {
    pista = e.message;
  }
  const lead = (await fetchLeads(auth)).find((l) => l && String(l.id) === id);
  if (lead) return lead;
  throw new Error(`no está entre los prospectos; ${pista}`);
}

/** Id del prospecto en el aviso del CRM: el webhook manda el registro; la acción «Enviar JSON API» puede envolverlo. */
function idDelAviso(body) {
  if (!body || typeof body !== 'object') return '';
  const cands = [body.id, body.record_id, body.data && body.data.id, body.record && body.record.id, body.lead && body.lead.id];
  const id = cands.find((x) => typeof x === 'string' || typeof x === 'number');
  return id == null ? '' : String(id).slice(0, 80);
}

/** Tabla del aviso, si la dice. Solo se atienden prospectos. */
function tablaDelAviso(body) {
  const t = body && (body.table_name || body.table || (body.data && body.data.table_name));
  return t ? String(t).toLowerCase() : '';
}

// ---------------------------------------------------------------- módulo

function createCorreos({ pool }) {
  async function fila(orgId) {
    const q = await pool.query('SELECT * FROM auto_correo WHERE organization_id = $1', [orgId]);
    if (q.rows[0]) return q.rows[0];
    const ins = await pool.query(
      `INSERT INTO auto_correo (organization_id, token, config) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (organization_id) DO UPDATE SET organization_id = EXCLUDED.organization_id RETURNING *`,
      [orgId, nuevoToken(), JSON.stringify(configPorDefecto())],
    );
    return ins.rows[0];
  }

  const clave = (row) => (row && row.clave_enc ? decryptShopifyToken(row.clave_enc) : '');

  async function registrar(orgId, f) {
    await pool.query(
      `INSERT INTO auto_actividad (organization_id, origen, evento, contacto, accion, resultado, detalle, record_id, intentos, proximo_intento, payload)
       VALUES ($1,'correo',$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [orgId, f.evento || 'correo', f.contacto || null, f.accion || null, f.resultado, f.detalle || null, f.record_id || null, f.intentos || 0, f.proximo || null, f.payload ? JSON.stringify(f.payload) : null],
    );
  }

  /**
   * Mira un prospecto y envía los correos de las reglas que le tocan. Devuelve cuántas filas de actividad dejó.
   * soloRegla: en un reintento, solo esa regla.
   */
  async function atenderProspecto(orgId, recordId, { soloRegla = null, intentos = 0, filaId = null, nota = () => {} } = {}) {
    const row = await fila(orgId);
    const config = limpiarConfig(row.config);
    const reglas = config.reglas.filter((r) => r.on && r.status && r.plantilla && (!soloRegla || r.id === soloRegla));
    if (!reglas.length) {
      nota('No hay ninguna regla activa');
      return 0;
    }
    const auth = await conexionCrm(pool, orgId);
    if (!auth) {
      nota('El CRM no está conectado en KOVO');
      return 0;
    }

    let motivo = '';
    const lead = await leerProspecto(auth, recordId).catch((e) => {
      motivo = e.message;
      return null;
    });
    if (!lead) {
      nota(`No se pudo leer el prospecto (${motivo})`);
      return 0;
    }
    const statuses = await fetchLeadStatuses(auth, { all: true });
    const estadoId = statusResolver(statuses, [lead]).idOf(lead.status);
    const estado = statuses.find((s) => s.id === estadoId);
    const contacto = String(lead.name || lead.email || '').trim().slice(0, 120) || null;
    let n = 0;
    const quien = contacto || 'El prospecto';
    const donde = `${quien} está en «${estado ? estado.name : lead.status || 'sin etapa'}»`;
    const tocan = reglas.filter((r) => r.status === estadoId);
    nota(tocan.length ? `${donde}: se revisó su regla` : `${donde}: esa etapa no tiene una regla activa`);

    for (const regla of tocan) {
      const plantilla = config.plantillas.find((p) => p.id === regla.plantilla);
      const etapa = estado ? estado.name : 'la etapa';
      const base = { evento: 'correo', contacto, record_id: String(lead.id) };
      const guardar = async (r) => {
        if (!filaId && r.resultado === 'omitido') {
          // El CRM avisa de cada cambio del prospecto: el mismo «omitido» no se repite en la actividad durante 6 horas.
          const ya = await pool.query(
            "SELECT 1 FROM auto_actividad WHERE organization_id=$1 AND origen='correo' AND record_id=$2 AND accion=$3 AND created_at > now() - interval '6 hours' LIMIT 1",
            [orgId, String(lead.id), r.accion],
          );
          if (ya.rows.length) return;
        }
        n += 1;
        if (filaId) {
          await pool.query(
            'UPDATE auto_actividad SET accion=$2, resultado=$3, detalle=$4, intentos=$5, proximo_intento=$6, payload=$7::jsonb, updated_at=now() WHERE id=$1',
            [filaId, r.accion, r.resultado, r.detalle || null, r.intentos || 0, r.proximo || null, r.payload ? JSON.stringify(r.payload) : null],
          );
        } else {
          await registrar(orgId, { ...base, ...r });
        }
      };

      const email = String(lead.email || '').trim();
      if (!esCorreo(email)) {
        await guardar({ accion: `Pasó a «${etapa}» pero no tiene correo`, resultado: 'omitido' });
        continue;
      }
      if (config.modo === 'prueba' && !config.correos_prueba.includes(email.toLowerCase())) {
        await guardar({ accion: `Modo prueba: ${email} no es un correo de prueba`, resultado: 'omitido' });
        continue;
      }
      // Una sola vez por prospecto y regla: se reserva antes de enviar para que dos avisos seguidos no envíen dos veces.
      const reserva = await pool.query(
        'INSERT INTO auto_correo_envios (organization_id, regla_id, record_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING record_id',
        [orgId, regla.id, String(lead.id)],
      );
      if (!reserva.rows.length) {
        nota(`${donde}: ya se le envió «${plantilla.nombre}», no se repite`);
        if (!filaId) continue; // aviso repetido del CRM: ya se envió, no ensucia la actividad
        await guardar({ accion: `Ya se le envió «${plantilla.nombre}»: no se repite`, resultado: 'omitido' });
        continue;
      }
      try {
        const correo = componer(plantilla, lead, config.zona_horaria);
        await enviar(config, clave(row), { para: { email, nombre: String(lead.name || '').trim() }, asunto: correo.asunto, html: correo.html, texto: correo.texto });
        await guardar({ accion: `Envió «${plantilla.nombre}» (pasó a «${etapa}»)`, resultado: 'ok' });
      } catch (e) {
        await pool.query('DELETE FROM auto_correo_envios WHERE organization_id=$1 AND regla_id=$2 AND record_id=$3', [orgId, regla.id, String(lead.id)]);
        const k = intentos + 1;
        const otra = k < MAX_INTENTOS;
        await guardar({
          accion: otra ? `No se pudo enviar «${plantilla.nombre}» → reintentará` : `No se pudo enviar «${plantilla.nombre}» (3 intentos)`,
          resultado: 'error',
          detalle: e.message,
          intentos: k,
          proximo: otra ? new Date(Date.now() + ESPERA_MIN[k - 1] * 60000) : null,
          payload: otra ? { record_id: String(lead.id), regla: regla.id } : null,
        });
      }
    }
    return n;
  }

  /** Último aviso del CRM y qué se hizo con él: sin esto no se distingue «no llegó» de «llegó y no tocaba enviar». */
  async function anotarAviso(orgId, detalle) {
    await pool
      .query('UPDATE auto_correo SET ultimo_aviso = $2::jsonb WHERE organization_id = $1', [orgId, JSON.stringify({ fecha: new Date().toISOString(), detalle: texto(detalle, 600) })])
      .catch((e) => console.error('[correos] último aviso', orgId, e.message));
  }

  /** Aviso del CRM con el token de la empresa. Contesta enseguida; el trabajo sigue en segundo plano. */
  async function recibirCrm(token, body) {
    const q = await pool.query('SELECT organization_id FROM auto_correo WHERE token = $1', [String(token || '')]);
    const row = q.rows[0];
    if (!row) return { status: 404 };
    const orgId = row.organization_id;
    const recordId = idDelAviso(body);
    const tabla = tablaDelAviso(body);
    if (!recordId) {
      const campos = Object.keys(body && typeof body === 'object' ? body : {}).slice(0, 12).join(', ');
      await anotarAviso(orgId, campos ? `Llegó sin id de prospecto (campos: ${campos})` : 'Llegó vacío: el CRM comprobó la conexión');
      await registrar(orgId, { evento: 'prueba', accion: 'El CRM comprobó la conexión', resultado: 'ok' });
      return { status: 200 };
    }
    if (tabla && tabla !== 'lead') {
      await anotarAviso(orgId, `Era de otra tabla (${tabla.slice(0, 40)}), no de prospectos`);
      return { status: 200 };
    }
    setImmediate(async () => {
      let detalle = 'Recibido';
      try {
        await atenderProspecto(orgId, recordId, { nota: (t) => { detalle = t; } });
        // Solo nombres de campos, nunca los datos del prospecto.
        if (detalle.startsWith('No se pudo leer')) detalle = `${detalle} · campos del aviso: ${claves(body)}`;
      } catch (e) {
        detalle = `No se pudo revisar (${e.message})`;
        console.error('[correos] aviso', orgId, e.message);
      }
      await anotarAviso(orgId, detalle);
    });
    return { status: 200 };
  }

  async function reintentarPendientes() {
    const q = await pool.query(
      `SELECT id, organization_id, payload, intentos FROM auto_actividad
        WHERE origen = 'correo' AND proximo_intento IS NOT NULL AND proximo_intento <= now() AND payload IS NOT NULL
        ORDER BY proximo_intento LIMIT 20`,
    );
    for (const f of q.rows) {
      await pool.query('UPDATE auto_actividad SET proximo_intento = NULL WHERE id = $1', [f.id]);
      try {
        await atenderProspecto(f.organization_id, f.payload.record_id, { soloRegla: f.payload.regla, intentos: f.intentos, filaId: f.id });
      } catch (e) {
        console.error('[correos] reintento', f.id, e.message);
      }
    }
    return q.rows.length;
  }

  async function reintentarAhora(orgId, id) {
    const q = await pool.query("SELECT id, payload, intentos FROM auto_actividad WHERE id = $1 AND organization_id = $2 AND origen = 'correo'", [id, orgId]);
    const f = q.rows[0];
    if (!f || !f.payload) return null;
    await atenderProspecto(orgId, f.payload.record_id, { soloRegla: f.payload.regla, intentos: Math.min(f.intentos, MAX_INTENTOS - 1), filaId: f.id });
    return true;
  }

  async function vista(orgId) {
    const row = await fila(orgId);
    const out = {
      config: limpiarConfig(row.config),
      tieneClave: Boolean(row.clave_enc),
      token: row.token,
      ultimoAviso: row.ultimo_aviso || null,
      crm: { connected: false, statuses: [], fields: [], error: '' },
      actividad: [],
      erroresHoy: 0,
    };
    const auth = await conexionCrm(pool, orgId);
    if (auth) {
      out.crm.connected = true;
      try {
        out.crm.statuses = (await fetchLeadStatuses(auth, { all: true })).map((s) => ({ id: s.id, name: s.name }));
        const tablas = await crmRequest(auth, '/tables', { params: { table_name: 'lead' } });
        const tabla = (Array.isArray(tablas) ? tablas : []).find((t) => t && t.name === 'lead') || (Array.isArray(tablas) ? tablas[0] : null);
        const vistos = new Set();
        for (const s of (tabla && tabla.sections) || []) {
          for (const f of s.fields || []) {
            if (!f || !f.name || vistos.has(f.name)) continue;
            vistos.add(f.name);
            out.crm.fields.push({ name: String(f.name), label: String(f.label || f.display_name || f.title || f.name) });
          }
        }
      } catch (e) {
        out.crm.error = e.message;
      }
    }
    const a = await pool.query(
      `SELECT id, evento, contacto, accion, resultado, detalle, intentos, proximo_intento, (payload IS NOT NULL) AS puede_reintentar, created_at
         FROM auto_actividad WHERE organization_id = $1 AND origen = 'correo' ORDER BY created_at DESC LIMIT 50`,
      [orgId],
    );
    out.actividad = a.rows;
    const e = await pool.query("SELECT count(*)::int AS n FROM auto_actividad WHERE organization_id = $1 AND origen = 'correo' AND resultado = 'error' AND created_at > now() - interval '24 hours'", [orgId]);
    out.erroresHoy = e.rows[0].n;
    return out;
  }

  async function guardarConfig(orgId, input) {
    await fila(orgId);
    const config = limpiarConfig(input);
    await pool.query('UPDATE auto_correo SET config = $2::jsonb, updated_at = now() WHERE organization_id = $1', [orgId, JSON.stringify(config)]);
    return config;
  }

  async function guardarClave(orgId, valor) {
    await fila(orgId);
    const v = String(valor || '').trim();
    await pool.query('UPDATE auto_correo SET clave_enc = $2, updated_at = now() WHERE organization_id = $1', [orgId, v ? encryptShopifyToken(v) : null]);
  }

  async function nuevaDireccion(orgId) {
    await fila(orgId);
    await pool.query('UPDATE auto_correo SET token = $2, updated_at = now() WHERE organization_id = $1', [orgId, nuevoToken()]);
  }

  /** Correo de prueba al correo indicado, con el servicio y el remitente guardados. */
  async function enviarPrueba(orgId, para) {
    const row = await fila(orgId);
    const config = limpiarConfig(row.config);
    if (!esCorreo(para)) throw new Error('Escribe un correo válido para la prueba');
    await enviar(config, clave(row), {
      para: { email: String(para).trim() },
      asunto: 'Prueba de KOVO: tus correos automáticos funcionan',
      html: cuerpoHtml('Hola:\n\nSi lees esto, KOVO ya puede enviar correos automáticos con tu servicio de envío.\n\n**Responde a este correo** para comprobar que la respuesta te llega a donde esperas.', null, config.zona_horaria),
      texto: 'Si lees esto, KOVO ya puede enviar correos automáticos con tu servicio de envío. Responde a este correo para comprobar que la respuesta te llega a donde esperas.',
    });
  }

  /** Vista previa de una plantilla con un prospecto real del CRM (el más reciente, o el del correo indicado). */
  async function vistaPrevia(orgId, plantillaInput, correo) {
    const row = await fila(orgId);
    const config = limpiarConfig(row.config);
    const plantilla = { nombre: texto(plantillaInput && plantillaInput.nombre, 120), asunto: texto(plantillaInput && plantillaInput.asunto, 300), cuerpo: texto(plantillaInput && plantillaInput.cuerpo, 20000) };
    let lead = null;
    const auth = await conexionCrm(pool, orgId);
    if (auth) {
      const filter = esCorreo(correo) ? JSON.stringify({ search_all: String(correo).trim().toLowerCase() }) : undefined;
      const data = await crmRequest(auth, '/lead/records', { params: { view_id: 'all', filter } }).catch(() => null);
      const entries = (data && data.entries) || [];
      lead = (esCorreo(correo) ? entries.find((l) => norm(l.email) === norm(correo)) : entries[0]) || entries[0] || null;
    }
    const c = componer(plantilla, lead, config.zona_horaria);
    return {
      de: `${config.remitente_nombre || config.remitente_correo || 'Tu empresa'} <${config.remitente_correo || 'sin remitente'}>`,
      para: lead && lead.email ? String(lead.email) : '',
      contacto: lead ? String(lead.name || '') : '',
      asunto: c.asunto,
      html: c.html,
    };
  }

  return { vista, guardarConfig, guardarClave, nuevaDireccion, enviarPrueba, vistaPrevia, recibirCrm, reintentarPendientes, reintentarAhora, atenderProspecto };
}

module.exports = { createCorreos, limpiarConfig, rellenar, componer, cuerpoHtml, idDelAviso, enviar };

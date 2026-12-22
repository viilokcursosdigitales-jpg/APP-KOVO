'use strict';

/**
 * Automatización de procesos · Conectar CRM Pancake.
 * Cal.com avisa a KOVO (webhook) cuando alguien reserva, reprograma o cancela, y KOVO crea o actualiza el prospecto
 * en el CRM de Pancake de la empresa, con la conexión que ya está en Integraciones (pancake_connections).
 *
 * auto_conexiones.config:
 *   { modo: 'prueba' | 'real', telefonos_prueba: [..],
 *     recetas: { creada: { on, status }, reprogramada: { on, status }, cancelada: { on, status } },
 *     campos: { claveDeLaPregunta: nombreDelCampoDelCrm } }
 * status vacío = no cambiar el estado. Nunca se duplica: se busca antes por teléfono y por correo.
 * Si el CRM falla, la fila queda en error y se reintenta sola hasta 3 veces (cada 5, 15 y 45 min).
 */

const crypto = require('crypto');
const { decryptShopifyToken } = require('../shopifyTokenCrypto');
const { crmRequest, fetchLeadStatuses, statusResolver } = require('../pancake/pancakeCrm');

const EVENTOS = { BOOKING_CREATED: 'creada', BOOKING_RESCHEDULED: 'reprogramada', BOOKING_CANCELLED: 'cancelada' };
const EVENTO_LABEL = { creada: 'reserva', reprogramada: 'reprogramación', cancelada: 'cancelación' };
const MAX_INTENTOS = 3;
const ESPERA_MIN = [5, 15, 45];

// Preguntas que siempre trae una reserva (además de las del formulario de la empresa).
// «title» no es fijo: es un campo del formulario de Cal.com que la empresa puede renombrar (p. ej. «¿Qué tipo de negocio tienes?»).
const PREGUNTAS_FIJAS = [
  { key: 'name', label: 'Nombre' },
  { key: 'attendeePhoneNumber', label: 'Teléfono / WhatsApp' },
  { key: 'email', label: 'Correo' },
  { key: 'startTime', label: 'Fecha y hora de la cita' },
  { key: 'eventTitle', label: 'Nombre del evento' },
  { key: 'cancellationReason', label: 'Motivo de cancelación' },
];
const CAMPOS_POR_DEFECTO = { name: 'name', attendeePhoneNumber: 'phone_number', email: 'email' };
// Respuestas de Cal.com que no son del formulario de la empresa.
const IGNORAR = new Set(['location', 'guests', 'rescheduleReason', 'notes']);
// Campos del CRM que KOVO no debe escribir desde una reserva.
const CAMPOS_BLOQUEADOS = new Set([
  'id', 'display_id', 'v1id', 'status', 'owner', 'related_owner', 'created_by', 'modified_by', 'created_on', 'modified_on',
  'inserted_at', 'updated_at', 'pancake_customer', 'pancake_tag', 'file', 'source', 'interested_product',
]);

const nuevoToken = () => crypto.randomBytes(24).toString('base64url');
const digitos = (v) => String(v == null ? '' : v).replace(/\D/g, '');
/** Compara teléfonos por sus últimos 9 dígitos: así coinciden con o sin código de país. */
const mismoTelefono = (a, b) => {
  const x = digitos(a);
  const y = digitos(b);
  return x.length >= 7 && y.length >= 7 && x.slice(-9) === y.slice(-9);
};
const norm = (v) => String(v == null ? '' : v).normalize('NFC').trim().toLowerCase();

function configPorDefecto() {
  return {
    modo: 'prueba',
    telefonos_prueba: [],
    recetas: { creada: { on: true, status: '' }, reprogramada: { on: true, status: '' }, cancelada: { on: false, status: '' } },
    campos: { ...CAMPOS_POR_DEFECTO },
  };
}

function limpiarConfig(input) {
  const base = configPorDefecto();
  const c = input && typeof input === 'object' ? input : {};
  const out = {
    modo: c.modo === 'real' ? 'real' : 'prueba',
    telefonos_prueba: [...new Set([].concat(c.telefonos_prueba || []).map((t) => String(t).trim()).filter((t) => digitos(t).length >= 7))].slice(0, 10),
    recetas: {},
    campos: {},
  };
  for (const k of Object.keys(base.recetas)) {
    const r = (c.recetas && c.recetas[k]) || base.recetas[k];
    out.recetas[k] = { on: Boolean(r.on), status: String(r.status || '').slice(0, 120) };
  }
  const campos = c.campos && typeof c.campos === 'object' ? c.campos : base.campos;
  for (const [k, v] of Object.entries(campos).slice(0, 40)) {
    const key = String(k).slice(0, 120);
    const field = String(v || '').trim().slice(0, 120);
    if (key && field && !CAMPOS_BLOQUEADOS.has(field)) out.campos[key] = field;
  }
  return out;
}

/** Valor de una respuesta de Cal.com: unas versiones mandan { value, label } y otras el valor tal cual. */
function valorDe(r) {
  if (r == null) return '';
  const v = typeof r === 'object' && !Array.isArray(r) && 'value' in r ? r.value : r;
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? x.value || x.label || '' : x)).filter(Boolean).join(', ');
  if (v && typeof v === 'object') return v.value || v.optionValue || '';
  return String(v == null ? '' : v);
}

/** Lo que importa de un aviso de Cal.com, en plano. */
function leerReserva(body) {
  const p = (body && body.payload) || {};
  const responses = p.responses && typeof p.responses === 'object' ? p.responses : {};
  const attendee = (Array.isArray(p.attendees) && p.attendees[0]) || {};
  const respuestas = {};
  const preguntas = [];
  for (const [key, r] of Object.entries(responses)) {
    if (IGNORAR.has(key)) continue;
    const valor = valorDe(r);
    respuestas[key] = valor;
    if (!PREGUNTAS_FIJAS.some((f) => f.key === key)) preguntas.push({ key, label: String((r && r.label) || key).slice(0, 200) });
  }
  respuestas.name = respuestas.name || attendee.name || '';
  respuestas.email = respuestas.email || attendee.email || '';
  respuestas.attendeePhoneNumber = respuestas.attendeePhoneNumber || attendee.phoneNumber || '';
  respuestas.startTime = p.startTime || '';
  respuestas.eventTitle = p.title || '';
  respuestas.cancellationReason = p.cancellationReason || '';
  return { evento: EVENTOS[body && body.triggerEvent] || null, uid: p.uid || null, respuestas, preguntas };
}

/** Fecha en el formato que usa el CRM (sin zona): la hora de la cita en la zona de quien la organiza. */
function fechaCrm(iso, timeZone) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
        .formatToParts(d)
        .map((x) => [x.type, x.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}:${parts.second}`;
  } catch {
    return d.toISOString().slice(0, 19);
  }
}

/** Campos del prospecto en el CRM que se pueden llenar desde una reserva. */
async function camposDelCrm(auth) {
  const data = await crmRequest(auth, '/tables', { params: { table_name: 'lead' } });
  const tabla = (Array.isArray(data) ? data : []).find((t) => t && t.name === 'lead') || (Array.isArray(data) ? data[0] : null);
  const out = [];
  for (const s of (tabla && tabla.sections) || []) {
    for (const f of s.fields || []) {
      if (!f || !f.name || CAMPOS_BLOQUEADOS.has(f.name)) continue;
      const opciones = (Array.isArray(f.select_options) ? f.select_options : [])
        .map((o) => (o && typeof o === 'object' ? { id: o.id != null ? String(o.id) : '', value: String(o.value || o.name || o.label || '') } : { id: '', value: String(o) }))
        .filter((o) => o.value);
      out.push({ name: String(f.name), label: String(f.label || f.name).normalize('NFC'), type: f.type, opciones });
    }
  }
  return out;
}

/** Valor para un campo de selección: el texto de la opción que coincide (como hace el CRM con los estados). */
function valorParaCampo(campo, valor) {
  if (!campo || !campo.opciones || !campo.opciones.length) return valor;
  const hit = campo.opciones.find((o) => norm(o.value) === norm(valor) || (o.id && o.id === String(valor)));
  return hit ? hit.value : valor;
}

/** Busca el prospecto por teléfono y, si no aparece, por correo. */
async function buscarProspecto(auth, { telefono, correo }) {
  const tel = digitos(telefono);
  if (tel.length >= 7) {
    const data = await crmRequest(auth, '/lead/records', { params: { view_id: 'all', filter: JSON.stringify({ search_all: tel.slice(-9) }) } });
    const hit = ((data && data.entries) || []).find((l) => mismoTelefono(l.phone_number, tel));
    if (hit) return hit;
  }
  const mail = norm(correo);
  if (mail.includes('@')) {
    const data = await crmRequest(auth, '/lead/records', { params: { view_id: 'all', filter: JSON.stringify({ search_all: mail }) } });
    const hit = ((data && data.entries) || []).find((l) => norm(l.email) === mail);
    if (hit) return hit;
  }
  return null;
}

/** Credenciales del CRM: las de la conexión de Pancake y, si la empresa no tiene Pancake, las guardadas aparte. */
async function conexionCrm(pool, orgId) {
  for (const table of ['pancake_connections', 'auto_conexiones']) {
    const q = await pool.query(`SELECT crm_config, crm_api_key_enc FROM ${table} WHERE organization_id = $1`, [orgId]);
    const row = q.rows[0];
    const workspaceId = row && row.crm_config && row.crm_config.workspace_id;
    if (row && row.crm_api_key_enc && workspaceId) return { workspaceId: String(workspaceId), apiKey: decryptShopifyToken(row.crm_api_key_enc) };
  }
  return null;
}

/**
 * Aplica una reserva al CRM. Devuelve { resultado, accion, detalle, record_id }.
 * Lanza error solo si el CRM falla (para reintentar).
 */
async function aplicarReserva(pool, orgId, config, reserva, { timeZone } = {}) {
  const { evento, respuestas } = reserva;
  const receta = config.recetas[evento];
  if (!receta || !receta.on) return { resultado: 'omitido', accion: 'Receta apagada: no hizo nada' };
  if (config.modo === 'prueba' && !config.telefonos_prueba.some((t) => mismoTelefono(t, respuestas.attendeePhoneNumber))) {
    return { resultado: 'omitido', accion: 'Modo prueba: no es un teléfono de prueba' };
  }
  const auth = await conexionCrm(pool, orgId);
  if (!auth) return { resultado: 'error', accion: 'No hay CRM conectado', detalle: 'Conecta el CRM de Pancake en Integraciones.', final: true };

  const lead = await buscarProspecto(auth, { telefono: respuestas.attendeePhoneNumber, correo: respuestas.email });
  if (evento === 'cancelada' && !lead) return { resultado: 'omitido', accion: 'No encontró el prospecto en el CRM' };

  let campos = [];
  const usaCamposPropios = Object.values(config.campos).some((f) => !['name', 'phone_number', 'email'].includes(f));
  if (usaCamposPropios) campos = await camposDelCrm(auth);
  const porNombre = new Map(campos.map((c) => [c.name, c]));

  const body = {};
  if (lead) body.id = lead.id;
  for (const [pregunta, campo] of Object.entries(config.campos)) {
    let valor = respuestas[pregunta];
    if (valor == null || valor === '') continue;
    // En una cancelación solo se escribe el motivo; en una reprogramación, la nueva fecha (no se pisan los datos del prospecto).
    if (evento === 'cancelada' && pregunta !== 'cancellationReason') continue;
    if (evento === 'reprogramada' && lead && pregunta !== 'startTime') continue;
    if (pregunta === 'startTime') valor = fechaCrm(valor, timeZone);
    body[campo] = valorParaCampo(porNombre.get(campo), valor);
  }
  body.name = body.name || (lead && lead.name) || respuestas.name || respuestas.email || 'Reserva sin nombre';

  let estado = '';
  if (receta.status) {
    const statuses = await fetchLeadStatuses(auth, { all: true });
    const s = statuses.find((x) => x.id === receta.status);
    if (s) {
      body.status = statusResolver(statuses, lead ? [lead] : []).rawOf(s.id);
      estado = s.name;
    }
  }

  const data = await crmRequest(auth, '/lead/records', { body });
  const recordId = String((data && data.id) || (lead && lead.id) || '');
  const merged = data && data.action_type === 'merge';
  let accion;
  if (evento === 'creada') accion = lead || merged ? 'Ya existía → lo actualizó' : 'Creó el prospecto';
  else if (evento === 'reprogramada') accion = lead ? 'Actualizó la fecha de la cita' : 'No existía → creó el prospecto';
  else accion = 'Marcó la cancelación';
  if (estado) accion += ` en «${estado}»`;
  return { resultado: 'ok', accion, record_id: recordId };
}

function createAutomatizacion({ pool }) {
  async function conexion(orgId) {
    const q = await pool.query('SELECT * FROM auto_conexiones WHERE organization_id = $1', [orgId]);
    if (q.rows[0]) return q.rows[0];
    const ins = await pool.query(
      `INSERT INTO auto_conexiones (organization_id, token, config) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (organization_id) DO UPDATE SET organization_id = EXCLUDED.organization_id RETURNING *`,
      [orgId, nuevoToken(), JSON.stringify(configPorDefecto())],
    );
    return ins.rows[0];
  }

  async function registrar(orgId, fila) {
    const q = await pool.query(
      `INSERT INTO auto_actividad (organization_id, origen, evento, contacto, accion, resultado, detalle, record_id, intentos, proximo_intento, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) RETURNING id`,
      [orgId, fila.origen, fila.evento, fila.contacto || null, fila.accion || null, fila.resultado, fila.detalle || null, fila.record_id || null, fila.intentos || 0, fila.proximo_intento || null, fila.payload ? JSON.stringify(fila.payload) : null],
    );
    return q.rows[0].id;
  }

  /** Procesa una reserva y deja el resultado en la fila de actividad (nueva o la que se reintenta). */
  async function procesar(orgId, body, { filaId = null, intentos = 0 } = {}) {
    const conn = await conexion(orgId);
    const config = limpiarConfig(conn.config);
    const reserva = leerReserva(body);
    const contacto = reserva.respuestas.name || reserva.respuestas.email || null;
    const timeZone = body && body.payload && body.payload.organizer && body.payload.organizer.timeZone;
    let r;
    try {
      r = await aplicarReserva(pool, orgId, config, reserva, { timeZone });
    } catch (e) {
      const n = intentos + 1;
      const otra = n < MAX_INTENTOS;
      r = {
        resultado: 'error',
        accion: otra ? 'El CRM falló → reintentará' : 'El CRM falló 3 veces',
        detalle: e.message,
        proximo: otra ? new Date(Date.now() + ESPERA_MIN[n - 1] * 60000) : null,
        intentos: n,
      };
    }
    const intentosFinal = r.intentos || intentos;
    // Los datos de la persona solo se guardan mientras haga falta reintentar.
    const payload = r.proximo ? body : null;
    if (filaId) {
      await pool.query(
        `UPDATE auto_actividad SET accion=$2, resultado=$3, detalle=$4, record_id=$5, intentos=$6, proximo_intento=$7, payload=$8::jsonb, updated_at=now() WHERE id=$1`,
        [filaId, r.accion, r.resultado, r.detalle || null, r.record_id || null, intentosFinal, r.proximo || null, payload ? JSON.stringify(payload) : null],
      );
    } else {
      await registrar(orgId, {
        origen: 'calcom',
        evento: reserva.evento,
        contacto,
        accion: r.accion,
        resultado: r.resultado,
        detalle: r.detalle,
        record_id: r.record_id,
        intentos: intentosFinal,
        proximo_intento: r.proximo,
        payload,
      });
    }
    return r;
  }

  /** Aviso que llega de Cal.com con el token de la empresa. */
  async function recibirCalcom(token, body) {
    const q = await pool.query('SELECT organization_id, preguntas FROM auto_conexiones WHERE token = $1', [String(token || '')]);
    const row = q.rows[0];
    if (!row) return { status: 404 };
    const orgId = row.organization_id;
    const trigger = body && body.triggerEvent;
    if (trigger === 'PING' || !EVENTOS[trigger]) {
      await registrar(orgId, { origen: 'calcom', evento: 'prueba', accion: trigger === 'PING' ? 'Cal.com comprobó la conexión' : `Aviso no usado (${String(trigger || 'sin tipo').slice(0, 40)})`, resultado: 'ok' });
      return { status: 200 };
    }
    // Recordar las preguntas del formulario para poder elegir a qué campo va cada una.
    const { preguntas } = leerReserva(body);
    const conocidas = Array.isArray(row.preguntas) ? row.preguntas : [];
    const nuevas = preguntas.filter((p) => !conocidas.some((c) => c.key === p.key));
    if (nuevas.length) await pool.query('UPDATE auto_conexiones SET preguntas = $2::jsonb, updated_at = now() WHERE organization_id = $1', [orgId, JSON.stringify([...conocidas, ...nuevas].slice(0, 40))]);
    await procesar(orgId, body);
    return { status: 200 };
  }

  /** Reintentos pendientes (cron cada 5 min). */
  async function reintentarPendientes() {
    const q = await pool.query(
      `SELECT id, organization_id, payload, intentos FROM auto_actividad
        WHERE proximo_intento IS NOT NULL AND proximo_intento <= now() AND payload IS NOT NULL ORDER BY proximo_intento LIMIT 20`,
    );
    for (const f of q.rows) {
      await pool.query('UPDATE auto_actividad SET proximo_intento = NULL WHERE id = $1', [f.id]);
      try {
        await procesar(f.organization_id, f.payload, { filaId: f.id, intentos: f.intentos });
      } catch (e) {
        console.error('[automatizacion] reintento', f.id, e.message);
      }
    }
    return q.rows.length;
  }

  async function reintentarAhora(orgId, id) {
    const q = await pool.query('SELECT id, payload, intentos FROM auto_actividad WHERE id = $1 AND organization_id = $2', [id, orgId]);
    const f = q.rows[0];
    if (!f || !f.payload) return null;
    return procesar(orgId, f.payload, { filaId: f.id, intentos: Math.min(f.intentos, MAX_INTENTOS - 1) });
  }

  async function vista(orgId) {
    const conn = await conexion(orgId);
    const config = limpiarConfig(conn.config);
    const out = {
      config,
      preguntas: [...PREGUNTAS_FIJAS, ...(Array.isArray(conn.preguntas) ? conn.preguntas : [])],
      token: conn.token,
      crm: { connected: false, workspaceId: '', statuses: [], fields: [], error: '' },
      actividad: [],
      erroresHoy: 0,
    };
    const auth = await conexionCrm(pool, orgId);
    if (auth) {
      out.crm.connected = true;
      out.crm.workspaceId = auth.workspaceId;
      try {
        out.crm.statuses = (await fetchLeadStatuses(auth, { all: true })).map((s) => ({ id: s.id, name: s.name, color: s.color }));
        out.crm.fields = await camposDelCrm(auth);
      } catch (e) {
        out.crm.error = e.message;
      }
    }
    const a = await pool.query(
      `SELECT id, origen, evento, contacto, accion, resultado, detalle, intentos, proximo_intento, (payload IS NOT NULL) AS puede_reintentar, created_at, updated_at
         FROM auto_actividad WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [orgId],
    );
    out.actividad = a.rows.map((r) => ({ ...r, evento_label: EVENTO_LABEL[r.evento] || r.evento }));
    const e = await pool.query("SELECT count(*)::int AS n FROM auto_actividad WHERE organization_id = $1 AND resultado = 'error' AND created_at > now() - interval '24 hours'", [orgId]);
    out.erroresHoy = e.rows[0].n;
    return out;
  }

  async function guardarConfig(orgId, input) {
    await conexion(orgId);
    const config = limpiarConfig(input);
    await pool.query('UPDATE auto_conexiones SET config = $2::jsonb, updated_at = now() WHERE organization_id = $1', [orgId, JSON.stringify(config)]);
    return config;
  }

  async function nuevaDireccion(orgId) {
    await conexion(orgId);
    await pool.query('UPDATE auto_conexiones SET token = $2, updated_at = now() WHERE organization_id = $1', [orgId, nuevoToken()]);
  }

  return { vista, guardarConfig, nuevaDireccion, recibirCalcom, reintentarPendientes, reintentarAhora, probarCrm: (orgId) => conexionCrm(pool, orgId) };
}

module.exports = { createAutomatizacion, leerReserva, limpiarConfig, mismoTelefono, fechaCrm, valorParaCampo, aplicarReserva };

'use strict';

/**
 * Sistema agéntico: agentes de la empresa, cada uno con cerebro, horario, nivel de autonomía y una persona responsable.
 * Reglas que no se pueden saltar (ni desde la pantalla ni desde el conector):
 *  - un agente no se activa sin cerebro completo, horario y responsable;
 *  - todos llevan la regla «nunca inventa» (REGLA_FIJA), que no se guarda ni se puede editar;
 *  - todo cambio queda en el historial y los errores guardan su lección en el cerebro del agente.
 * Todo va acotado por empresa (orgId).
 */

const { MotorError } = require('./datos');

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

const REGLA_FIJA =
  'Nunca inventes nada: ni cifras, ni precios, ni garantías, ni testimonios, ni datos de clientes. Si no tienes el dato, pregunta o pasa a la persona responsable.';

const BLOQUES = ['rol', 'reglas', 'conocimiento', 'herramientas', 'ejemplos'];
const AUTONOMIAS = ['propone', 'publica_aprobado', 'solo_reglas'];
const AUTONOMIA_TECNICO = 'nivel_1';

/** Plantillas con rol y reglas de partida; la persona completa el resto del cerebro antes de activar. */
const PLANTILLAS = [
  { slug: 'estratega', nombre: 'Estratega de marketing', descripcion: 'Plan y ángulos', horario: { dias: [1, 2, 3, 4, 5], desde: '08:00', hasta: '18:00' }, rol: 'Eres el estratega de marketing de la empresa. Propones el plan y los ángulos de venta a partir del Cerebro y de la base aprobada.', reglas: 'Propones, no publicas. Cada propuesta dice de dónde sale: propia, cliente, competencia o hipótesis.' },
  { slug: 'contenido', nombre: 'Creador de contenido', descripcion: 'Guiones y copys', horario: { dias: [1, 2, 3, 4, 5], desde: '08:00', hasta: '18:00' }, rol: 'Escribes guiones y copys con el tono de la marca, para un solo tipo de cliente por pieza.', reglas: 'Respeta el tono y las palabras prohibidas del Cerebro. Una idea por pieza.' },
  { slug: 'whatsapp', nombre: 'Ventas por WhatsApp', descripcion: 'Responde y cierra pedidos', horario: { dias: [1, 2, 3, 4, 5, 6, 7], desde: '07:00', hasta: '22:00' }, rol: 'Atiendes los mensajes de WhatsApp, resuelves dudas y llevas a la persona a comprar o agendar.', reglas: 'Solo citas precios y condiciones del Cerebro. Ante una queja o una duda que no sabes, pasa a la persona responsable.' },
  { slug: 'anuncios', nombre: 'Gestor de anuncios', descripcion: 'Crea y optimiza anuncios', horario: { dias: [1, 2, 3, 4, 5], desde: '08:00', hasta: '18:00' }, rol: 'Preparas y optimizas los anuncios de Meta con la estrategia aprobada.', reglas: 'No gastas por encima del tope. No cambias presupuestos sin aprobación.' },
  { slug: 'analista', nombre: 'Analista de resultados', descripcion: 'Informe semanal', horario: { dias: [1], desde: '07:00', hasta: '08:00' }, rol: 'Lees los resultados reales y dices qué repetir y qué cambiar.', reglas: 'Solo trabajas con datos reales. Si faltan datos, lo dices.' },
  { slug: 'auditor', nombre: 'Auditor técnico', descripcion: 'Revisa y arregla nivel 1', tecnico: true, horario: { dias: [1, 2, 3, 4, 5, 6, 7], desde: '02:00', hasta: '03:00' }, rol: 'Revisas cada noche que todo funcione: sistemas, agentes y pantallas, y redactas el informe.', reglas: 'Solo arreglas fallos pequeños y seguros, en una rama aparte con pruebas. Lo demás lo reportas. Nunca ves datos personales de clientes.' },
];


/** Objetivos que la persona puede pedir. Cada uno reparte trabajo entre agentes; ninguno gasta dinero ni publica por sí solo. */
const OBJETIVOS = {
  whatsapp: { area: 'whatsapp', nombre: 'Conseguir más clientes por WhatsApp', descripcion: 'Responder rápido y hacer seguimiento', pasos: [['estratega', 'Elegir el ángulo según tu Cerebro'], ['contenido', 'Escribir 3 piezas con tu tono'], ['whatsapp', 'Preparar las respuestas y el seguimiento']] },
  contenido: { area: 'contenido', nombre: 'Tener contenido listo para esta semana', descripcion: 'Guiones y textos para publicar', pasos: [['estratega', 'Definir los temas de la semana'], ['contenido', 'Escribir los guiones y los textos'], ['analista', 'Revisar qué funcionó la semana pasada']] },
  anuncio: { area: 'anuncios', nombre: 'Lanzar un anuncio nuevo', descripcion: 'Idea, texto y preparación', pasos: [['estratega', 'Elegir el ángulo y la oferta'], ['contenido', 'Escribir el texto del anuncio'], ['anuncios', 'Preparar el borrador del anuncio, sin gastar']] },
  guion_video: { area: 'contenido', nombre: 'Guion de un vídeo de ventas', descripcion: 'Gancho, cuerpo y cierre', pasos: [['estratega', 'Elegir el mensaje principal del vídeo'], ['contenido', 'Escribir el guion: gancho, cuerpo y cierre']] },
  preguntas_frecuentes: { area: 'whatsapp', nombre: 'Respuestas a preguntas frecuentes', descripcion: 'Para tu WhatsApp, con datos de tu Cerebro', pasos: [['whatsapp', 'Redactar las respuestas a las preguntas más comunes, sin inventar datos']] },
  seguimiento: { area: 'whatsapp', nombre: 'Seguimiento a quien no compró', descripcion: 'Tres mensajes de recuperación', pasos: [['whatsapp', 'Escribir 3 mensajes de seguimiento'], ['analista', 'Definir cómo medir cuántos responden']] },
  informe_semana: { area: 'estrategia', nombre: 'Informe de la semana', descripcion: 'Qué funcionó y qué repetir', pasos: [['analista', 'Preparar el informe con los datos que existan, sin inventar cifras']] },
};

/** Carpetas fijas del Inicio: cada flujo vive en una. La persona puede crear más. */
const CARPETAS_BASE = [
  { id: 'posicionamiento', nombre: 'Posicionamiento de marca', descripcion: 'Que te reconozcan como experto' },
  { id: 'social_funnels', nombre: 'Social funnels', descripcion: 'De una publicación a una venta' },
  { id: 'whatsapp', nombre: 'Venta directa por WhatsApp', descripcion: 'Responder, seguir y cerrar' },
  { id: 'web', nombre: 'Venta directa por página web', descripcion: 'Página y anuncio que llevan a comprar' },
  { id: 'tsl_vsl', nombre: 'TSL / VSL', descripcion: 'Guion de la carta o vídeo de ventas' },
];

/**
 * Flujos ya armados que la persona copia a una carpeta y ajusta.
 * tipo: tu (lo hace la persona), auto (lo hará el sistema; por ahora lo marca la persona), agente, entregable (lo que recibe la persona al final).
 */
const RECETAS = [
  {
    id: 'semana_contenido', carpeta: 'posicionamiento', nombre: 'Semana de contenido desde tu competencia', descripcion: 'Mira a tu competencia y tus resultados, decide qué conecta y prepara carruseles y guiones',
    pasos: [
      { id: 'p1', tipo: 'tu', texto: 'Tu competencia', tareas: ['Escribe quiénes son tu competencia', 'Elige qué cuenta tuya analizar'], despues: [] },
      { id: 'p2', tipo: 'auto', texto: 'Leer Instagram de la competencia', tareas: ['Leer lo que publica tu competencia en Instagram'], despues: ['p1'] },
      { id: 'p3', tipo: 'auto', texto: 'Leer YouTube de la competencia', tareas: ['Leer lo que publica tu competencia en YouTube'], despues: ['p1'] },
      { id: 'p4', tipo: 'agente', slug: 'analista', texto: 'Mis resultados de la semana', tareas: ['Leer tus resultados de la última semana'], despues: ['p1'] },
      { id: 'p5', tipo: 'agente', slug: 'analista', texto: 'Qué está funcionando ahora', tareas: ['Ver qué funciona en tu contenido y tus anuncios'], despues: ['p1'] },
      { id: 'p6', tipo: 'agente', slug: 'estratega', texto: 'Plan y ángulos de la semana', tareas: ['Decidir qué conecta con tu cliente', 'Armar el plan de la semana'], despues: ['p2', 'p3', 'p4', 'p5'] },
      { id: 'p7', tipo: 'agente', slug: 'contenido', texto: 'Carruseles', tareas: ['Escribir los carruseles de la semana'], despues: ['p6'] },
      { id: 'p8', tipo: 'agente', slug: 'contenido', texto: 'Guiones de reels', tareas: ['Escribir los guiones de los reels'], despues: ['p6'] },
      { id: 'p9', tipo: 'agente', slug: 'contenido', texto: 'Guion del vídeo de YouTube', tareas: ['Escribir el guion del vídeo'], despues: ['p6'] },
      { id: 'p10', tipo: 'entregable', texto: 'Tu semana de contenido', tareas: ['Revisa y aprueba la semana'], despues: ['p7', 'p8', 'p9'] },
    ],
  },
  {
    id: 'revision_resultados', carpeta: 'posicionamiento', nombre: 'Revisión de resultados y siguiente prueba', descripcion: 'Lee los números, decide qué repetir y deja una sola prueba para aprobar',
    pasos: [
      { id: 'p1', tipo: 'agente', slug: 'analista', texto: 'Leer los resultados', tareas: ['Leer los resultados reales', 'Decir qué repetir y qué cambiar'], despues: [] },
      { id: 'p2', tipo: 'agente', slug: 'estratega', texto: 'Proponer la siguiente prueba', tareas: ['Proponer una sola prueba para la siguiente semana'], despues: ['p1'] },
      { id: 'p3', tipo: 'entregable', texto: 'Prueba para aprobar', tareas: ['Aprueba la prueba o pide cambios'], despues: ['p2'] },
    ],
  },
  {
    id: 'comentario_a_venta', carpeta: 'social_funnels', nombre: 'De un comentario a una venta', descripcion: 'Una publicación que lleva a una conversación de venta',
    pasos: [
      { id: 'p1', tipo: 'tu', texto: 'Tema de la publicación', tareas: ['Dinos qué tema o publicación quieres convertir en ventas'], despues: [] },
      { id: 'p2', tipo: 'agente', slug: 'estratega', texto: 'Palabra clave y mensaje', tareas: ['Definir la palabra clave que la gente comenta', 'Definir el mensaje con el que se responde'], despues: ['p1'] },
      { id: 'p3', tipo: 'agente', slug: 'contenido', texto: 'Publicación y conversación', tareas: ['Escribir la publicación', 'Escribir la conversación de venta que sigue al comentario'], despues: ['p2'] },
      { id: 'p4', tipo: 'entregable', texto: 'Publicación y conversación listas', tareas: ['Revisa y aprueba'], despues: ['p3'] },
    ],
  },
  {
    id: 'whatsapp_respuestas', carpeta: 'whatsapp', nombre: 'Respuestas y seguimiento por WhatsApp', descripcion: 'Respuestas a lo que más te preguntan y mensajes para quien no compró',
    pasos: [
      { id: 'p1', tipo: 'tu', texto: 'Qué vendes y qué te preguntan', tareas: ['Cuéntanos qué vendes por WhatsApp', 'Pega las 5 preguntas que más te hacen'], despues: [] },
      { id: 'p2', tipo: 'agente', slug: 'whatsapp', texto: 'Respuestas frecuentes', tareas: ['Redactar las respuestas sin inventar datos'], despues: ['p1'] },
      { id: 'p3', tipo: 'agente', slug: 'whatsapp', texto: 'Seguimiento', tareas: ['Escribir 3 mensajes para quien no compró'], despues: ['p2'] },
      { id: 'p4', tipo: 'entregable', texto: 'Respuestas y seguimiento listos', tareas: ['Revisa y aprueba'], despues: ['p3'] },
    ],
  },
  {
    id: 'web_pagina', carpeta: 'web', nombre: 'Página de venta y su anuncio', descripcion: 'Texto de la página y borrador del anuncio que lleva a ella',
    pasos: [
      { id: 'p1', tipo: 'agente', slug: 'estratega', texto: 'Oferta y ángulo', tareas: ['Elegir la oferta y el ángulo de la página'], despues: [] },
      { id: 'p2', tipo: 'agente', slug: 'contenido', texto: 'Texto de la página', tareas: ['Escribir titular, beneficios y llamada a la acción'], despues: ['p1'] },
      { id: 'p3', tipo: 'agente', slug: 'anuncios', texto: 'Borrador del anuncio', tareas: ['Preparar el borrador del anuncio, sin gastar'], despues: ['p1'] },
      { id: 'p4', tipo: 'entregable', texto: 'Página y anuncio para revisar', tareas: ['Revisa y aprueba'], despues: ['p2', 'p3'] },
    ],
  },
  {
    id: 'tsl_guion', carpeta: 'tsl_vsl', nombre: 'Guion de TSL o VSL', descripcion: 'Del mensaje principal al guion completo',
    pasos: [
      { id: 'p1', tipo: 'tu', texto: 'Tu oferta', tareas: ['Dinos qué oferta vendes y a quién'], despues: [] },
      { id: 'p2', tipo: 'agente', slug: 'estratega', texto: 'Mensaje y promesa', tareas: ['Definir el mensaje principal y la promesa, sin inventar resultados'], despues: ['p1'] },
      { id: 'p3', tipo: 'agente', slug: 'contenido', texto: 'Guion completo', tareas: ['Escribir gancho, problema, solución, oferta y cierre'], despues: ['p2'] },
      { id: 'p4', tipo: 'entregable', texto: 'Guion listo para grabar', tareas: ['Revisa y aprueba'], despues: ['p3'] },
    ],
  },
];

const TIPOS_PASO = ['tu', 'auto', 'agente', 'entregable'];
const MAX_PASOS = 20;
const num = (v, min, max) => Math.round(Math.min(max, Math.max(min, Number(v))));

/** Lee los pasos guardados sin lanzar errores: los flujos viejos no traían id, tipo ni dependencias (se lanzaban todos a la vez). */
function pasosCompletos(pasos) {
  const lista = Array.isArray(pasos) ? pasos : [];
  const ids = lista.map((p, i) => str(p && p.id, 12) || `p${i + 1}`);
  return lista.map((p, i) => {
    const tipo = TIPOS_PASO.includes(p && p.tipo) ? p.tipo : 'agente';
    const out = {
      id: ids[i],
      tipo,
      texto: str(p && p.texto, 140),
      tareas: (Array.isArray(p && p.tareas) ? p.tareas : []).map((t) => str(t, 140)).filter(Boolean).slice(0, 8),
      despues: [...new Set((Array.isArray(p && p.despues) ? p.despues : []).map((d) => str(d, 12)).filter((d) => d !== ids[i] && ids.includes(d)))],
    };
    if (tipo === 'agente' && p && p.slug) out.slug = str(p.slug, 30);
    if (p && p.x !== undefined && p.x !== null && Number.isFinite(Number(p.x))) out.x = num(p.x, -5000, 5000);
    if (p && p.y !== undefined && p.y !== null && Number.isFinite(Number(p.y))) out.y = num(p.y, -5000, 5000);
    return out;
  });
}

/** Pone cada paso después de aquellos de los que depende. Avisa si hay una vuelta (A espera a B y B a A). */
function ordenar(pasos) {
  const res = [];
  const hechos = new Set();
  let resto = [...pasos];
  while (resto.length) {
    const listos = resto.filter((p) => p.despues.every((d) => hechos.has(d)));
    if (!listos.length) throw new MotorError('El flujo da una vuelta: un paso espera a otro que a su vez depende de él. Quita una flecha.');
    for (const p of listos) {
      res.push(p);
      hechos.add(p.id);
    }
    resto = resto.filter((p) => !hechos.has(p.id));
  }
  return res;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

function limpiarHorario(v) {
  const dias = Array.isArray(v && v.dias) ? [...new Set(v.dias.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort() : [];
  const desde = str(v && v.desde, 5);
  const hasta = str(v && v.hasta, 5);
  if (!dias.length) throw new MotorError('El horario necesita al menos un día.');
  if (!HORA.test(desde) || !HORA.test(hasta)) throw new MotorError('El horario necesita hora de inicio y de fin, con el formato 08:00.');
  return { dias, desde, hasta };
}

function limpiarCerebro(v, actual) {
  const out = { ...(actual || {}) };
  for (const k of BLOQUES) if (v && Object.prototype.hasOwnProperty.call(v, k)) out[k] = str(v[k], 4000);
  return out;
}

const bloquesLlenos = (cerebro) => BLOQUES.filter((k) => str(cerebro && cerebro[k], 4000)).length;

/** Lo que falta para poder activar un agente, en palabras de la persona. */
function faltaParaActivar(a) {
  const falta = [];
  const n = bloquesLlenos(a.cerebro);
  if (n < BLOQUES.length) falta.push(`completar el cerebro (faltan ${BLOQUES.length - n} de ${BLOQUES.length} bloques)`);
  if (!a.horario || !a.horario.dias || !a.horario.dias.length) falta.push('ponerle un horario');
  if (!a.responsable_id) falta.push('asignarle una persona responsable');
  return falta;
}

function createAgentes({ pool }) {
  async function historial(orgId, userId, agenteId, accion, detalle) {
    await pool.query('INSERT INTO ag_historial (organization_id, user_id, agente_id, accion, detalle) VALUES ($1,$2,$3,$4,$5)', [orgId, userId || null, agenteId || null, str(accion, 80), str(detalle, 500)]);
  }

  /** Crea los agentes de la empresa la primera vez. Quedan apagados y con rol y reglas de partida. */
  async function sembrar(orgId, userId) {
    const hay = await pool.query('SELECT 1 FROM ag_agentes WHERE organization_id=$1 LIMIT 1', [orgId]);
    if (hay.rows[0]) return;
    for (const p of PLANTILLAS) {
      await pool.query(
        `INSERT INTO ag_agentes (organization_id, slug, nombre, descripcion, tecnico, horario, cerebro, responsable_id)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) ON CONFLICT (organization_id, slug) DO NOTHING`,
        [orgId, p.slug, p.nombre, p.descripcion, !!p.tecnico, JSON.stringify(p.horario), JSON.stringify({ rol: p.rol, reglas: p.reglas, lecciones: [] }), userId || null],
      );
    }
    await pool.query('INSERT INTO ag_config (organization_id) VALUES ($1) ON CONFLICT DO NOTHING', [orgId]);
  }

  const vista = (a, pausado) => ({
    id: a.id,
    slug: a.slug,
    nombre: a.nombre,
    descripcion: a.descripcion,
    tecnico: a.tecnico,
    activo: a.activo,
    trabajando: a.activo && !pausado,
    autonomia: a.tecnico ? AUTONOMIA_TECNICO : a.autonomia,
    horario: a.horario,
    cerebro: a.cerebro,
    bloques: bloquesLlenos(a.cerebro),
    bloques_total: BLOQUES.length,
    falta: faltaParaActivar(a),
    responsable: a.responsable_nombre || null,
    responsable_id: a.responsable_id,
    avatar: a.avatar || '',
  });

  const enSerie = async (fns) => {
    const out = [];
    for (const f of fns) out.push(await f());
    return out;
  };

  async function leer(orgId, userId) {
    await sembrar(orgId, userId);
    // Una consulta a la vez: el pool de la base es pequeño y se comparte con toda la app.
    const [ag, cfg, err, tar, his, inf, mem, flu, car, oc] = await enSerie([
      () => pool.query(
        `SELECT a.*, u.name AS responsable_nombre FROM ag_agentes a LEFT JOIN users u ON u.id=a.responsable_id
         WHERE a.organization_id=$1 ORDER BY a.id`,
        [orgId],
      ),
      () => pool.query('SELECT pausado FROM ag_config WHERE organization_id=$1', [orgId]),
      () => pool.query(
        `SELECT e.id, e.agente_id, a.nombre AS agente, e.que_paso, e.leccion, e.guardada_en, e.estado, e.created_at
         FROM ag_errores e JOIN ag_agentes a ON a.id=e.agente_id WHERE e.organization_id=$1 ORDER BY e.created_at DESC LIMIT 30`,
        [orgId],
      ),
      () => pool.query(
        `SELECT t.id, t.agente_id, COALESCE(a.nombre, CASE t.tipo WHEN 'tu' THEN 'Tú' ELSE 'Automático' END) AS agente, COALESCE(a.slug, '') AS slug,
                t.tipo, t.espera, t.titulo, t.detalle, t.objetivo, t.estado, t.progreso, t.nota, t.updated_at
         FROM ag_tareas t LEFT JOIN ag_agentes a ON a.id=t.agente_id WHERE t.organization_id=$1 ORDER BY t.updated_at DESC LIMIT 150`,
        [orgId],
      ),
      () => pool.query(
        `SELECT h.id, h.accion, h.detalle, h.created_at, u.name AS persona, a.nombre AS agente
         FROM ag_historial h LEFT JOIN users u ON u.id=h.user_id LEFT JOIN ag_agentes a ON a.id=h.agente_id
         WHERE h.organization_id=$1 ORDER BY h.created_at DESC LIMIT 12`,
        [orgId],
      ),
      () => pool.query('SELECT id, fecha, semaforo, hallazgos FROM ag_informes WHERE organization_id=$1 ORDER BY fecha DESC, id DESC LIMIT 1', [orgId]),
      () => pool.query(
        `SELECT u.id, u.name FROM organization_members m JOIN users u ON u.id=m.user_id
         WHERE m.organization_id=$1 AND m.is_active AND m.role IN ('owner','admin') ORDER BY u.name`,
        [orgId],
      ),
      () => pool.query('SELECT id, nombre, pasos, veces, ultima_vez, carpeta FROM ag_flujos WHERE organization_id=$1 ORDER BY updated_at DESC LIMIT 60', [orgId]),
      () => pool.query('SELECT slug, nombre FROM ag_carpetas WHERE organization_id=$1 ORDER BY id', [orgId]),
      () => pool.query('SELECT slug FROM ag_carpetas_ocultas WHERE organization_id=$1', [orgId]),
    ]);
    const pausado = !!(cfg.rows[0] && cfg.rows[0].pausado);
    return {
      pausado,
      regla_fija: REGLA_FIJA,
      agentes: ag.rows.map((a) => vista(a, pausado)),
      errores: err.rows,
      tareas: tar.rows,
      objetivos: Object.entries(OBJETIVOS).map(([id, o]) => ({ id, area: o.area, nombre: o.nombre, descripcion: o.descripcion, pasos: o.pasos.map(([slug, texto]) => ({ slug, texto })) })),
      historial: his.rows,
      informe: inf.rows[0] || null,
      responsables: mem.rows,
      flujos: flu.rows.map((f) => ({ ...f, carpeta: f.carpeta || 'posicionamiento', pasos: pasosCompletos(f.pasos) })),
      recetas: RECETAS,
      carpetas_ocultas: oc.rows.length,
      carpetas: [...CARPETAS_BASE.filter((c) => !oc.rows.some((o) => o.slug === c.id)).map((c) => ({ ...c, propia: false })), ...car.rows.map((c) => ({ id: c.slug, nombre: c.nombre, descripcion: 'Carpeta tuya', propia: true }))].map((c) => ({ ...c, flujos: flu.rows.filter((f) => (f.carpeta || 'posicionamiento') === c.id).length })),
    };
  }

  async function agente(orgId, id) {
    const q = await pool.query('SELECT * FROM ag_agentes WHERE id=$1 AND organization_id=$2', [Number(id) || 0, orgId]);
    if (!q.rows[0]) throw new MotorError('No encontré ese agente en tu empresa.');
    return q.rows[0];
  }

  /** Cambia solo lo que viene en `cambios`. Activar exige cerebro, horario y responsable. */
  async function actualizar(orgId, userId, id, cambios) {
    const a = await agente(orgId, id);
    const c = cambios || {};
    const sig = { ...a };
    if (Object.prototype.hasOwnProperty.call(c, 'cerebro')) sig.cerebro = limpiarCerebro(c.cerebro, a.cerebro);
    if (Object.prototype.hasOwnProperty.call(c, 'horario')) sig.horario = limpiarHorario(c.horario);
    if (Object.prototype.hasOwnProperty.call(c, 'autonomia')) {
      if (a.tecnico) throw new MotorError('El auditor técnico solo trabaja en nivel 1.');
      if (!AUTONOMIAS.includes(c.autonomia)) throw new MotorError(`La autonomía debe ser: ${AUTONOMIAS.join(', ')}.`);
      sig.autonomia = c.autonomia;
    }
    if (Object.prototype.hasOwnProperty.call(c, 'responsable_id')) {
      const rid = Number(c.responsable_id);
      const ok = await pool.query(
        `SELECT 1 FROM organization_members WHERE organization_id=$1 AND user_id=$2 AND is_active AND role IN ('owner','admin')`,
        [orgId, rid || 0],
      );
      if (!ok.rows[0]) throw new MotorError('El responsable debe ser el dueño o un administrador de tu empresa.');
      sig.responsable_id = rid;
    }
    if (Object.prototype.hasOwnProperty.call(c, 'avatar')) {
      const v = typeof c.avatar === 'string' ? c.avatar.trim() : '';
      if (v && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 250000)) {
        throw new MotorError('La foto debe ser una imagen JPG, PNG o WebP pequeña.');
      }
      sig.avatar = v;
    }
    if (Object.prototype.hasOwnProperty.call(c, 'activo')) {
      sig.activo = !!c.activo;
      if (sig.activo) {
        const falta = faltaParaActivar(sig);
        if (falta.length) throw new MotorError(`Para activar a ${a.nombre} falta: ${falta.join(', ')}.`);
      }
    }
    // Un agente activo no puede quedar sin lo mínimo: si lo vacían, se apaga solo.
    if (sig.activo && faltaParaActivar(sig).length) sig.activo = false;
    await pool.query(
      `UPDATE ag_agentes SET activo=$3, autonomia=$4, horario=$5::jsonb, cerebro=$6::jsonb, responsable_id=$7, avatar=$8, updated_at=now()
       WHERE id=$1 AND organization_id=$2`,
      [a.id, orgId, sig.activo, sig.autonomia, JSON.stringify(sig.horario), JSON.stringify(sig.cerebro), sig.responsable_id, sig.avatar || null],
    );
    const cambio = Object.keys(c).filter((k) => ['cerebro', 'horario', 'autonomia', 'responsable_id', 'activo', 'avatar'].includes(k));
    await historial(orgId, userId, a.id, sig.activo !== a.activo ? (sig.activo ? 'Activó' : 'Apagó') : 'Editó', `${a.nombre}: ${cambio.join(', ') || 'sin cambios'}`);
    return leer(orgId, userId);
  }

  async function pausar(orgId, userId, pausado) {
    await pool.query(
      `INSERT INTO ag_config (organization_id, pausado) VALUES ($1,$2)
       ON CONFLICT (organization_id) DO UPDATE SET pausado=EXCLUDED.pausado, updated_at=now()`,
      [orgId, !!pausado],
    );
    await historial(orgId, userId, null, pausado ? 'Pausó todos los agentes' : 'Reactivó los agentes', '');
    return leer(orgId, userId);
  }

  /** Registra un error. Si trae lección y está corregido, la lección pasa al cerebro del agente. */
  async function registrarError(orgId, userId, id, datos) {
    const a = await agente(orgId, id);
    const quePaso = str(datos && datos.que_paso, 1000);
    if (!quePaso) throw new MotorError('Cuenta qué falló.');
    const leccion = str(datos && datos.leccion, 1000);
    const corregido = !!leccion && !!(datos && datos.corregido);
    const guardada = corregido ? `${a.nombre} › Lecciones` : '';
    await pool.query('INSERT INTO ag_errores (organization_id, agente_id, que_paso, leccion, guardada_en, estado) VALUES ($1,$2,$3,$4,$5,$6)', [orgId, a.id, quePaso, leccion, guardada, corregido ? 'corregido' : 'abierto']);
    if (corregido) await guardarLeccion(orgId, a, leccion);
    await historial(orgId, userId, a.id, 'Registró un error', `${a.nombre}: ${quePaso.slice(0, 120)}`);
    return leer(orgId, userId);
  }

  async function guardarLeccion(orgId, a, leccion) {
    const lecciones = Array.isArray(a.cerebro && a.cerebro.lecciones) ? a.cerebro.lecciones : [];
    const cerebro = { ...(a.cerebro || {}), lecciones: [...lecciones, leccion].slice(-100) };
    await pool.query('UPDATE ag_agentes SET cerebro=$3::jsonb, updated_at=now() WHERE id=$1 AND organization_id=$2', [a.id, orgId, JSON.stringify(cerebro)]);
  }

  /** Cierra un error abierto escribiendo su lección, que queda guardada en el cerebro del agente. */
  async function corregirError(orgId, userId, errorId, leccion) {
    const q = await pool.query('SELECT * FROM ag_errores WHERE id=$1 AND organization_id=$2', [Number(errorId) || 0, orgId]);
    const e = q.rows[0];
    if (!e) throw new MotorError('No encontré ese error en tu empresa.');
    const texto = str(leccion, 1000);
    if (!texto) throw new MotorError('Escribe la lección: qué debe hacer distinto el agente.');
    const a = await agente(orgId, e.agente_id);
    await pool.query('UPDATE ag_errores SET leccion=$3, guardada_en=$4, estado=$5 WHERE id=$1 AND organization_id=$2', [e.id, orgId, texto, `${a.nombre} › Lecciones`, 'corregido']);
    await guardarLeccion(orgId, a, texto);
    await historial(orgId, userId, a.id, 'Guardó una lección', `${a.nombre}: ${texto.slice(0, 120)}`);
    return leer(orgId, userId);
  }

  /**
   * Crea las tareas de un plan (catálogo o flujo): una por paso. Los pasos sin dependencias empiezan en marcha;
   * los demás quedan «sin iniciar» y pasan solos a «en ejecución» cuando los pasos de los que dependen ya terminaron su trabajo.
   * Pide que los agentes usados estén activos y sin pausa.
   */
  async function lanzarPlan(orgId, userId, pasos, etiqueta, nombre) {
    const cfg = await pool.query('SELECT pausado FROM ag_config WHERE organization_id=$1', [orgId]);
    if (cfg.rows[0] && cfg.rows[0].pausado) throw new MotorError('Los agentes están en pausa. Reactívalos para pedir trabajo.');
    const deAgente = pasos.filter((p) => p.tipo === 'agente');
    const ag = await pool.query('SELECT id, slug, nombre, activo FROM ag_agentes WHERE organization_id=$1 AND slug = ANY($2)', [orgId, deAgente.map((x) => x.slug)]);
    const porSlug = Object.fromEntries(ag.rows.map((a) => [a.slug, a]));
    const apagados = deAgente.map((x) => porSlug[x.slug]).filter((a) => !a || !a.activo).map((a) => (a ? a.nombre : 'un agente'));
    if (apagados.length) throw new MotorError(`Para empezar, activa primero: ${[...new Set(apagados)].join(', ')}.`);
    const idTarea = {};
    for (const p of ordenar(pasos)) {
      const espera = p.despues.map((d) => idTarea[d]).filter(Boolean);
      const r = await pool.query(
        `INSERT INTO ag_tareas (organization_id, agente_id, titulo, detalle, objetivo, estado, created_by, tipo, espera) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) RETURNING id`,
        [orgId, p.tipo === 'agente' ? porSlug[p.slug].id : null, p.texto, (p.tareas || []).join('\n'), etiqueta, espera.length ? 'sin' : 'run', userId || null, p.tipo, JSON.stringify(espera)],
      );
      idTarea[p.id] = r.rows[0].id;
    }
    await historial(orgId, userId, null, 'Pidió', nombre);
  }

  /** Cuando una tarea termina su trabajo (pasa a aprobación o a terminado), arranca las que solo la esperaban a ella y a otras ya listas. */
  async function promover(orgId, tareaId) {
    const q = await pool.query(`SELECT id, espera FROM ag_tareas WHERE organization_id=$1 AND estado='sin' AND espera @> $2::jsonb`, [orgId, JSON.stringify([tareaId])]);
    for (const t of q.rows) {
      const dep = await pool.query(`SELECT count(*)::int AS n FROM ag_tareas WHERE organization_id=$1 AND id = ANY($2::int[]) AND estado IN ('apr','fin')`, [orgId, t.espera]);
      if (dep.rows[0].n === t.espera.length) {
        await pool.query(`UPDATE ag_tareas SET estado='run', updated_at=now() WHERE id=$1 AND organization_id=$2 AND estado='sin'`, [t.id, orgId]);
      }
    }
  }

  async function pedir(orgId, userId, objetivo) {
    const o = OBJETIVOS[objetivo];
    if (!o) throw new MotorError('Elige una de las tareas de la lista.');
    await lanzarPlan(orgId, userId, o.pasos.map(([slug, texto], i) => ({ id: `p${i + 1}`, tipo: 'agente', slug, texto, tareas: [], despues: [] })), objetivo, o.nombre);
    return leer(orgId, userId);
  }

  const SLUGS_FLUJO = PLANTILLAS.filter((p) => !p.tecnico).map((p) => p.slug);

  async function carpetaValida(orgId, v) {
    const id = str(v, 40);
    if (CARPETAS_BASE.some((c) => c.id === id)) return id;
    const q = await pool.query('SELECT 1 FROM ag_carpetas WHERE organization_id=$1 AND slug=$2', [orgId, id]);
    if (!q.rows[0]) throw new MotorError('Elige una carpeta de la lista.');
    return id;
  }

  function limpiarFlujo(v) {
    const nombre = str(v && v.nombre, 80);
    if (nombre.length < 3) throw new MotorError('Ponle un nombre al flujo (mínimo 3 letras).');
    const crudos = Array.isArray(v && v.pasos) ? v.pasos : [];
    if (!crudos.length || crudos.length > MAX_PASOS) throw new MotorError(`Un flujo necesita entre 1 y ${MAX_PASOS} pasos.`);
    const pasos = pasosCompletos(crudos);
    const vistos = new Set();
    pasos.forEach((p, i) => {
      if (!/^[A-Za-z0-9_]{1,12}$/.test(p.id) || vistos.has(p.id)) throw new MotorError('Cada paso necesita un identificador distinto (por ejemplo p1, p2…).');
      vistos.add(p.id);
      const orig = crudos[i] || {};
      if (orig.tipo !== undefined && !TIPOS_PASO.includes(orig.tipo)) throw new MotorError('Cada paso es «tu», «auto», «agente» o «entregable».');
      if (p.tipo === 'agente' && !SLUGS_FLUJO.includes(p.slug)) throw new MotorError('Cada paso de agente necesita un agente de la lista.');
      if (p.texto.length < 3) throw new MotorError('Cada tarjeta necesita un nombre.');
      const pedidas = new Set(Array.isArray(orig.despues) ? orig.despues.map((d) => str(d, 12)) : []).size;
      if (pedidas !== p.despues.length) throw new MotorError('Una tarjeta solo puede esperar a otras tarjetas del flujo, no a sí misma.');
    });
    return { nombre, pasos: ordenar(pasos) };
  }

  async function guardarFlujo(orgId, userId, id, datos) {
    const f = limpiarFlujo(datos);
    const json = JSON.stringify(f.pasos);
    if (id) {
      const actual = await pool.query('SELECT carpeta FROM ag_flujos WHERE id=$1 AND organization_id=$2', [Number(id) || 0, orgId]);
      if (!actual.rows[0]) throw new MotorError('No encontré ese flujo en tu empresa.');
      const carpeta = datos && datos.carpeta ? await carpetaValida(orgId, datos.carpeta) : actual.rows[0].carpeta;
      await pool.query('UPDATE ag_flujos SET nombre=$3, pasos=$4::jsonb, carpeta=$5, updated_at=now() WHERE id=$1 AND organization_id=$2', [Number(id), orgId, f.nombre, json, carpeta]);
      await historial(orgId, userId, null, 'Editó el flujo', f.nombre);
    } else {
      const n = await pool.query('SELECT count(*)::int AS n FROM ag_flujos WHERE organization_id=$1', [orgId]);
      if (n.rows[0].n >= 40) throw new MotorError('Ya tienes 40 flujos. Borra alguno para crear otro.');
      const carpeta = await carpetaValida(orgId, datos && datos.carpeta);
      await pool.query('INSERT INTO ag_flujos (organization_id, nombre, pasos, created_by, carpeta) VALUES ($1,$2,$3::jsonb,$4,$5)', [orgId, f.nombre, json, userId || null, carpeta]);
      await historial(orgId, userId, null, 'Creó el flujo', f.nombre);
    }
    return leer(orgId, userId);
  }

  async function crearCarpeta(orgId, userId, nombre) {
    const n = str(nombre, 40);
    if (n.length < 3) throw new MotorError('Ponle un nombre a la carpeta (mínimo 3 letras).');
    const cuenta = await pool.query('SELECT count(*)::int AS n FROM ag_carpetas WHERE organization_id=$1', [orgId]);
    if (cuenta.rows[0].n >= 12) throw new MotorError('Ya tienes 12 carpetas propias.');
    const slug = `c${Date.now().toString(36)}`;
    await pool.query('INSERT INTO ag_carpetas (organization_id, slug, nombre) VALUES ($1,$2,$3)', [orgId, slug, n]);
    await historial(orgId, userId, null, 'Creó la carpeta', n);
    return leer(orgId, userId);
  }

  async function borrarCarpeta(orgId, userId, slug) {
    const id = str(slug, 40);
    const base = CARPETAS_BASE.find((c) => c.id === id);
    let nombre = base && base.nombre;
    if (!base) {
      const q = await pool.query('SELECT nombre FROM ag_carpetas WHERE organization_id=$1 AND slug=$2', [orgId, id]);
      if (!q.rows[0]) throw new MotorError('No encontré esa carpeta en tu empresa.');
      nombre = q.rows[0].nombre;
    }
    const n = await pool.query('SELECT count(*)::int AS n FROM ag_flujos WHERE organization_id=$1 AND carpeta=$2', [orgId, id]);
    if (n.rows[0].n > 0) throw new MotorError('Esta carpeta tiene flujos. Bórralos o ábrela primero; no se elimina con flujos dentro.');
    if (base) await pool.query('INSERT INTO ag_carpetas_ocultas (organization_id, slug) VALUES ($1,$2) ON CONFLICT DO NOTHING', [orgId, id]);
    else await pool.query('DELETE FROM ag_carpetas WHERE organization_id=$1 AND slug=$2', [orgId, id]);
    await historial(orgId, userId, null, 'Quitó la carpeta', nombre);
    return leer(orgId, userId);
  }

  async function restaurarCarpetas(orgId, userId) {
    await pool.query('DELETE FROM ag_carpetas_ocultas WHERE organization_id=$1', [orgId]);
    await historial(orgId, userId, null, 'Restauró las carpetas fijas', '');
    return leer(orgId, userId);
  }

  async function borrarFlujo(orgId, userId, id) {
    const r = await pool.query('DELETE FROM ag_flujos WHERE id=$1 AND organization_id=$2 RETURNING nombre', [Number(id) || 0, orgId]);
    if (!r.rows[0]) throw new MotorError('No encontré ese flujo en tu empresa.');
    await historial(orgId, userId, null, 'Borró el flujo', r.rows[0].nombre);
    return leer(orgId, userId);
  }

  async function lanzarFlujo(orgId, userId, id) {
    const q = await pool.query('SELECT id, nombre, pasos FROM ag_flujos WHERE id=$1 AND organization_id=$2', [Number(id) || 0, orgId]);
    const f = q.rows[0];
    if (!f) throw new MotorError('No encontré ese flujo en tu empresa.');
    await lanzarPlan(orgId, userId, pasosCompletos(f.pasos), `flujo:${f.id}`, `Flujo ${f.nombre}`);
    await pool.query('UPDATE ag_flujos SET veces=veces+1, ultima_vez=now() WHERE id=$1 AND organization_id=$2', [f.id, orgId]);
    return leer(orgId, userId);
  }

  const TRANSICIONES = { empezar: ['sin', 'run'], enviar: ['run', 'apr'], aprobar: ['apr', 'fin'], cambiar: ['apr', 'sin'], terminar: ['run', 'fin'] };
  const VERBO = { empezar: 'Empezó', enviar: 'Pasó a aprobación', aprobar: 'Aprobó', cambiar: 'Pidió cambios en', terminar: 'Terminó' };

  /** Mueve una tarea de estado. Solo permite los pasos que tienen sentido y exige agente activo para empezar. */
  async function moverTarea(orgId, userId, tareaId, accion, nota) {
    const t = TRANSICIONES[accion];
    if (!t) throw new MotorError(`La acción debe ser: ${Object.keys(TRANSICIONES).join(', ')}.`);
    const q = await pool.query(
      `SELECT t.*, COALESCE(a.nombre, CASE t.tipo WHEN 'tu' THEN 'Tú' ELSE 'Automático' END) AS agente_nombre, a.activo FROM ag_tareas t LEFT JOIN ag_agentes a ON a.id=t.agente_id WHERE t.id=$1 AND t.organization_id=$2`,
      [Number(tareaId) || 0, orgId],
    );
    const row = q.rows[0];
    if (!row) throw new MotorError('No encontré esa tarea en tu empresa.');
    if (row.estado !== t[0]) throw new MotorError('Esa tarea ya no está en el paso anterior. Recarga la pantalla.');
    const espera = Array.isArray(row.espera) ? row.espera : [];
    if (accion === 'terminar' && row.tipo === 'agente') throw new MotorError('Un agente termina su trabajo enviándolo a aprobación.');
    if (row.tipo !== 'agente' && ['enviar', 'aprobar', 'cambiar'].includes(accion)) throw new MotorError('Este paso lo marcas tú como terminado.');
    if (accion === 'empezar') {
      if (espera.length) {
        const dep = await pool.query(`SELECT count(*)::int AS n FROM ag_tareas WHERE organization_id=$1 AND id = ANY($2::int[]) AND estado IN ('apr','fin')`, [orgId, espera]);
        if (dep.rows[0].n < espera.length) throw new MotorError('Espera a que terminen los pasos anteriores.');
      }
      if (row.tipo === 'agente') {
        const cfg = await pool.query('SELECT pausado FROM ag_config WHERE organization_id=$1', [orgId]);
        if (!row.activo) throw new MotorError(`Activa primero a ${row.agente_nombre}.`);
        if (cfg.rows[0] && cfg.rows[0].pausado) throw new MotorError('Los agentes están en pausa.');
      }
    }
    await pool.query(
      `UPDATE ag_tareas SET estado=$3, progreso=$4, nota=$5, updated_at=now() WHERE id=$1 AND organization_id=$2`,
      [row.id, orgId, t[1], t[1] === 'sin' ? 0 : t[1] === 'fin' || t[1] === 'apr' ? 100 : 0, accion === 'cambiar' || accion === 'terminar' ? str(nota, 500) : row.nota],
    );
    if (t[1] === 'apr' || t[1] === 'fin') await promover(orgId, row.id);
    await historial(orgId, userId, row.agente_id, VERBO[accion], `${row.agente_nombre}: ${row.titulo}`);
    return leer(orgId, userId);
  }

  return { leer, actualizar, pausar, registrarError, corregirError, pedir, moverTarea, guardarFlujo, borrarFlujo, lanzarFlujo, crearCarpeta, borrarCarpeta, restaurarCarpetas };
}

module.exports = { createAgentes, REGLA_FIJA, BLOQUES, PLANTILLAS, OBJETIVOS, RECETAS, CARPETAS_BASE, TIPOS_PASO, MAX_PASOS, pasosCompletos, ordenar, limpiarHorario, faltaParaActivar };

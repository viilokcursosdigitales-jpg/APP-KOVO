'use strict';

/**
 * KIE.ai: imágenes y videos con la llave de cada empresa. La llave se guarda cifrada y no sale del servidor.
 * La imagen terminada se guarda en la pieza; el video queda como enlace, porque KIE lo borra a los 14 días.
 */

const { MotorError } = require('./datos');
const { cifrar, descifrar, claveDeCifrado } = require('./ia');
const imagenes = require('./imagenes');
const videos = require('./videos');

const API = 'https://api.kie.ai/api/v1';
/** Donde KIE recibe los archivos propios (los borra a las 24 horas). */
const SUBIDA = 'https://kieai.redpandaai.co/api/file-base64-upload';
const FORMATOS = ['9:16', '1:1', '16:9'];
const TOPE_INICIAL = 20;
/** USD aproximados según kie.ai/pricing (diciembre 2026). */
const PRECIO_IMAGEN = 0.04;
const PRECIO_SEGUNDO = { sin: 0.0755, con: 0.1135 };
const precio = (tipo, duracion, sonido) => (tipo === 'imagen' ? PRECIO_IMAGEN : duracion * PRECIO_SEGUNDO[sonido ? 'con' : 'sin']);

function createKie({ pool, fetchImpl = globalThis.fetch }) {
  /** KIE responde 200 aunque falle: el resultado real está en `code`. */
  async function llamar(llave, ruta, body) {
    let r;
    try {
      r = await fetchImpl(`${API}${ruta}`, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${llave}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new MotorError('KIE.ai no respondió. Intenta otra vez en un minuto.');
    }
    const j = await r.json().catch(() => ({}));
    const code = j.code ?? r.status;
    if (code === 401 || code === 403) throw new MotorError('KIE.ai rechazó la llave. Revísala en Integraciones.');
    if (code === 402) throw new MotorError('No queda saldo en KIE.ai. Recarga créditos en su página.');
    if (code !== 200) {
      console.error('[kie]', code, String(j.msg || '').slice(0, 120));
      throw new MotorError('KIE.ai no pudo hacer el pedido. Intenta otra vez.');
    }
    return j.data;
  }

  /** Sube a KIE una imagen de la empresa para que sirva de partida. */
  async function subir(llave, orgId, img) {
    let j = {};
    try {
      const r = await fetchImpl(SUBIDA, {
        method: 'POST',
        headers: { authorization: `Bearer ${llave}`, 'content-type': 'application/json' },
        body: JSON.stringify({ base64Data: `data:${img.mime};base64,${img.data.toString('base64')}`, uploadPath: `kovo/${orgId}`, fileName: `${img.id}.${img.mime.split('/')[1]}` }),
        signal: AbortSignal.timeout(60_000),
      });
      j = await r.json();
    } catch {
      throw new MotorError('KIE.ai no recibió la imagen. Intenta otra vez.');
    }
    const url = String(j?.data?.downloadUrl || '');
    if (j.code !== 200 || !/^https:\/\//i.test(url)) throw new MotorError('KIE.ai no recibió la imagen. Intenta otra vez.');
    return url;
  }

  const fila = async (orgId) => (await pool.query('SELECT key_enc, last4, cap_usd FROM mk_kie_keys WHERE organization_id=$1', [orgId])).rows[0] || {};
  const gastoMes = async (orgId) =>
    Number((await pool.query("SELECT COALESCE(SUM(cost_usd),0) AS gasto FROM mk_kie_jobs WHERE organization_id=$1 AND status<>'fallo' AND created_at >= date_trunc('month', now())", [orgId])).rows[0].gasto);

  async function leer(orgId) {
    const f = await fila(orgId);
    let saldo = null;
    if (f.key_enc) saldo = await llamar(descifrar(f.key_enc, orgId), '/chat/credit').then(Number, () => null);
    return { conectada: Boolean(f.key_enc), ultimos4: f.last4 || null, tope_usd: f.cap_usd == null ? TOPE_INICIAL : Number(f.cap_usd), gasto_mes_usd: await gastoMes(orgId), saldo_creditos: saldo, cifrado_listo: Boolean(claveDeCifrado()) };
  }

  async function llaveDe(orgId) {
    const f = await fila(orgId);
    if (!f.key_enc) throw new MotorError('Primero conecta KIE.ai en Integraciones.');
    return descifrar(f.key_enc, orgId);
  }

  async function guardarImagen(orgId, pieceId, url, slot) {
    if (!/^https:\/\//i.test(url)) throw new Error('enlace no válido');
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
    if (!r.ok || Number(r.headers?.get?.('content-length') || 0) > imagenes.MAX_BYTES) throw new Error('no se pudo descargar');
    await imagenes.guardar(pool, orgId, pieceId, Buffer.from(await r.arrayBuffer()), slot);
  }

  /** El video de un estado se guarda en la pieza; si pesa demasiado queda solo el enlace. */
  async function guardarVideo(orgId, pieceId, url) {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
    if (!r.ok || Number(r.headers?.get?.('content-length') || 0) > videos.MAX_BYTES) throw new Error('no se pudo descargar');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > videos.MAX_BYTES || !videos.tipoDe(buf)) throw new Error('video no válido');
    await videos.guardar(pool, orgId, pieceId, buf);
  }

  /** Pregunta a KIE por un trabajo sin terminar y lo cierra. Solo una petición a la vez guarda el resultado. */
  async function actualizar(orgId, llave, t) {
    const d = await llamar(llave, `/jobs/recordInfo?taskId=${encodeURIComponent(t.task_id)}`);
    const marcar = (status, url, error) => pool.query('UPDATE mk_kie_jobs SET status=$3, result_url=$4, error=$5, updated_at=now() WHERE id=$1 AND organization_id=$2', [t.id, orgId, status, url, error]);
    if (d?.state === 'fail') return marcar('fallo', '', String(d.failMsg || 'KIE.ai no pudo crearlo').slice(0, 200));
    if (d?.state !== 'success') return null;
    let url = '';
    try {
      url = String(JSON.parse(d.resultJson).resultUrls[0] || '');
    } catch {
      /* respuesta sin resultado */
    }
    if (!/^https:\/\//i.test(url)) return marcar('fallo', '', 'KIE.ai no devolvió el archivo');
    const tomado = await pool.query("UPDATE mk_kie_jobs SET status='guardando', updated_at=now() WHERE id=$1 AND organization_id=$2 AND (status='creando' OR (status='guardando' AND updated_at < now() - interval '5 minutes')) RETURNING id", [t.id, orgId]);
    if (!tomado.rows.length) return null;
    if (t.kind === 'video') {
      if (t.destino === 'estados') {
        try {
          await guardarVideo(orgId, t.piece_id, url);
        } catch {
          return marcar('listo', url, 'No se pudo guardar en la tarjeta: descárgalo del enlace.');
        }
      }
      return marcar('listo', url, '');
    }
    try {
      await guardarImagen(orgId, t.piece_id, url, t.slot);
      return await marcar('listo', url, '');
    } catch (e) {
      // El enlace queda a la vista para descargarla a mano.
      return marcar('listo', url, e instanceof imagenes.ImagenError ? e.message : 'No se pudo guardar en la tarjeta: descárgala del enlace.');
    }
  }

  return {
    leer,

    async guardarLlave(orgId, llave) {
      const k = String(llave == null ? '' : llave).trim();
      if (!/^[A-Za-z0-9_-]{16,200}$/.test(k)) throw new MotorError('Esa no parece una llave de KIE.ai.');
      if (!claveDeCifrado()) throw new MotorError('El servidor no tiene configurada la clave de cifrado, así que no puede guardar llaves con seguridad.');
      await llamar(k, '/chat/credit'); // si la llave no sirve, no se guarda
      await pool.query(
        `INSERT INTO mk_kie_keys (organization_id, key_enc, last4) VALUES ($1,$2,$3)
         ON CONFLICT (organization_id) DO UPDATE SET key_enc=EXCLUDED.key_enc, last4=EXCLUDED.last4, updated_at=now()`,
        [orgId, cifrar(k, orgId), k.slice(-4)],
      );
      return leer(orgId);
    },

    async quitarLlave(orgId) {
      await pool.query('UPDATE mk_kie_keys SET key_enc=NULL, last4=NULL, updated_at=now() WHERE organization_id=$1', [orgId]);
      return leer(orgId);
    },

    async ponerTope(orgId, usd) {
      const n = Number(String(usd ?? '').replace(',', '.'));
      if (!Number.isFinite(n) || n <= 0 || n > 10000) throw new MotorError('El tope tiene que ser un número entre 1 y 10000 USD.');
      await pool.query(
        `INSERT INTO mk_kie_keys (organization_id, cap_usd) VALUES ($1,$2) ON CONFLICT (organization_id) DO UPDATE SET cap_usd=EXCLUDED.cap_usd, updated_at=now()`,
        [orgId, Math.round(n * 100) / 100],
      );
      return leer(orgId);
    },

    async crear(orgId, b) {
      const tipo = b.tipo === 'video' ? 'video' : 'imagen';
      const prompt = String(b.prompt == null ? '' : b.prompt).trim();
      if (!prompt) throw new MotorError('Escribe qué quieres ver.');
      if (prompt.length > 2500) throw new MotorError('El texto es demasiado largo (máximo 2.500 caracteres).');
      const formato = FORMATOS.includes(b.formato) ? b.formato : '9:16';
      const duracion = Number(b.duracion) === 10 ? 10 : 5;
      const sonido = Boolean(b.sonido);
      const p = await pool.query('SELECT id FROM mk_pieces WHERE id=$1 AND organization_id=$2', [Number(b.id) || 0, orgId]);
      if (!p.rows[0]) throw new MotorError('No encontré esa pieza.');
      const llave = await llaveDe(orgId);
      const f = await fila(orgId);
      const costo = precio(tipo, duracion, sonido);
      const tope = Number(f.cap_usd ?? TOPE_INICIAL);
      if ((await gastoMes(orgId)) + costo > tope) throw new MotorError(`Con este pedido pasarías tu tope de KIE.ai de este mes (${tope} USD). Súbelo en Integraciones.`);
      let partida = '';
      if (b.base) {
        const q = await pool.query('SELECT id, mime, data FROM mk_piece_images WHERE id=$1 AND piece_id=$2 AND organization_id=$3', [Number(b.base) || 0, p.rows[0].id, orgId]);
        if (!q.rows[0]) throw new MotorError('No encontré la imagen de partida.');
        partida = await subir(llave, orgId, q.rows[0]);
      }
      const d = await llamar(llave, '/jobs/createTask', tipo === 'imagen'
        ? { model: 'nano-banana-2', input: { prompt, aspect_ratio: partida ? 'auto' : formato, resolution: '1K', output_format: 'jpg', ...(partida ? { image_input: [partida] } : {}) } }
        : { model: 'kling-3.0/video', input: { prompt, ...(partida ? { image_urls: [partida] } : { aspect_ratio: formato }), duration: String(duracion), mode: 'std', sound: sonido, multi_shots: false } });
      if (!d?.taskId) throw new MotorError('KIE.ai no pudo hacer el pedido. Intenta otra vez.');
      await pool.query('INSERT INTO mk_kie_jobs (organization_id, piece_id, task_id, kind, cost_usd, slot, prompt) VALUES ($1,$2,$3,$4,$5,$6,$7)', [orgId, p.rows[0].id, String(d.taskId), tipo, costo, imagenes.posicion(b.slot), prompt]);
      return { ok: true };
    },

    /** Los últimos trabajos de una pieza, poniéndolos al día con KIE. */
    async trabajos(orgId, pieceId) {
      const leerFilas = () => pool.query('SELECT j.id, j.piece_id, j.task_id, j.kind, j.slot, j.prompt, j.status, j.result_url, j.error, j.created_at, p.destino FROM mk_kie_jobs j JOIN mk_pieces p ON p.id = j.piece_id WHERE j.organization_id=$1 AND j.piece_id=$2 ORDER BY j.id DESC LIMIT 20', [orgId, Number(pieceId) || 0]);
      let filas = (await leerFilas()).rows;
      const pendientes = filas.filter((t) => t.status === 'creando' || t.status === 'guardando');
      if (pendientes.length) {
        const llave = await llaveDe(orgId);
        for (const t of pendientes) await actualizar(orgId, llave, t).catch((e) => console.error('[kie] estado', String(e.message).slice(0, 120)));
        filas = (await leerFilas()).rows;
      }
      return filas.map((t) => ({ id: Number(t.id), tipo: t.kind, slot: t.slot, prompt: t.prompt, estado: t.status, url: t.result_url, error: t.error, creado: t.created_at }));
    },
  };
}

module.exports = { createKie, precio };

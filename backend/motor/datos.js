'use strict';

/**
 * Lectura y guardado del Motor creativo, siempre acotado a una empresa (orgId).
 * Lo usan la pantalla de KOVO (routes/motorCreativo.js) y el conector de Claude (routes/claudeConector.js).
 */

const { SPECS } = require('../routes/marketing');
const { ETAPAS, hechos, etapaActual, REGLAS, GUIAS } = require('./etapas');

class MotorError extends Error {}

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const ids = (v) => list(v, 500).map(Number).filter((n) => Number.isInteger(n) && n > 0);

const cleanServicios = (v) =>
  list(v, 40)
    .map((s) => ({ nombre: str(s && s.nombre, 160), incluye: str(s && s.incluye, 800), precio: str(s && s.precio, 80) }))
    .filter((s) => s.nombre);
const cleanAvatares = (v) =>
  list(v, 10)
    .map((a) => ({ nombre: str(a && a.nombre, 160), momento: str(a && a.momento, 600), dolor: str(a && a.dolor, 600), deseo: str(a && a.deseo, 600), objecion: str(a && a.objecion, 600) }))
    .filter((a) => a.nombre);
const cleanAngulos = (v) =>
  list(v, 5)
    .map((a) => ({
      nombre: str(a && a.nombre, 160),
      avatar: str(a && a.avatar, 300),
      idea: str(a && a.idea, 800),
      gancho: str(a && a.gancho, 500),
      prioridad: a && a.prioridad === 'testeo' ? 'testeo' : 'base',
      evidencia: str(a && a.evidencia, 600),
    }))
    .filter((a) => a.nombre);
const ESTRATEGIA_CAMPOS = ['a_quien', 'dolor', 'oferta', 'mensaje', 'angulos', 'validar'];
const cleanEstrategia = (v) => Object.fromEntries(ESTRATEGIA_CAMPOS.map((k) => [k, str(v && v[k], 3000)]));

function createMotor({ pool, fetchCampaignSpend }) {
  async function readData(orgId, db = pool) {
    const q = await db.query('SELECT data FROM mc_motor WHERE organization_id=$1', [orgId]);
    return (q.rows[0] && q.rows[0].data) || {};
  }

  /** Cambia los datos del Motor en una transacción, con la fila bloqueada. `fn(data, client)` los modifica. */
  async function mutate(orgId, fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO mc_motor (organization_id) VALUES ($1) ON CONFLICT DO NOTHING`, [orgId]);
      const q = await client.query('SELECT data FROM mc_motor WHERE organization_id=$1 FOR UPDATE', [orgId]);
      const data = q.rows[0].data || {};
      const out = await fn(data, client);
      await client.query('UPDATE mc_motor SET data=$2::jsonb, updated_at=now() WHERE organization_id=$1', [orgId, JSON.stringify(data)]);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  async function snapshot(orgId, data, db = pool) {
    const d = data || (await readData(orgId, db));
    const piezas = await db.query(
      `SELECT id, title, kind, stage, angle, script FROM mk_pieces WHERE organization_id=$1 AND id = ANY($2::int[]) ORDER BY id`,
      [orgId, ids(d.pieza_ids)],
    );
    const refs = await db.query(
      `SELECT id, competitor, title, url, days_active, angle, notes FROM mk_intel WHERE organization_id=$1 AND id = ANY($2::int[]) ORDER BY id`,
      [orgId, ids(d.referencia_ids)],
    );
    const con = await db.query('SELECT COUNT(*)::int AS n FROM mc_grants WHERE organization_id=$1 AND refresh_hash IS NOT NULL', [orgId]);
    const s = { data: d, conectado: con.rows[0].n > 0, piezas: piezas.rows, referencias: refs.rows.length };
    const h = hechos(s);
    return {
      etapa_actual: etapaActual(s),
      etapas: ETAPAS.map((e) => ({ ...e, hecha: h[e.n] })),
      conectado: s.conectado,
      piezas: piezas.rows,
      referencias: refs.rows,
      servicios: d.servicios || [],
      servicios_confirmados: d.servicios_confirmados === true,
      servicio_foco: d.servicio_foco || '',
      voz_cliente: d.voz_cliente || '',
      sin_datos: d.sin_datos === true,
      avatares: d.avatares || [],
      angulos: d.angulos || [],
      angulos_aprobados: d.angulos_aprobados === true,
      estrategia: d.estrategia || null,
      estrategia_aprobada: d.estrategia_aprobada === true,
      revision: d.revision || null,
      olas: d.olas || 0,
    };
  }

  /** Exige que estén cerradas todas las etapas anteriores a `n`. */
  async function exigir(orgId, n, data, client) {
    const snap = await snapshot(orgId, data, client);
    const falta = snap.etapas.find((e) => e.n < n && !e.hecha);
    if (falta) throw new MotorError(`Todavía no toca: falta cerrar la etapa ${falta.n} (${falta.nombre}). ${falta.tu}`);
    return snap;
  }

  async function insertRow(client, orgId, spec, body) {
    const { value, error } = spec.clean(body, null);
    if (error) throw new MotorError(error);
    const marks = spec.cols.map((c, i) => (spec.json.includes(c) ? `$${i + 2}::jsonb` : `$${i + 2}`));
    const q = await client.query(
      `INSERT INTO ${spec.table} (organization_id, ${spec.cols.join(', ')}) VALUES ($1, ${marks.join(', ')}) RETURNING id`,
      [orgId, ...spec.cols.map((c) => value[c])],
    );
    return q.rows[0].id;
  }

  return {
    estado: (orgId) => snapshot(orgId),

    async estadoParaClaude(orgId, empresa) {
      const s = await snapshot(orgId);
      const actual = s.etapas.find((e) => e.n === s.etapa_actual);
      return {
        empresa,
        etapa: actual ? `${actual.n} de 9 · ${actual.nombre}` : 'Ola completa',
        le_toca_a_la_persona: actual ? actual.tu : 'Decidir si empieza otra ola.',
        que_haces_tu: GUIAS[s.etapa_actual],
        reglas: REGLAS,
        motor: s,
      };
    },

    /** origen: 'persona' (puede confirmar) o 'claude' (nunca confirma, y un cambio suyo pide nueva confirmación). */
    guardarServicios(orgId, body, origen) {
      const servicios = cleanServicios(body.servicios);
      if (!servicios.length) throw new MotorError('Agrega al menos un servicio con nombre.');
      return mutate(orgId, (d) => {
        d.servicios = servicios;
        d.servicios_confirmados = origen === 'persona' && body.confirmar === true;
      });
    },

    guardarDatos(orgId, body, origen) {
      return mutate(orgId, async (d, client) => {
        if (origen === 'claude') await exigir(orgId, 3, d, client);
        if (body.voz_cliente !== undefined) d.voz_cliente = str(body.voz_cliente, 20000);
        if (body.servicio_foco !== undefined) d.servicio_foco = str(body.servicio_foco, 160);
        if (body.sin_datos !== undefined) d.sin_datos = body.sin_datos === true;
      });
    },

    guardarAngulos(orgId, body, origen) {
      const angulos = cleanAngulos(body.angulos);
      if (!angulos.length) throw new MotorError('Agrega al menos un ángulo con nombre.');
      return mutate(orgId, async (d, client) => {
        await exigir(orgId, 4, d, client);
        d.angulos = angulos;
        if (body.avatares !== undefined) d.avatares = cleanAvatares(body.avatares);
        d.angulos_aprobados = origen === 'persona' && body.aprobar === true;
      });
    },

    agregarReferencias(orgId, body) {
      const items = list(body.referencias, 15);
      if (!items.length) throw new MotorError('Manda al menos una referencia.');
      return mutate(orgId, async (d, client) => {
        await exigir(orgId, 5, d, client);
        const nuevos = [];
        for (const r of items) {
          const url = str(r && r.url, 500);
          if (!/^https?:\/\//i.test(url)) throw new MotorError('Cada referencia necesita su enlace real (http o https).');
          nuevos.push(
            await insertRow(client, orgId, SPECS.intel, {
              kind: 'anuncio',
              competitor: r.competidor,
              title: r.titulo,
              url,
              days_active: r.dias_activo,
              angle: r.angulo,
              status: 'prueba',
              notes: r.como_adaptarla,
            }),
          );
        }
        d.referencia_ids = [...ids(d.referencia_ids), ...nuevos];
        return nuevos.length;
      });
    },

    guardarEstrategia(orgId, body) {
      const estrategia = cleanEstrategia(body);
      if (!estrategia.a_quien || !estrategia.mensaje) throw new MotorError('La estrategia necesita al menos a_quien y mensaje.');
      return mutate(orgId, async (d, client) => {
        await exigir(orgId, 6, d, client);
        d.estrategia = estrategia;
        d.estrategia_aprobada = false;
      });
    },

    /** Solo la persona. Además llena los pasos de Estrategia de Marketing que sigan vacíos, sin pisar lo escrito. */
    aprobarEstrategia(orgId) {
      return mutate(orgId, async (d, client) => {
        await exigir(orgId, 6, d, client);
        if (!d.estrategia) throw new MotorError('Todavía no hay una estrategia para aprobar.');
        d.estrategia_aprobada = true;
        const e = d.estrategia;
        const pasos = {
          segmento: { quien: e.a_quien, dolor: e.dolor },
          oferta: { oferta: e.oferta },
          mensaje: { ganchos: (d.angulos || []).map((a) => a.gancho).filter(Boolean).join('\n'), angulos: e.angulos },
        };
        for (const [step, data] of Object.entries(pasos)) {
          await client.query(
            `INSERT INTO mk_strategy (organization_id, step, status, data, updated_at) VALUES ($1,$2,'en_curso',$3::jsonb,now())
             ON CONFLICT (organization_id, step) DO UPDATE SET status='en_curso', data=EXCLUDED.data, updated_at=now()
             WHERE mk_strategy.status='pendiente' AND mk_strategy.data='{}'::jsonb`,
            [orgId, step, JSON.stringify(data)],
          );
        }
      });
    },

    crearPiezas(orgId, body) {
      const items = list(body.piezas, 10);
      if (!items.length) throw new MotorError('Manda al menos una pieza.');
      return mutate(orgId, async (d, client) => {
        const snap = await exigir(orgId, 7, d, client);
        if (snap.piezas.length + items.length > 12) throw new MotorError('Esta ola ya tiene muchas piezas. Corrige las que hay con kovo_actualizar_pieza.');
        const nuevos = [];
        for (const p of items) {
          if (!str(p && p.guion, 20000)) throw new MotorError('Cada pieza necesita su guion.');
          nuevos.push(
            await insertRow(client, orgId, SPECS.pieces, {
              title: p.titulo,
              kind: 'anuncio',
              stage: 'guion',
              angle: p.angulo,
              mk_type: 'pago',
              script: p.guion,
              notes: 'Creada por Claude desde el Motor creativo',
            }),
          );
        }
        d.pieza_ids = [...snap.piezas.map((p) => p.id), ...nuevos];
        return nuevos;
      });
    },

    async actualizarPieza(orgId, body) {
      const d = await readData(orgId);
      const id = Number(body.id);
      if (!ids(d.pieza_ids).includes(id)) throw new MotorError('Esa pieza no es de esta ola del Motor creativo.');
      const guion = str(body.guion, 20000);
      if (!guion) throw new MotorError('Manda el guion completo ya corregido.');
      const q = await pool.query(
        `UPDATE mk_pieces SET script=$3 WHERE id=$1 AND organization_id=$2 AND stage <> 'publicada' RETURNING id`,
        [id, orgId, guion],
      );
      if (!q.rowCount) throw new MotorError('Esa pieza ya está publicada o ya no existe.');
    },

    async resultados(orgId) {
      const to = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
      const from = new Date(Date.now() - (5 + 30 * 24) * 3600 * 1000).toISOString().slice(0, 10);
      const [leads, spend] = await Promise.all([
        pool.query(
          `SELECT COALESCE(NULLIF(p.angle, ''), 'Sin ángulo') AS angulo, p.title AS pieza, COUNT(*)::int AS leads,
                  COUNT(*) FILTER (WHERE l.status='calificado')::int AS calificados
             FROM mk_leads l LEFT JOIN mk_pieces p ON p.id = l.piece_id AND p.organization_id = l.organization_id
            WHERE l.organization_id=$1 AND l.created_on BETWEEN $2 AND $3 GROUP BY 1, 2 ORDER BY 3 DESC`,
          [orgId, from, to],
        ),
        pool.query(`SELECT month AS mes, mk_type AS tipo, amount::float AS valor FROM mk_spend WHERE organization_id=$1 AND month >= $2`, [orgId, from.slice(0, 7)]),
      ]);
      let meta = { conectado: false, gasto: null };
      if (typeof fetchCampaignSpend === 'function') {
        try {
          const r = await fetchCampaignSpend(orgId, from, to);
          if (r.connected) meta = { conectado: true, gasto: (r.rows || []).reduce((s, x) => s + (Number(x.spend) || 0), 0) };
        } catch (e) {
          console.error('[motor] gasto de Meta', e.message);
          meta = { conectado: false, gasto: null, aviso: 'No se pudo leer el gasto de Meta' };
        }
      }
      return { desde: from, hasta: to, leads_por_pieza: leads.rows, gasto_manual: spend.rows, meta_ads: meta };
    },

    guardarRevision(orgId, body) {
      const conclusiones = str(body.conclusiones, 6000);
      const prueba = str(body.siguiente_prueba, 300);
      if (!conclusiones || !prueba) throw new MotorError('Manda las conclusiones y la siguiente prueba.');
      return mutate(orgId, async (d, client) => {
        const snap = await exigir(orgId, 9, d, client);
        if (snap.revision) throw new MotorError('Esta ola ya tiene su revisión guardada.');
        await insertRow(client, orgId, SPECS.tests, { change_text: prueba, expected: str(body.que_esperamos, 300), decision: 'seguir' });
        d.revision = { conclusiones, siguiente_prueba: prueba };
      });
    },

    /** Solo la persona: conserva servicios, ángulos y referencias, y vuelve a la etapa de crear piezas. */
    nuevaOla(orgId) {
      return mutate(orgId, async (d, client) => {
        await exigir(orgId, 10, d, client);
        d.pieza_ids = [];
        d.revision = null;
        d.olas = (d.olas || 0) + 1;
      });
    },
  };
}

module.exports = { createMotor, MotorError };

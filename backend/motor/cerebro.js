'use strict';

/**
 * Cerebro de marketing: lo que la empresa es, cómo habla, qué vende, a quién y qué ha aprendido.
 * Uno por empresa. Lo usan la pantalla de KOVO (routes/cerebro.js) y el conector de Claude.
 */

const { MotorError } = require('./datos');

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const fields = (spec) => (v) => Object.fromEntries(Object.entries(spec).map(([k, max]) => [k, str(v && v[k], max)]));
const rows = (spec, max, key) => (v) => list(v, max).map(fields(spec)).filter((r) => r[key]);

const marcaTextos = fields({ tono: 1500, si_decimos: 1500, nunca_decimos: 1500, pilares: 1500 });

const SECCIONES = {
  empresa: fields({ dueno: 160, que_hace: 1500, meta: 600, historia: 4000, tiempo: 300 }),
  marca: (v) => ({
    ...marcaTextos(v),
    colores: list(v && v.colores, 8).map((c) => str(c, 7).toLowerCase()).filter((c) => /^#[0-9a-f]{6}$/.test(c)),
  }),
  ofertas: rows({ nombre: 160, descripcion: 1500, precio: 200 }, 30, 'nombre'),
  avatares: rows({ nombre: 160, descripcion: 2000 }, 20, 'nombre'),
  aprendizajes: rows({ tema: 160, texto: 2000 }, 200, 'texto'),
};
const VACIO = () => ({
  empresa: SECCIONES.empresa({}),
  marca: SECCIONES.marca({}),
  ofertas: [],
  avatares: [],
  aprendizajes: [],
});

function createCerebro({ pool }) {
  async function leer(orgId) {
    const [b, c] = await Promise.all([
      pool.query('SELECT data FROM mk_brain WHERE organization_id=$1', [orgId]),
      pool.query(
        `SELECT EXISTS (SELECT 1 FROM mc_grants WHERE organization_id=$1 AND refresh_hash IS NOT NULL) AS claude,
                EXISTS (SELECT 1 FROM drive_connections WHERE organization_id=$1 AND status='connected') AS drive,
                EXISTS (SELECT 1 FROM meta_connections WHERE organization_id=$1 AND status='connected') AS meta`,
        [orgId],
      ),
    ]);
    return { cerebro: { ...VACIO(), ...((b.rows[0] && b.rows[0].data) || {}) }, conexiones: c.rows[0] };
  }

  /** Reemplaza solo las secciones que vienen en `cambios`; las demás quedan como estaban. */
  async function guardar(orgId, cambios) {
    const limpio = {};
    for (const [k, v] of Object.entries(cambios || {})) {
      if (!Object.prototype.hasOwnProperty.call(SECCIONES, k)) throw new MotorError(`El Cerebro no tiene la sección «${str(k, 60)}».`);
      const lista = Array.isArray(VACIO()[k]);
      if (!v || typeof v !== 'object' || Array.isArray(v) !== lista) throw new MotorError(`La sección «${k}» no tiene el formato esperado.`);
      limpio[k] = SECCIONES[k](v);
    }
    if (!Object.keys(limpio).length) throw new MotorError('No llegó ninguna sección para guardar.');
    // Un solo upsert: dos guardados a la vez de secciones distintas no se pisan.
    await pool.query(
      `INSERT INTO mk_brain (organization_id, data) VALUES ($1, $2::jsonb)
       ON CONFLICT (organization_id) DO UPDATE SET data = mk_brain.data || EXCLUDED.data, updated_at = now()`,
      [orgId, JSON.stringify(limpio)],
    );
    return leer(orgId);
  }

  return { leer, guardar };
}

module.exports = { createCerebro };

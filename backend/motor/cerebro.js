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

/** Empresa y marca se guardan campo por campo: lo que no llega se conserva (así nadie borra el logo sin querer). */
const parcial = (spec) => (v) => Object.fromEntries(Object.entries(spec).filter(([k]) => v && v[k] !== undefined).map(([k, max]) => [k, str(v[k], max)]));

const empresa = parcial({ dueno: 160, que_hace: 1500, meta: 600, historia: 4000, tiempo: 300, proposito: 1000, valores: 1000, diferencial: 1500 });
const marcaTextos = parcial({ frase: 200, tono: 1500, si_decimos: 1500, nunca_decimos: 1500, pilares: 1500, canales: 300, tipografias: 500, fotos: 1500 });
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const LOGO_MAX = 200000;

const SECCIONES = {
  empresa,
  marca: (v) => {
    const out = marcaTextos(v);
    if (v && v.colores !== undefined) out.colores = list(v.colores, 8).map((c) => str(c, 7).toLowerCase()).filter((c) => /^#[0-9a-f]{6}$/.test(c));
    if (v && v.logo !== undefined) {
      const logo = String(v.logo || '');
      if (logo && (logo.length > LOGO_MAX || !LOGO.test(logo))) throw new MotorError('El logo debe ser una imagen PNG, JPG o WEBP pequeña.');
      out.logo = logo;
    }
    return out;
  },
  ofertas: rows({ nombre: 160, descripcion: 1500, precio: 200 }, 30, 'nombre'),
  avatares: rows({ nombre: 160, descripcion: 2000 }, 20, 'nombre'),
  aprendizajes: rows({ tema: 160, texto: 2000 }, 200, 'texto'),
};
const VACIO = () => ({
  empresa: { dueno: '', que_hace: '', meta: '', historia: '', tiempo: '', proposito: '', valores: '', diferencial: '' },
  marca: { frase: '', tono: '', si_decimos: '', nunca_decimos: '', pilares: '', canales: '', tipografias: '', fotos: '', logo: '', colores: [] },
  ofertas: [],
  avatares: [],
  aprendizajes: [],
});

/** Lo guardado sobre el vacío, para que no falte ningún campo. */
const completar = (data) => {
  const d = data || {};
  const v = VACIO();
  return { ...v, ...d, empresa: { ...v.empresa, ...d.empresa }, marca: { ...v.marca, ...d.marca } };
};

/** El logo es una imagen larga: a Claude solo se le dice si existe. */
const sinLogo = (cerebro) => ({ ...cerebro, marca: { ...cerebro.marca, logo: cerebro.marca.logo ? '(ya subido en KOVO)' : '' } });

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
    return { cerebro: completar(b.rows[0] && b.rows[0].data), conexiones: c.rows[0] };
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
       ON CONFLICT (organization_id) DO UPDATE SET updated_at = now(), data = mk_brain.data || EXCLUDED.data
         || CASE WHEN EXCLUDED.data ? 'empresa' THEN jsonb_build_object('empresa', COALESCE(mk_brain.data->'empresa', '{}'::jsonb) || (EXCLUDED.data->'empresa')) ELSE '{}'::jsonb END
         || CASE WHEN EXCLUDED.data ? 'marca' THEN jsonb_build_object('marca', COALESCE(mk_brain.data->'marca', '{}'::jsonb) || (EXCLUDED.data->'marca')) ELSE '{}'::jsonb END`,
      [orgId, JSON.stringify(limpio)],
    );
    return leer(orgId);
  }

  return { leer, guardar };
}

module.exports = { createCerebro, sinLogo, completar, SECCIONES };

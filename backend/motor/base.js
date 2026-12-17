'use strict';

/**
 * Base de marketing («Recomiéndame todo»): la persona cuenta su idea, Claude investiga y propone
 * los puntos de la base, y la persona los aprueba en orden. Hasta que todos estén aprobados no se crea
 * ningún entregable. Aprobar es solo de la persona: el conector de Claude únicamente propone.
 */

const { MotorError } = require('./datos');

const BLOQUES = [
  ['mercado', 'Tu mercado', [['segmento', 'Segmento'], ['avatares', 'Avatar o avatares'], ['sofisticacion', 'Nivel de sofisticación del mercado']]],
  ['posicion', 'Tu posición', [['enemigos', 'Enemigos'], ['mecanismo', 'Mecanismo único'], ['diferenciador', 'Diferenciador']]],
  ['venta', 'Tu venta', [['oferta', 'Promesa de valor y oferta'], ['objeciones', 'Objeciones y pruebas'], ['mensaje', 'Mensaje'], ['angulos', 'Ángulos de venta']]],
  ['plan', 'Tu plan', [['funnel', 'Funnel de venta'], ['estrategia', 'Estrategia con números'], ['prueba', 'Primera prueba']]],
];
const PUNTOS = BLOQUES.flatMap(([, , puntos]) => puntos);
const IDS = PUNTOS.map(([id]) => id);
const titulo = (id) => PUNTOS.find(([x]) => x === id)[1];

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

function limpiarIdea(v) {
  const idea = { que_vendo: str(v && v.que_vendo, 2000), pais: str(v && v.pais, 160), ya_vendido: str(v && v.ya_vendido, 300), enlaces: str(v && v.enlaces, 2000) };
  if (!idea.que_vendo) throw new MotorError('Cuenta qué quieres vender.');
  return idea;
}

function limpiarInvestigacion(v) {
  const inv = {
    resumen: str(v && v.resumen, 4000),
    competencia: str(v && v.competencia, 6000),
    anuncios: str(v && v.anuncios, 6000),
    ganadores: str(v && v.ganadores, 8000),
    dolores: str(v && v.dolores, 6000),
    fuentes: (Array.isArray(v && v.fuentes) ? v.fuentes : []).map((f) => str(f, 500)).filter(Boolean).slice(0, 60),
  };
  if (!inv.resumen) throw new MotorError('La investigación necesita un resumen.');
  if (!inv.fuentes.length) throw new MotorError('La investigación necesita las fuentes que se revisaron (enlaces reales, o «Conocimiento de la persona» si salió de lo que ella contó).');
  return inv;
}

const vacia = () => ({ idea: null, investigacion: null, puntos: {} });

/** Lo aprobado después de `id` se apoyaba en lo que acaba de cambiar: pasa a «revisar». No se borra nada. */
function marcarPosteriores(puntos, id) {
  for (const x of IDS.slice(IDS.indexOf(id) + 1)) {
    if (puntos[x] && puntos[x].estado === 'aprobado') puntos[x] = { ...puntos[x], estado: 'revisar' };
  }
}

function createBase({ pool }) {
  async function leerFila(orgId) {
    const q = await pool.query('SELECT data, version FROM mk_base WHERE organization_id=$1', [orgId]);
    return q.rows[0] ? { data: { ...vacia(), ...q.rows[0].data }, version: q.rows[0].version } : { data: vacia(), version: 0 };
  }

  /** Lee, aplica `fn` y guarda solo si nadie cambió la fila entre tanto; si cambió, vuelve a validar. */
  async function cambiar(orgId, fn) {
    for (let intento = 0; intento < 6; intento++) {
      const { data, version } = await leerFila(orgId);
      fn(data);
      const json = JSON.stringify(data);
      const q = version
        ? await pool.query('UPDATE mk_base SET data=$2::jsonb, version=version+1, updated_at=now() WHERE organization_id=$1 AND version=$3', [orgId, json, version])
        : await pool.query('INSERT INTO mk_base (organization_id, data) VALUES ($1,$2::jsonb) ON CONFLICT (organization_id) DO NOTHING', [orgId, json]);
      if (q.rowCount || q.affectedRows) return leer(orgId);
    }
    throw new MotorError('Hubo varios cambios al mismo tiempo. Intenta otra vez.');
  }

  async function leer(orgId) {
    const [{ data }, c] = await Promise.all([
      leerFila(orgId),
      pool.query('SELECT EXISTS (SELECT 1 FROM mc_grants WHERE organization_id=$1 AND refresh_hash IS NOT NULL) AS claude', [orgId]),
    ]);
    return { ...data, listo: IDS.every((id) => data.puntos[id] && data.puntos[id].estado === 'aprobado'), claude: c.rows[0].claude };
  }

  function puntoVigente(data, id, rev) {
    if (!IDS.includes(id)) throw new MotorError('Ese punto no existe.');
    const p = data.puntos[id];
    if (!p) throw new MotorError('Ese punto todavía no tiene propuesta.');
    if (p.rev !== Number(rev)) throw new MotorError('Este punto cambió mientras lo mirabas. Revísalo otra vez.');
    return p;
  }

  return {
    leer,
    guardarIdea: (orgId, v) => {
      const idea = limpiarIdea(v);
      return cambiar(orgId, (d) => {
        d.idea = idea;
      });
    },
    /** Lo que manda Claude. Todo o nada: si algo no se puede, no se guarda ninguna parte. */
    proponer: (orgId, v) => {
      const inv = v && v.investigacion != null ? limpiarInvestigacion(v.investigacion) : null;
      const lista = Array.isArray(v && v.puntos) ? v.puntos : [];
      if (!inv && !lista.length) throw new MotorError('No llegó ni investigación ni puntos para proponer.');
      return cambiar(orgId, (d) => {
        if (inv) d.investigacion = inv;
        if (lista.length && !d.investigacion) throw new MotorError('Primero va la investigación de mercado: mándala en `investigacion`. Todo lo demás sale de ahí.');
        for (const x of lista) {
          const id = str(x && x.punto, 40);
          if (!IDS.includes(id)) throw new MotorError(`No existe el punto «${id}». Los puntos son: ${IDS.join(', ')}.`);
          const texto = str(x.texto, 8000);
          if (!texto) throw new MotorError(`La propuesta de «${titulo(id)}» llegó vacía.`);
          const antes = d.puntos[id];
          if (antes && antes.estado === 'aprobado') throw new MotorError(`«${titulo(id)}» ya está aprobado por la persona. Para cambiarlo, ella tiene que tocar Modificar o Dame otra en KOVO.`);
          d.puntos[id] = { texto, porque: str(x.porque, 2000), estado: 'propuesto', nota: '', rev: (antes ? antes.rev : 0) + 1 };
        }
      });
    },
    /** Aprueba un bloque entero. `revs` trae la versión de cada punto que la persona tenía en pantalla. */
    aprobar: (orgId, bloqueId, revs) =>
      cambiar(orgId, (d) => {
        const i = BLOQUES.findIndex(([x]) => x === bloqueId);
        if (i < 0) throw new MotorError('Ese bloque no existe.');
        const pendiente = BLOQUES.slice(0, i).find(([, , ps]) => ps.some(([x]) => !d.puntos[x] || d.puntos[x].estado !== 'aprobado'));
        if (pendiente) throw new MotorError(`Primero aprueba «${pendiente[1]}».`);
        for (const [id] of BLOQUES[i][2]) {
          const p = puntoVigente(d, id, revs && revs[id]);
          if (p.estado === 'otra') throw new MotorError(`Pediste otra propuesta para «${titulo(id)}». Espera a que llegue o modifícalo tú.`);
          d.puntos[id] = { ...p, estado: 'aprobado', nota: '' };
        }
      }),
    editar: (orgId, id, v) => {
      const texto = str(v && v.texto, 8000);
      if (!texto) throw new MotorError('Escribe el texto antes de guardar.');
      return cambiar(orgId, (d) => {
        const p = puntoVigente(d, id, v.rev);
        d.puntos[id] = { ...p, texto, porque: '', estado: 'propuesto', nota: '', rev: p.rev + 1 };
        marcarPosteriores(d.puntos, id);
      });
    },
    pedirOtra: (orgId, id, v) =>
      cambiar(orgId, (d) => {
        const p = puntoVigente(d, id, v && v.rev);
        d.puntos[id] = { ...p, estado: 'otra', nota: str(v && v.nota, 2000), rev: p.rev + 1 };
        marcarPosteriores(d.puntos, id);
      }),
  };
}

module.exports = { createBase, IDS };

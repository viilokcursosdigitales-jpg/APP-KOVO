'use strict';

/**
 * Etapas del embudo de WhatsApp personalizadas por negocio (pancake_connections.stage_config):
 *   { stages: [{ key, label, branch, segment, hidden, goal }], wholesale_tags: [], use_cod, kpi_goals: {} }
 *
 *  - Etapas base: KOVO las detecta solas. Se pueden renombrar u ocultar, pero no borrar ni reordenar.
 *  - Etapas propias (key x_…): se cuentan por palabras clave (words, escritas por by: cliente, tienda o ambos) o por
 *    etiqueta de Pancake, y van donde el negocio las ponga.
 *  - segment: la etapa aplica a todos, solo a mayoristas o solo a detal.
 *  - goal: [desde cuánto es excelente, desde cuánto es buena] para el paso desde la etapa anterior.
 *  - Un chat es mayorista si tiene alguna de las etiquetas de wholesale_tags.
 */

const BASE_STAGES = [
  { key: 'inicio', label: 'Conversación inicial', branch: 'comun', goal: null },
  { key: 'interesado', label: 'Interesado', branch: 'comun', goal: [60, 40] },
  { key: 'oferta', label: 'Oferta enviada', branch: 'comun', goal: [90, 75] },
  { key: 'datos', label: 'Datos enviados', branch: 'comun', goal: [35, 20] },
  { key: 'link_pago', label: 'Cuentas o link de pago enviado', branch: 'anticipado', goal: null },
  { key: 'captura_pago', label: 'Envió comprobante', branch: 'anticipado', goal: [60, 40] },
  { key: 'confirmado_ce', label: 'Confirmó contra entrega', branch: 'contra_entrega', goal: null },
];
const BASE = new Map(BASE_STAGES.map((s) => [s.key, s]));
const BRANCHES = ['comun', 'anticipado', 'contra_entrega'];
const SEGMENTS = ['todos', 'mayorista', 'detal'];
const CUSTOM_KEY_RE = /^x_[a-z0-9]{1,16}$/;
const MAX_CUSTOM = 8;
const DEFAULT_WHOLESALE_TAGS = ['MAYORISTA'];
/** Metas de pedidos y entrega: [excelente desde, buena desde]. */
const DEFAULT_KPI_GOALS = { pedido: [90, 75], total: [15, 8], guia: [97, 90], confirmado: [90, 80], entrega: [80, 70] };

const isStageKey = (k) => BASE.has(k) || CUSTOM_KEY_RE.test(k);
const norm = (s) => String(s || '').trim().toUpperCase();

function goalOf(v, fallback) {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length !== 2) return fallback;
  const [top, ok] = v.map((n) => Math.round(Number(n)));
  return top >= 1 && top <= 100 && ok >= 0 && ok <= top ? [top, ok] : fallback;
}

const AUTHORS = ['tienda', 'cliente', 'cualquiera'];
const wordsOf = (v) => (Array.isArray(v) ? [...new Set(v.map((w) => String(w || '').trim().toLowerCase()).filter((w) => w && w.length <= 60))].slice(0, 40) : []);

/** Etapas propias que se detectan leyendo los mensajes. */
const wordStagesOf = (raw) => stagesOf(raw).filter((s) => s.custom && s.words.length).map(({ key, words, by }) => ({ key, words, by }));

/** Lista completa y ordenada de etapas: las base siempre están, en su orden; las propias, donde se guardaron. */
function stagesOf(raw) {
  const saved = raw && Array.isArray(raw.stages) ? raw.stages.filter((s) => s && typeof s === 'object') : [];
  const out = [];
  for (const branch of BRANCHES) {
    const base = BASE_STAGES.filter((s) => s.branch === branch);
    let next = 0; // siguiente etapa base pendiente de colocar
    const pushBase = (upTo) => {
      while (next <= upTo) {
        const def = base[next++];
        const s = saved.find((x) => x.key === def.key) || {};
        out.push({
          key: def.key,
          label: String(s.label || '').trim().slice(0, 40) || def.label,
          branch,
          segment: def.key !== 'inicio' && SEGMENTS.includes(s.segment) ? s.segment : 'todos',
          hidden: def.key !== 'inicio' && Boolean(s.hidden),
          goal: goalOf(s.goal, def.goal),
          custom: false,
        });
      }
    };
    for (const s of saved) {
      const i = base.findIndex((b) => b.key === s.key);
      if (i >= 0) {
        if (i >= next) pushBase(i);
        continue;
      }
      const label = String(s.label || '').trim().slice(0, 40);
      if (!CUSTOM_KEY_RE.test(String(s.key)) || !label || s.branch !== branch) continue;
      if (out.some((x) => x.key === s.key) || out.filter((x) => x.custom).length >= MAX_CUSTOM) continue;
      // Las propias de la conversación van siempre después de «Conversación inicial»
      if (branch === 'comun' && next === 0) pushBase(0);
      out.push({
        key: s.key,
        label,
        branch,
        segment: SEGMENTS.includes(s.segment) ? s.segment : 'todos',
        hidden: Boolean(s.hidden),
        goal: goalOf(s.goal, null),
        custom: true,
        words: wordsOf(s.words),
        by: AUTHORS.includes(s.by) ? s.by : 'tienda',
      });
    }
    pushBase(base.length - 1);
  }
  return out;
}

function wholesaleTagsOf(raw) {
  if (!raw || !Array.isArray(raw.wholesale_tags)) return DEFAULT_WHOLESALE_TAGS;
  const list = [...new Set(raw.wholesale_tags.map((t) => String(t || '').trim()).filter((t) => t && t.length <= 80))].slice(0, 5);
  return list.length ? list : DEFAULT_WHOLESALE_TAGS;
}

function kpiGoalsOf(raw) {
  const saved = (raw && raw.kpi_goals) || {};
  return Object.fromEntries(Object.entries(DEFAULT_KPI_GOALS).map(([k, def]) => [k, goalOf(saved[k], def)]));
}

function stageConfigOf(raw) {
  return { stages: stagesOf(raw), wholesale_tags: wholesaleTagsOf(raw), use_cod: !(raw && raw.use_cod === false), kpi_goals: kpiGoalsOf(raw) };
}

/** ¿El chat (sus etiquetas actuales) es de un mayorista? */
function isWholesale(tags, wholesaleTags) {
  const wanted = new Set(wholesaleTags.map(norm));
  return (Array.isArray(tags) ? tags : []).some((t) => t && wanted.has(norm(t.text)));
}

module.exports = { BASE_STAGES, MAX_CUSTOM, isStageKey, stagesOf, wordStagesOf, stageConfigOf, isWholesale };

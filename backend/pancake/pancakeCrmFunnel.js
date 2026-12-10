'use strict';

/**
 * Embudo contado sobre los prospectos de Pancake CRM (tabla pancake_crm_leads, la llena pancakeCrm).
 *  - «Ahora»: prospectos que hoy están en cada estado, sin filtro de fechas: es la columna del tablero del CRM.
 *  - «Pasaron»: prospectos creados en el rango que están en esa etapa o en una más avanzada.
 *  Convertido cuenta en todas las etapas; Sin potencial, hasta la última en que se vio; Fusionado no cuenta.
 */

const { platformOf } = require('./pancakePlatform');

async function loadCrmLeads(pool, orgId) {
  const q = await pool.query(
    'SELECT record_id, stage, last_stage, kind, page_id, conversation_id, tags, created_at FROM pancake_crm_leads WHERE organization_id = $1',
    [orgId],
  );
  return q.rows;
}

/** ¿Un prospecto que está en la etapa «target» pasó por la etapa i? */
const passedThrough = (defs, target, i) => {
  const s = defs[i];
  if (s.branch === 'comun') return defs[target].branch !== 'comun' || i <= target;
  return s.branch === defs[target].branch && i <= target;
};

/**
 * @param {{ defs: Array<object>, shown: boolean[], range: { since: Date, until: Date }, hasTag: Function, inSegment: Function,
 *   isWholesale: Function, channel?: string, ordered: Map<string, string> }} o
 */
function countCrmLeads(leads, o) {
  const at = Object.fromEntries(o.defs.map((s, i) => [s.key, i]));
  const out = {
    passed: o.defs.map(() => new Set()),
    now: o.defs.map(() => 0),
    nuevos: new Set(),
    nuevosConPedido: new Set(),
    datosConPedido: 0,
    mayoristas: new Set(),
    detal: new Set(),
    sinEtapa: 0,
    tags: new Map(),
  };
  for (const lead of leads) {
    if (lead.kind === 'merged') continue;
    if (o.channel && platformOf(lead.page_id) !== o.channel) continue;
    const tags = Array.isArray(lead.tags) ? lead.tags : [];
    for (const t of tags) if (t && t.text) out.tags.set(t.text, (out.tags.get(t.text) || 0) + 1);
    if (!o.hasTag(tags)) continue;
    const created = lead.created_at ? new Date(lead.created_at) : null;
    const isNew = Boolean(created && created >= o.range.since && created < o.range.until);
    if (isNew) (o.isWholesale(tags) ? out.mayoristas : out.detal).add(lead.record_id);
    if (!o.inSegment(tags)) continue;

    const stage = lead.stage != null ? at[lead.stage] : null;
    if (!lead.kind) {
      if (stage != null && o.shown[stage]) out.now[stage] += 1;
      else if (stage == null) out.sinEtapa += 1;
    }
    if (!isNew) continue;
    out.nuevos.add(lead.record_id);
    const hasOrder = Boolean(lead.conversation_id && o.ordered.has(lead.conversation_id));
    if (hasOrder) out.nuevosConPedido.add(lead.record_id);

    let target = stage;
    if (lead.kind === 'lost') target = lead.last_stage != null ? at[lead.last_stage] : null;
    o.defs.forEach((s, i) => {
      const through =
        lead.kind === 'converted'
          ? s.branch !== 'contra_entrega'
          : target != null
            ? passedThrough(o.defs, target, i)
            : s.key === 'inicio'; // «Nuevo» u otro estado fuera del embudo
      if (through) out.passed[i].add(lead.record_id);
    });
    if (hasOrder && out.passed[at.datos].has(lead.record_id)) out.datosConPedido += 1;
  }
  return out;
}

module.exports = { loadCrmLeads, countCrmLeads };

import type { CSSProperties } from 'react';
import { ds } from '../../design-system/ds';
import { small, toolbarBtn } from '../../whop/whopShared';

/* Editor de las etapas del embudo de cada negocio: nombres, etapas propias, a quién aplican y sus metas. */

export type StageBranch = 'comun' | 'anticipado' | 'contra_entrega';
export type StageSegment = 'todos' | 'mayorista' | 'detal';
export type StageDef = {
  key: string;
  label: string;
  branch: StageBranch;
  segment: StageSegment;
  hidden: boolean;
  goal: [number, number] | null;
  custom: boolean;
  /** Solo etapas propias: palabras que la detectan y quién las escribe. */
  words?: string[];
  by?: 'tienda' | 'cliente' | 'cualquiera';
};

const MAX_CUSTOM = 8;
const BRANCH_LABEL: Record<StageBranch, string> = { comun: 'Conversación', anticipado: 'Transferencia / anticipado', contra_entrega: 'Contra entrega' };

const field: CSSProperties = { padding: '5px 8px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary, minWidth: 0 };
const mini: CSSProperties = { ...toolbarBtn, padding: '3px 8px', fontSize: 12 };
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(160px,1.4fr) 150px 130px 120px 62px 92px', gap: 8, alignItems: 'center' };

export function EmbudoStagesEditor({ stages, onChange }: { stages: StageDef[]; onChange: (s: StageDef[]) => void }) {
  const patch = (key: string, p: Partial<StageDef>) => onChange(stages.map((s) => (s.key === key ? { ...s, ...p } : s)));
  const customCount = stages.filter((s) => s.custom).length;

  const add = (branch: StageBranch) => {
    const key = `x_${Date.now().toString(36)}`;
    const next: StageDef = { key, label: 'Etapa nueva', branch, segment: 'todos', hidden: false, goal: null, custom: true };
    const last = stages.reduce((acc, s, i) => (s.branch === branch ? i : acc), -1);
    onChange([...stages.slice(0, last + 1), next, ...stages.slice(last + 1)]);
  };

  /** Solo las etapas propias se mueven, dentro de su tramo y nunca antes de «Conversación inicial». */
  const canMove = (i: number, d: -1 | 1) => {
    const o = stages[i + d];
    return Boolean(o && stages[i].custom && o.branch === stages[i].branch && !(d === -1 && o.key === 'inicio'));
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...stages];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };

  const setGoal = (s: StageDef, idx: 0 | 1, raw: string) => {
    const goal: [number, number] = s.goal ? [s.goal[0], s.goal[1]] : [0, 0];
    goal[idx] = Math.max(0, Math.min(100, Math.round(Number(raw) || 0)));
    patch(s.key, { goal: goal[0] || goal[1] ? goal : null });
  };

  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginBottom: 4 }}>Etapas de tu embudo</div>
      <div style={{ ...small, marginBottom: 10 }}>
        Cambia los nombres, oculta lo que no uses o agrega etapas propias. Las propias se cuentan con palabras clave o con una etiqueta de Pancake (configúralas en las secciones de detección). La meta es
        el porcentaje que debe pasar desde la etapa anterior: desde cuánto es excelente y desde cuánto es buena.
      </div>
      <div style={{ overflowX: 'auto' }}>
        <div style={{ minWidth: 760, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ ...grid, fontSize: 11, color: ds.textMuted }}>
            <span>Nombre</span>
            <span>Tramo</span>
            <span>Aplica a</span>
            <span>Meta % (exc. / buena)</span>
            <span>Mostrar</span>
            <span>Orden</span>
          </div>
          {stages.map((s, i) => (
            <div key={s.key} style={grid}>
              <input value={s.label} maxLength={40} aria-label="Nombre de la etapa" onChange={(e) => patch(s.key, { label: e.target.value })} style={field} />
              <span style={{ fontSize: 11.5, color: ds.textSecondary }}>
                {BRANCH_LABEL[s.branch]}
                {s.custom ? ' · propia' : ''}
              </span>
              <select value={s.segment} disabled={s.key === 'inicio'} aria-label="A quién aplica" onChange={(e) => patch(s.key, { segment: e.target.value as StageSegment })} style={field}>
                <option value="todos">Todos</option>
                <option value="mayorista">Solo mayorista</option>
                <option value="detal">Solo detal</option>
              </select>
              <span style={{ display: 'flex', gap: 4 }}>
                {([0, 1] as const).map((idx) => (
                  <input
                    key={idx}
                    type="number"
                    min={0}
                    max={100}
                    value={s.goal ? s.goal[idx] : ''}
                    disabled={s.key === 'inicio' || s.branch === 'contra_entrega'}
                    aria-label={idx === 0 ? 'Meta excelente' : 'Meta buena'}
                    onChange={(e) => setGoal(s, idx, e.target.value)}
                    style={{ ...field, width: 54 }}
                  />
                ))}
              </span>
              <input type="checkbox" checked={!s.hidden} disabled={s.key === 'inicio'} aria-label={`Mostrar ${s.label}`} onChange={(e) => patch(s.key, { hidden: !e.target.checked })} />
              {s.custom ? (
                <span style={{ display: 'flex', gap: 4 }}>
                  <button type="button" style={mini} disabled={!canMove(i, -1)} aria-label="Subir" onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button type="button" style={mini} disabled={!canMove(i, 1)} aria-label="Bajar" onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button type="button" style={mini} aria-label={`Borrar ${s.label}`} onClick={() => onChange(stages.filter((x) => x.key !== s.key))}>
                    ×
                  </button>
                </span>
              ) : (
                <span style={{ fontSize: 11, color: ds.textMuted }}>Fija</span>
              )}
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <button type="button" style={mini} disabled={customCount >= MAX_CUSTOM} onClick={() => add('comun')}>
          + Etapa de conversación
        </button>
        <button type="button" style={mini} disabled={customCount >= MAX_CUSTOM} onClick={() => add('anticipado')}>
          + Etapa de pago
        </button>
      </div>
    </div>
  );
}

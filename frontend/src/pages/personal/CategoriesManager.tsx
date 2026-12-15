import { useState } from 'react';
import { ds } from '../../design-system/ds';
import { btn, btnPrimary, input, pf, td, th, useLoad } from './personalApi';
import { Card, ErrorNote } from './personalShared';

type CategoryRow = { name: string; movements: number; budgets: number; rules: number };
type CategoriesPayload = { categories: CategoryRow[]; fixed: { name: string; movements: number }[] };

const inUse = (c: CategoryRow) => c.movements + c.budgets + c.rules > 0;

/** Lista editable de categorías: cambiar el nombre, añadir y quitar (pasando sus datos a otra). */
export function CategoriesManager({ onChanged }: { onChanged?: () => void }) {
  const { data, error, reload } = useLoad(() => pf<CategoriesPayload>('/categories'), 'categories');
  const [err, setErr] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [removing, setRemoving] = useState<CategoryRow | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const rows = data?.categories || [];

  const act = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try {
      await fn();
      reload();
      onChanged?.();
      return true;
    } catch (e) {
      setErr((e as Error).message);
      reload();
      return false;
    }
  };

  const startRemove = (c: CategoryRow) => {
    if (!inUse(c)) {
      if (window.confirm(`¿Quitar la categoría «${c.name}»?`)) void act(() => pf('/categories/remove', { method: 'POST', body: { name: c.name } }));
      return;
    }
    setMoveTo(rows.find((r) => r.name !== c.name && r.name === 'Otros')?.name || rows.find((r) => r.name !== c.name)?.name || 'Sin categoría');
    setRemoving(c);
  };

  return (
    <Card
      title="Tus categorías"
      right={
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nombre de la categoría" maxLength={40} style={{ ...input, width: 200 }} aria-label="Nueva categoría" onKeyDown={(e) => { if (e.key === 'Enter' && newName.trim()) void act(async () => { await pf('/categories', { method: 'POST', body: { name: newName } }); setNewName(''); }); }} />
          <button type="button" style={btnPrimary} disabled={!newName.trim()} onClick={() => void act(async () => { await pf('/categories', { method: 'POST', body: { name: newName } }); setNewName(''); })}>+ Añadir</button>
        </span>
      }
    >
      <ErrorNote message={err || error} />
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Nombre (escribe para cambiarlo)</th><th style={th}>Movimientos</th><th style={th}>Con presupuesto</th><th style={th} /></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.name}>
              <td style={td}>
                <input
                  key={c.name}
                  defaultValue={c.name}
                  maxLength={40}
                  aria-label={`Nombre de la categoría ${c.name}`}
                  style={{ ...input, width: 220 }}
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => {
                    const to = e.target.value.trim();
                    if (!to || to === c.name) { e.target.value = c.name; return; }
                    void act(() => pf('/categories/rename', { method: 'POST', body: { from: c.name, to } })).then((ok) => { if (!ok) e.target.value = c.name; });
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = c.name; e.currentTarget.blur(); } }}
                />
              </td>
              <td style={td}>{c.movements}</td>
              <td style={td}>{c.budgets > 0 ? 'Sí' : 'No'}</td>
              <td style={{ ...td, textAlign: 'right' }}><button type="button" style={{ ...btn, color: ds.dangerText }} onClick={() => startRemove(c)}>Quitar</button></td>
            </tr>
          ))}
          {data?.fixed.map((f) => (
            <tr key={f.name}>
              <td style={{ ...td, color: ds.textMuted }}>{f.name} <span style={{ fontSize: 11, background: ds.bgSubtle, borderRadius: 6, padding: '2px 8px' }}>fija</span></td>
              <td style={{ ...td, color: ds.textMuted }}>{f.movements}</td>
              <td style={{ ...td, color: ds.textMuted }}>—</td>
              <td style={{ ...td, textAlign: 'right', fontSize: 12, color: ds.textMuted }}>No se puede cambiar</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>Al cambiar un nombre se actualizan solos los movimientos, el presupuesto y las reglas que lo usan. «Ingreso» y «Sin categoría» son fijas porque el sistema las necesita.</p>

      {removing ? (
        <div role="dialog" aria-modal="true" aria-label={`Quitar ${removing.name}`} style={{ position: 'fixed', inset: 0, background: 'rgba(15,30,60,.35)', display: 'grid', placeItems: 'center', zIndex: 50 }} onClick={() => setRemoving(null)}>
          <div style={{ background: ds.bgCard, borderRadius: 14, padding: 20, width: 'min(460px, 92vw)', boxShadow: '0 10px 30px rgba(15,47,107,.25)' }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 6px', fontSize: 16, color: ds.textPrimary }}>Quitar «{removing.name}»</h3>
            <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Tiene {removing.movements} movimientos{removing.budgets ? `, presupuesto en ${removing.budgets} ${removing.budgets === 1 ? 'mes' : 'meses'}` : ''}{removing.rules ? ` y ${removing.rules} ${removing.rules === 1 ? 'regla' : 'reglas'}` : ''}.</p>
            <p style={{ margin: '10px 0 4px', fontSize: 13, color: ds.textSecondary }}>Pásalos a otra categoría para no perder nada. Si la otra ya tenía presupuesto ese mes, se suman.</p>
            <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} style={{ ...input, width: '100%' }} aria-label="Pasar todo a">
              {rows.filter((r) => r.name !== removing.name).map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}
              <option value="Sin categoría">Sin categoría</option>
            </select>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button type="button" style={btn} onClick={() => setRemoving(null)}>Cancelar</button>
              <button type="button" style={{ ...btnPrimary, background: ds.dangerText, borderColor: ds.dangerText }} onClick={() => void act(() => pf('/categories/remove', { method: 'POST', body: { name: removing.name, move_to: moveTo } })).then((ok) => { if (ok) setRemoving(null); })}>Quitar y pasar a «{moveTo}»</button>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

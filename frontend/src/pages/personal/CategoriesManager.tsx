import { useState } from 'react';
import { ds } from '../../design-system/ds';
import { btn, btnPrimary, input, pf, useLoad } from './personalApi';
import { Card, ErrorNote } from './personalShared';

type Item = { name: string; movements: number; budgets: number; rules: number };
type Group = { name: string; items: Item[] };
type CategoriesPayload = { groups: Group[]; fixed: { name: string; movements: number }[] };
type Removing = { kind: 'group' | 'item'; name: string; items: Item[]; label: string };

const usage = (items: Item[]) => items.reduce((a, i) => ({ m: a.m + i.movements, b: a.b + i.budgets, r: a.r + i.rules }), { m: 0, b: 0, r: 0 });

/** Categorías con sus gastos dentro: cambiar nombres, añadir y quitar (pasando los datos a otro gasto). */
export function CategoriesManager({ onChanged }: { onChanged?: () => void }) {
  const { data, error, reload } = useLoad(() => pf<CategoriesPayload>('/categories'), 'categories');
  const [err, setErr] = useState<string | null>(null);
  const [newGroup, setNewGroup] = useState('');
  const [newItem, setNewItem] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<Removing | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const groups = data?.groups || [];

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
  const addGroup = () => act(async () => { await pf('/categories', { method: 'POST', body: { name: newGroup } }); setNewGroup(''); });
  const addItem = (group: string) => act(async () => { await pf('/categories/item', { method: 'POST', body: { group, name: newItem[group] || '' } }); setNewItem((s) => ({ ...s, [group]: '' })); });

  const startRemove = (r: Removing) => {
    const u = usage(r.items);
    if (u.m + u.b + u.r === 0) {
      if (window.confirm(`¿Quitar «${r.name}»?`)) void act(() => pf('/categories/remove', { method: 'POST', body: { kind: r.kind, name: r.name } }));
      return;
    }
    const others = groups.flatMap((g) => g.items).filter((i) => !r.items.some((x) => x.name === i.name));
    setMoveTo(others.find((i) => i.name === 'Otros')?.name || others[0]?.name || 'Sin categoría');
    setRemoving(r);
  };
  const targets = removing ? groups.flatMap((g) => g.items.map((i) => ({ name: i.name, group: g.name }))).filter((i) => !removing.items.some((x) => x.name === i.name)) : [];

  const nameBox = (current: string, kind: 'group' | 'item', bold: boolean) => (
    <input
      key={`${kind}:${current}`}
      defaultValue={current}
      maxLength={40}
      aria-label={`Nombre de ${kind === 'group' ? 'la categoría' : 'el gasto'} ${current}`}
      style={{ ...input, width: 220, fontWeight: bold ? 700 : 400 }}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => {
        const to = e.target.value.trim();
        if (!to || to === current) { e.target.value = current; return; }
        void act(() => pf('/categories/rename', { method: 'POST', body: { kind, from: current, to } })).then((ok) => { if (!ok) e.target.value = current; });
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = current; e.currentTarget.blur(); } }}
    />
  );

  return (
    <Card
      title="Tus categorías"
      right={
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder="Nueva categoría" maxLength={40} style={{ ...input, width: 200 }} aria-label="Nueva categoría" onKeyDown={(e) => { if (e.key === 'Enter' && newGroup.trim()) void addGroup(); }} />
          <button type="button" style={btnPrimary} disabled={!newGroup.trim()} onClick={() => void addGroup()}>+ Añadir</button>
        </span>
      }
    >
      <ErrorNote message={err || error} />
      <p style={{ margin: '0 0 6px', fontSize: 12, color: ds.textMuted }}>Escribe sobre un nombre para cambiarlo. Cada categoría agrupa sus gastos; los movimientos y el presupuesto se anotan en el gasto.</p>
      {groups.map((g) => {
        const u = usage(g.items);
        return (
          <div key={g.name} style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 10, marginTop: 10, overflow: 'hidden' }}>
            <div style={{ background: ds.brandBg, padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {nameBox(g.name, 'group', true)}
              <span style={{ fontSize: 12, color: ds.textMuted }}>{g.items.length} {g.items.length === 1 ? 'gasto' : 'gastos'} · {u.m} movimientos</span>
              <button type="button" style={{ ...btn, marginLeft: 'auto', color: ds.dangerText }} onClick={() => startRemove({ kind: 'group', name: g.name, items: g.items, label: 'la categoría' })}>Quitar categoría</button>
            </div>
            {g.items.map((i) => (
              <div key={i.name} style={{ padding: '6px 12px 6px 32px', display: 'flex', alignItems: 'center', gap: 10, borderTop: `1px solid ${ds.borderCard}`, flexWrap: 'wrap' }}>
                {nameBox(i.name, 'item', false)}
                <span style={{ fontSize: 12, color: ds.textMuted }}>{i.movements} movimientos{i.budgets ? ' · con presupuesto' : ''}</span>
                <button type="button" style={{ ...btn, marginLeft: 'auto', color: ds.dangerText }} onClick={() => startRemove({ kind: 'item', name: i.name, items: [i], label: 'el gasto' })}>Quitar</button>
              </div>
            ))}
            <div style={{ padding: '6px 12px 6px 32px', display: 'flex', alignItems: 'center', gap: 10, borderTop: `1px solid ${ds.borderCard}` }}>
              <input value={newItem[g.name] || ''} onChange={(e) => setNewItem((s) => ({ ...s, [g.name]: e.target.value }))} placeholder={`Nuevo gasto en ${g.name}`} maxLength={40} style={{ ...input, width: 220 }} aria-label={`Nuevo gasto en ${g.name}`} onKeyDown={(e) => { if (e.key === 'Enter' && (newItem[g.name] || '').trim()) void addItem(g.name); }} />
              <button type="button" style={btn} disabled={!(newItem[g.name] || '').trim()} onClick={() => void addItem(g.name)}>+ Añadir</button>
            </div>
          </div>
        );
      })}
      <div style={{ marginTop: 12, fontSize: 13, color: ds.textMuted }}>
        {data?.fixed.map((f) => (
          <div key={f.name} style={{ padding: '4px 2px' }}>{f.name} <span style={{ fontSize: 11, background: ds.bgSubtle, borderRadius: 6, padding: '2px 8px' }}>fija</span> · {f.movements} movimientos · no se puede cambiar</div>
        ))}
      </div>
      <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>Al cambiar un nombre se actualizan solos los movimientos, el presupuesto y las reglas. «Ingreso» y «Sin categoría» son fijas porque el sistema las necesita.</p>

      {removing ? (
        <div role="dialog" aria-modal="true" aria-label={`Quitar ${removing.name}`} style={{ position: 'fixed', inset: 0, background: 'rgba(15,30,60,.35)', display: 'grid', placeItems: 'center', zIndex: 50 }} onClick={() => setRemoving(null)}>
          <div style={{ background: ds.bgCard, borderRadius: 14, padding: 20, width: 'min(460px, 92vw)', boxShadow: '0 10px 30px rgba(15,47,107,.25)' }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 6px', fontSize: 16, color: ds.textPrimary }}>Quitar «{removing.name}»</h3>
            {(() => {
              const u = usage(removing.items);
              return <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Tiene {u.m} movimientos{u.b ? `, presupuesto en ${u.b} ${u.b === 1 ? 'mes' : 'meses'}` : ''}{u.r ? ` y ${u.r} ${u.r === 1 ? 'regla' : 'reglas'}` : ''}.</p>;
            })()}
            <p style={{ margin: '10px 0 4px', fontSize: 13, color: ds.textSecondary }}>Pásalos a otro gasto para no perder nada. Si el otro ya tenía presupuesto ese mes, se suman.</p>
            <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} style={{ ...input, width: '100%' }} aria-label="Pasar todo a">
              {targets.map((t) => <option key={t.name} value={t.name}>{t.group === t.name ? t.name : `${t.group} › ${t.name}`}</option>)}
              <option value="Sin categoría">Sin categoría</option>
            </select>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button type="button" style={btn} onClick={() => setRemoving(null)}>Cancelar</button>
              <button type="button" style={{ ...btnPrimary, background: ds.dangerText, borderColor: ds.dangerText }} onClick={() => void act(() => pf('/categories/remove', { method: 'POST', body: { kind: removing.kind, name: removing.name, move_to: moveTo } })).then((ok) => { if (ok) setRemoving(null); })}>Quitar y pasar a «{moveTo}»</button>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

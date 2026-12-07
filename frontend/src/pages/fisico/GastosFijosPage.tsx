import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { fixedExpensesInRange, loadFixedExpenses, parseAmount, quickPeriods, sendJson, ymd, type FixedExpense } from '../../fisico/data';
import { buttonSt, card, inputSt, td, th, useFmt } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';

type Draft = { name: string; category: string; amount: string; frequency: 'mensual' | 'unico'; start_date: string; end_date: string };

const emptyDraft = (): Draft => ({
  name: '',
  category: '',
  amount: '',
  frequency: 'mensual',
  start_date: ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
  end_date: '',
});

const CATEGORIES = ['Nómina', 'Arriendo', 'Software', 'Servicios', 'Contabilidad', 'Bodega', 'Otros'];

/** Gastos fijos: lo que pagas aunque no vendas (nómina, arriendo, software…). */
export default function GastosFijosPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const [list, setList] = useState<FixedExpense[] | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editing, setEditing] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const reload = useCallback(() => {
    loadFixedExpenses()
      .then((l) => {
        setList(l);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const month = useMemo(() => {
    const p = quickPeriods();
    const t = new Date();
    const last = ymd(new Date(t.getFullYear(), t.getMonth() + 1, 0));
    return { since: p.mes.since, until: last };
  }, []);

  const totalMonth = list ? fixedExpensesInRange(list, month.since, month.until) : 0;
  const active = list ? list.filter((e) => fixedExpensesInRange([e], month.since, month.until) > 0) : [];

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = { ...draft, amount: parseAmount(draft.amount), end_date: draft.end_date || null };
      if (editing) await sendJson(`/api/fisico/gastos-fijos/${editing}`, 'PUT', body);
      else await sendJson('/api/fisico/gastos-fijos', 'POST', body);
      setDraft(emptyDraft());
      setEditing(null);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (e: FixedExpense) => {
    if (!window.confirm(`¿Borrar el gasto «${e.name}»?`)) return;
    try {
      await sendJson(`/api/fisico/gastos-fijos/${e.id}`, 'DELETE');
      if (editing === e.id) {
        setEditing(null);
        setDraft(emptyDraft());
      }
      reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const startEdit = (e: FixedExpense) => {
    setEditing(e.id);
    setDraft({
      name: e.name,
      category: e.category || '',
      amount: String(e.amount),
      frequency: e.frequency,
      start_date: e.start_date,
      end_date: e.end_date || '',
    });
  };

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const label = { fontSize: 12, color: ds.textSecondary, display: 'block', marginBottom: 4 } as const;

  return (
    <div>
      <PageHeader title="Gastos fijos" subtitle="Lo que pagas cada mes aunque no vendas. Se resta en el Estado de resultado y en el Panel de resumen." />
      {error ? <Notice tone="bad">{error}</Notice> : null}

      <Grid min={220}>
        <Stat label="Gastos fijos de este mes" value={fmt.money(totalMonth)} hint={`${active.length} gasto${active.length === 1 ? '' : 's'} activo${active.length === 1 ? '' : 's'}`} />
        <Stat label="Por día" value={fmt.money(totalMonth / new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate())} hint="Lo que tu ganancia diaria debe cubrir" />
      </Grid>

      {canEdit ? (
        <form onSubmit={submit} style={{ ...card, marginTop: 16 }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: ds.textPrimary }}>{editing ? 'Editar gasto' : 'Añadir gasto'}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12 }}>
            <label>
              <span style={label}>Nombre</span>
              <input style={inputSt} value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Arriendo bodega" required />
            </label>
            <label>
              <span style={label}>Categoría</span>
              <input style={inputSt} list="gf-cats" value={draft.category} onChange={(e) => set('category', e.target.value)} placeholder="Arriendo" />
              <datalist id="gf-cats">
                {CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label>
              <span style={label}>Valor ({fmt.currency})</span>
              <input style={inputSt} inputMode="decimal" value={draft.amount} onChange={(e) => set('amount', e.target.value)} placeholder="1500000" required />
            </label>
            <label>
              <span style={label}>Frecuencia</span>
              <select style={inputSt} value={draft.frequency} onChange={(e) => set('frequency', e.target.value as Draft['frequency'])}>
                <option value="mensual">Cada mes</option>
                <option value="unico">Una sola vez</option>
              </select>
            </label>
            <label>
              <span style={label}>{draft.frequency === 'unico' ? 'Fecha' : 'Desde'}</span>
              <input style={inputSt} type="date" value={draft.start_date} onChange={(e) => set('start_date', e.target.value)} required />
            </label>
            {draft.frequency === 'mensual' ? (
              <label>
                <span style={label}>Hasta (opcional)</span>
                <input style={inputSt} type="date" value={draft.end_date} onChange={(e) => set('end_date', e.target.value)} />
              </label>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button type="submit" style={buttonSt(true)} disabled={saving}>
              {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Añadir gasto'}
            </button>
            {editing ? (
              <button
                type="button"
                style={buttonSt(false)}
                onClick={() => {
                  setEditing(null);
                  setDraft(emptyDraft());
                }}
              >
                Cancelar
              </button>
            ) : null}
          </div>
        </form>
      ) : (
        <Notice tone="info">Solo el dueño o un administrador puede añadir o cambiar gastos fijos.</Notice>
      )}

      <section style={{ ...card, padding: 0, marginTop: 16, overflowX: 'auto' }}>
        {!list ? (
          <p style={{ padding: 18, margin: 0, color: ds.textSecondary, fontSize: 14 }}>Cargando…</p>
        ) : list.length === 0 ? (
          <p style={{ padding: 18, margin: 0, color: ds.textSecondary, fontSize: 14 }}>
            Aún no hay gastos fijos. Añade nómina, arriendo, software y lo que pagas cada mes para saber tu utilidad real.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620 }}>
            <thead>
              <tr>
                <th style={th}>Gasto</th>
                <th style={th}>Frecuencia</th>
                <th style={th}>Vigencia</th>
                <th style={{ ...th, textAlign: 'right' }}>Valor</th>
                <th style={{ ...th, textAlign: 'right' }}>Este mes</th>
                {canEdit ? <th style={th} /> : null}
              </tr>
            </thead>
            <tbody>
              {list.map((e) => {
                const thisMonth = fixedExpensesInRange([e], month.since, month.until);
                return (
                  <tr key={e.id}>
                    <td style={td}>
                      <div style={{ fontWeight: 600 }}>{e.name}</div>
                      {e.category ? <div style={{ fontSize: 12, color: ds.textMuted }}>{e.category}</div> : null}
                    </td>
                    <td style={td}>
                      <Pill tone={e.frequency === 'mensual' ? 'info' : 'neutral'}>{e.frequency === 'mensual' ? 'Cada mes' : 'Una vez'}</Pill>
                    </td>
                    <td style={{ ...td, color: ds.textSecondary }}>
                      {e.frequency === 'unico' ? fmt.date(e.start_date) : `${fmt.date(e.start_date)} → ${e.end_date ? fmt.date(e.end_date) : 'sin fin'}`}
                    </td>
                    <td style={{ ...td, textAlign: 'right' }}>{fmt.money(e.amount)}</td>
                    <td style={{ ...td, textAlign: 'right', color: thisMonth > 0 ? ds.textPrimary : ds.textMuted }}>{fmt.money(thisMonth)}</td>
                    {canEdit ? (
                      <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button type="button" style={{ ...buttonSt(false), padding: '5px 10px' }} onClick={() => startEdit(e)}>
                          Editar
                        </button>{' '}
                        <button type="button" style={{ ...buttonSt(false), padding: '5px 10px', color: ds.dangerText }} onClick={() => void remove(e)}>
                          Borrar
                        </button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

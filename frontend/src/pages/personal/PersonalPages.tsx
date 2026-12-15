import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ds } from '../../design-system/ds';
import { PageHeader } from '../../design-system/PageHeader';
import { CategoriesManager } from './CategoriesManager';
import { ImportDialog } from './ImportDialog';
import { parseAmount } from './personalImport';
import {
  BANK_LABEL, btn, buildEntries, itemLabel, btnPrimary, cop, copSigned, currentMonth, input, monthLabel, num2, pf, td, th,
  todayYmd, useLoad, type Account, type Analytics, type Tx,
} from './personalApi';
import { BarRow, Card, ErrorNote, Kpi, MonthPicker } from './personalShared';

const SOURCE_LABEL: Record<string, string> = { manual: 'Manual', extracto: 'Extracto', correo: 'Correo' };
const PALETTE = ['#1d5bd8', '#1d9e75', '#e08a1e', '#8a5cd6', '#d64b6b', '#2aa7c9', '#6b7a8f', '#b5a21c'];
const colorOf = (i: number) => PALETTE[i % PALETTE.length];

function useAnalytics(month: string) {
  return useLoad<Analytics>(() => pf<Analytics>(`/analytics?month=${month}`), month);
}

/* ---------------------------------------------------------------- Resumen */
export function ResumenPage() {
  const [month, setMonth] = useState(currentMonth());
  const { data, error } = useAnalytics(month);
  const cur = data?.series[data.series.length - 1];
  const prev = data?.series[data.series.length - 2];
  const left = cur ? cur.income - cur.expense : 0;
  const maxCat = Math.max(0, ...(data?.by_category.map((c) => c.amount) || [0]));
  return (
    <div>
      <PageHeader title="Resumen" subtitle="Lo que entra, lo que sale y lo que te queda este mes." right={<MonthPicker month={month} onChange={setMonth} />} />
      <ErrorNote message={error} />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <Kpi label="Ingresos" value={cop(cur?.income || 0)} hint={prev ? `Mes anterior: ${cop(prev.income)}` : undefined} />
        <Kpi label="Gastos" value={cop(cur?.expense || 0)} hint={cur && cur.income > 0 ? `${Math.round((cur.expense / cur.income) * 100)} % de los ingresos` : prev ? `Mes anterior: ${cop(prev.expense)}` : undefined} />
        <Kpi label="Te queda" value={cop(left)} tone={left >= 0 ? 'good' : 'bad'} hint="Ingresos menos gastos del mes" />
      </div>
      <Card title="En qué gastas">
        {data && data.by_category.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>
            Aún no hay gastos en {monthLabel(month)}. <Link to="/personal/cuentas" style={{ color: ds.brand }}>Importa un extracto</Link> o <Link to="/personal/movimientos" style={{ color: ds.brand }}>añade un movimiento</Link>.
          </p>
        ) : (
          data?.by_category.map((c, i) => <BarRow key={c.category} label={c.category} value={c.amount} max={maxCat} color={colorOf(i)} />)
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------- Movimientos */
type TxPayload = { month: string; transactions: Tx[]; totals: { income: number; expense: number }; categories: string[]; parents?: Record<string, string> };

export function MovimientosPage() {
  const [month, setMonth] = useState(currentMonth());
  const [accountId, setAccountId] = useState('');
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accounts = useLoad(() => pf<{ accounts: Account[] }>('/accounts'), 'accounts');
  const txs = useLoad(
    () => pf<TxPayload>(`/transactions?month=${month}&account_id=${accountId}&category=${encodeURIComponent(category)}&q=${encodeURIComponent(q)}`),
    `${month}|${accountId}|${category}|${q}`,
  );
  const cats = txs.data?.categories || [];
  const list = accounts.data?.accounts || [];

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      txs.reload();
      accounts.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div>
      <PageHeader
        title="Movimientos"
        subtitle="Todas tus cuentas en un solo listado."
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <MonthPicker month={month} onChange={setMonth} />
            <button type="button" style={btn} onClick={() => setAdding((v) => !v)}>+ Añadir movimiento</button>
            <button type="button" style={btnPrimary} disabled={!list.length} title={list.length ? '' : 'Primero crea una cuenta'} onClick={() => setImporting(true)}>Importar extracto</button>
          </div>
        }
      />
      <ErrorNote message={error || txs.error} />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <Kpi label="Ingresos" value={cop(txs.data?.totals.income || 0)} />
        <Kpi label="Gastos" value={cop(txs.data?.totals.expense || 0)} />
        <Kpi label="Queda" value={cop((txs.data?.totals.income || 0) - (txs.data?.totals.expense || 0))} tone={(txs.data?.totals.income || 0) >= (txs.data?.totals.expense || 0) ? 'good' : 'bad'} />
      </div>

      {adding ? <AddForm accounts={list} categories={cats} parents={txs.data?.parents} onSaved={() => { setAdding(false); txs.reload(); accounts.reload(); }} /> : null}

      <Card>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} style={input} aria-label="Cuenta">
            <option value="">Todas las cuentas</option>
            {list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={input} aria-label="Categoría">
            <option value="">Todas las categorías</option>
            {[...cats, 'Sin categoría'].map((c) => <option key={c} value={c}>{itemLabel(c, txs.data?.parents)}</option>)}
          </select>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por detalle" style={{ ...input, flex: '1 1 180px' }} aria-label="Buscar" />
        </div>
        {txs.data && txs.data.transactions.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>No hay movimientos con estos filtros en {monthLabel(month)}.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
              <thead>
                <tr><th style={th}>Fecha</th><th style={th}>Detalle</th><th style={th}>Cuenta</th><th style={th}>Categoría</th><th style={th}>Origen</th><th style={{ ...th, textAlign: 'right' }}>Valor</th><th style={th} /></tr>
              </thead>
              <tbody>
                {txs.data?.transactions.map((t) => (
                  <tr key={t.id}>
                    <td style={{ ...td, whiteSpace: 'nowrap', color: ds.textMuted }}>{t.occurred_on.slice(8, 10)}/{t.occurred_on.slice(5, 7)}</td>
                    <td style={td}>
                      <input
                        key={`${t.id}-${t.description}`}
                        defaultValue={t.description}
                        maxLength={200}
                        aria-label="Nombre del movimiento"
                        style={{ ...input, width: '100%', minWidth: 160, padding: '4px 8px', border: '1px solid transparent', background: 'transparent' }}
                        onFocus={(e) => { e.target.style.border = `1px solid ${ds.borderCard}`; e.target.style.background = '#fff'; }}
                        onBlur={(e) => {
                          e.target.style.border = '1px solid transparent';
                          e.target.style.background = 'transparent';
                          const d = e.target.value.trim();
                          if (!d) { e.target.value = t.description; return; }
                          if (d !== t.description) void run(() => pf(`/transactions/${t.id}`, { method: 'PUT', body: { description: d } }));
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = t.description; e.currentTarget.blur(); } }}
                      />
                    </td>
                    <td style={td}>{t.account_name || '—'}</td>
                    <td style={td}>
                      <select value={t.category} aria-label="Categoría del movimiento" style={{ ...input, padding: '4px 6px' }} onChange={(e) => void run(() => pf(`/transactions/${t.id}`, { method: 'PUT', body: { category: e.target.value } }))}>
                        {[...new Set([...cats, t.category])].map((c) => <option key={c} value={c}>{itemLabel(c, txs.data?.parents)}</option>)}
                      </select>
                    </td>
                    <td style={{ ...td, color: ds.textMuted }}>{SOURCE_LABEL[t.source] || t.source}</td>
                    <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600, color: t.amount < 0 ? ds.dangerText : ds.successText }}>{copSigned(t.amount)}</td>
                    <td style={td}>
                      <button type="button" aria-label="Borrar movimiento" title="Borrar" style={{ ...btn, padding: '3px 8px', color: ds.dangerText }} onClick={() => { if (window.confirm('¿Borrar este movimiento?')) void run(() => pf(`/transactions/${t.id}`, { method: 'DELETE' })); }}>×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>Pulsa un detalle para cambiarle el nombre. Si corriges la categoría de un comercio, crea una regla en «Categorías y reglas» para que se aplique a los siguientes.</p>
      </Card>
      {importing ? <ImportDialog accounts={list} onClose={() => setImporting(false)} onDone={() => { txs.reload(); accounts.reload(); }} /> : null}
    </div>
  );
}

function AddForm({ accounts, categories, parents, onSaved }: { accounts: Account[]; categories: string[]; parents?: Record<string, string>; onSaved: () => void }) {
  const [date, setDate] = useState(todayYmd());
  const [description, setDescription] = useState('');
  const [value, setValue] = useState('');
  const [kind, setKind] = useState<'gasto' | 'ingreso'>('gasto');
  const [accountId, setAccountId] = useState('');
  const [category, setCategory] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const n = parseAmount(value) ?? NaN;
    if (!Number.isFinite(n) || n <= 0) return setError('Escribe el valor como un número mayor que cero');
    setBusy(true);
    setError(null);
    try {
      await pf('/transactions', { method: 'POST', body: { date, description, amount: kind === 'gasto' ? -n : n, account_id: accountId ? Number(accountId) : null, category } });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Card title="Nuevo movimiento">
      <ErrorNote message={error} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={input} aria-label="Fecha" />
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Detalle (ej. Supermercado)" style={{ ...input, flex: '1 1 200px' }} aria-label="Detalle" />
        <select value={kind} onChange={(e) => setKind(e.target.value as 'gasto' | 'ingreso')} style={input} aria-label="Tipo">
          <option value="gasto">Gasto</option>
          <option value="ingreso">Ingreso</option>
        </select>
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Valor (ej. 45.000,00)" inputMode="decimal" style={{ ...input, width: 170 }} aria-label="Valor" />
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)} style={input} aria-label="Cuenta">
          <option value="">Sin cuenta</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} style={input} aria-label="Categoría">
          <option value="">Categoría automática</option>
          {categories.map((c) => <option key={c} value={c}>{itemLabel(c, parents)}</option>)}
        </select>
        <button type="button" style={btnPrimary} disabled={busy} onClick={() => void save()}>Guardar</button>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------- Presupuesto */
type BudgetMonth = { month: string; budget: { category: string; amount: number }[]; previous: { category: string; amount: number }[]; categories: string[]; parents?: Record<string, string> };
type BudgetYear = {
  year: number;
  current_month: string;
  categories: string[];
  parents?: Record<string, string>;
  budget: { month: string; category: string; amount: number }[];
  spent: { month: string; category: string; amount: number }[];
};
type YearView = 'ambos' | 'real' | 'presupuesto' | 'diferencia';
const YEAR_VIEWS: [YearView, string][] = [
  ['ambos', 'Real y presupuesto'],
  ['real', 'Solo real'],
  ['presupuesto', 'Solo presupuesto'],
  ['diferencia', 'Diferencia'],
];

export function PresupuestoPage() {
  const [tab, setTab] = useState<'mes' | 'anio'>('mes');
  const [month, setMonth] = useState(currentMonth());
  const [year, setYear] = useState(Number(currentMonth().slice(0, 4)));
  const openMonth = (m: string) => {
    setMonth(m);
    setTab('mes');
  };
  return (
    <div>
      <PageHeader
        title="Presupuesto"
        subtitle={tab === 'mes' ? 'Cuánto quieres gastar en cada categoría este mes, frente a lo que llevas.' : 'Todo el año en una sola vista: lo real y lo presupuestado.'}
        right={
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div role="tablist" style={{ display: 'inline-flex', gap: 3, background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 3 }}>
              {([['mes', 'Mes'], ['anio', `Año ${year}`]] as const).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} style={{ padding: '6px 14px', borderRadius: 7, border: 'none', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: tab === id ? ds.brandBg : 'transparent', color: tab === id ? ds.brand : ds.textSecondary }}>
                  {label}
                </button>
              ))}
            </div>
            {tab === 'mes' ? (
              <MonthPicker month={month} onChange={setMonth} />
            ) : (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <button type="button" aria-label="Año anterior" style={btn} onClick={() => setYear((y) => y - 1)}>‹</button>
                <span style={{ minWidth: 50, textAlign: 'center', fontWeight: 600, color: ds.textPrimary }}>{year}</span>
                <button type="button" aria-label="Año siguiente" style={btn} onClick={() => setYear((y) => y + 1)}>›</button>
              </div>
            )}
          </div>
        }
      />
      {tab === 'mes' ? <BudgetMonthView month={month} /> : <BudgetYearView year={year} onOpenMonth={openMonth} />}
    </div>
  );
}

/** Columna «Total año»: nunca cuenta como mes futuro. */
/** Fila compacta para las tablas de Presupuesto. */
const tdc: React.CSSProperties = { ...td, padding: '3px 8px', lineHeight: 1.25 };
const TOTAL_COL = '0000-00';
/** Acepta «110.000,00», «110000» o «110000.50». Vacío = 0 (quita el límite). */
const parseMoney = (raw: string) => (raw.trim() === '' ? 0 : parseAmount(raw) ?? 0);

function BudgetMonthView({ month }: { month: string }) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const analytics = useAnalytics(month);
  const budget = useLoad(() => pf<BudgetMonth>(`/budget?month=${month}`), `budget-${month}`);
  const spent = new Map(analytics.data?.by_category.map((c) => [c.category, c.amount]) || []);
  const limits = new Map(budget.data?.budget.map((b) => [b.category, b.amount]) || []);
  const before = new Map(budget.data?.previous.map((b) => [b.category, b.amount]) || []);
  const cats = [...new Set([...(budget.data?.categories || []), ...spent.keys()])].filter((c) => c !== 'Ingreso');
  const entries = buildEntries(cats, budget.data?.parents || {});
  const sum = (m: Map<string, number>, names: string[]) => names.reduce((a, n) => a + (m.get(n) || 0), 0);
  const totalBudget = [...limits.values()].reduce((a, b) => a + b, 0);
  const totalSpent = [...spent.values()].reduce((a, b) => a + b, 0);
  const refresh = () => {
    budget.reload();
    analytics.reload();
  };
  const save = async (category: string, raw: string) => {
    setError(null);
    try {
      await pf('/budget', { method: 'PUT', body: { month, category, amount: parseMoney(raw) } });
      setSaved(category);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const copyPrevious = async () => {
    setError(null);
    try {
      const r = await pf<{ copied: number }>('/budget/copy', { method: 'POST', body: { month } });
      setSaved(r.copied ? '__copiado' : '__nada');
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <>
      <ErrorNote message={error || analytics.error || budget.error} />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <Kpi label={`Presupuesto de ${monthLabel(month)}`} value={cop(totalBudget)} />
        <Kpi label="Llevas gastado" value={cop(totalSpent)} hint={totalBudget > 0 ? `${Math.round((totalSpent / totalBudget) * 100)} % del presupuesto` : undefined} />
        <Kpi label="Te queda por gastar" value={cop(totalBudget - totalSpent)} tone={totalBudget - totalSpent >= 0 ? 'good' : 'bad'} />
      </div>
      <Card
        right={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            {saved === '__copiado' ? <span style={{ fontSize: 12, color: ds.successText }}>Copiado del mes anterior</span> : null}
            {saved === '__nada' ? <span style={{ fontSize: 12, color: ds.textMuted }}>No había nada que copiar</span> : null}
            <button type="button" style={btn} onClick={() => void copyPrevious()}>Copiar del mes anterior</button>
          </span>
        }
      >
        <p style={{ margin: '0 0 8px', fontSize: 12, color: ds.textMuted }}>Los cambios se guardan al salir de cada casilla.</p>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr><th style={th}>Categoría</th><th style={th}>Presupuesto de {monthLabel(month)}</th><th style={th}>Llevas</th><th style={{ ...th, width: '28%' }}>Avance</th><th style={{ ...th, textAlign: 'right' }}>Mes anterior</th></tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              if (e.kind === 'group') {
                const gl = sum(limits, e.items);
                const gu = sum(spent, e.items);
                const gp = gl > 0 ? (gu / gl) * 100 : 0;
                return (
                  <tr key={`g:${e.name}`} style={{ background: ds.bgSubtle }}>
                    <td style={{ ...tdc, fontWeight: 700 }}>{e.name}</td>
                    <td style={{ ...tdc, fontWeight: 700 }}>{gl ? cop(gl) : '—'}</td>
                    <td style={{ ...tdc, fontWeight: 700 }}>{cop(gu)}</td>
                    <td style={tdc}>{gl > 0 ? <span style={{ fontSize: 12, color: gp > 100 ? ds.dangerText : ds.textMuted }}>{Math.round(gp)} %</span> : null}</td>
                    <td style={{ ...tdc, textAlign: 'right', color: ds.textMuted }}>{sum(before, e.items) ? cop(sum(before, e.items)) : '—'}</td>
                  </tr>
                );
              }
              const c = e.name;
              const limit = limits.get(c) || 0;
              const used = spent.get(c) || 0;
              const pct = limit > 0 ? (used / limit) * 100 : 0;
              return (
                <tr key={c}>
                  <td style={{ ...tdc, paddingLeft: e.indent ? 28 : undefined, color: e.indent ? ds.textSecondary : undefined }}>{c}</td>
                  <td style={tdc}>
                    <input
                      key={`${month}-${c}-${limit}`}
                      defaultValue={limit ? num2(limit) : ''}
                      placeholder="0,00"
                      inputMode="numeric"
                      aria-label={`Presupuesto de ${c}`}
                      style={{ ...input, width: 130, padding: '3px 8px' }}
                      onFocus={(e) => e.target.select()}
                      onBlur={(e) => { if (parseMoney(e.target.value) !== limit) void save(c, e.target.value); }}
                    />
                    {saved === c ? <span style={{ marginLeft: 8, fontSize: 12, color: ds.successText }}>Guardado</span> : null}
                  </td>
                  <td style={tdc}>{cop(used)}</td>
                  <td style={tdc}>
                    {limit > 0 ? (
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ flex: 1, height: 10, background: ds.bgSubtle, borderRadius: 6, overflow: 'hidden' }}>
                          <span style={{ display: 'block', height: '100%', width: `${Math.min(100, pct)}%`, background: pct > 100 ? ds.dangerText : pct > 80 ? ds.warningText : ds.successText }} />
                        </span>
                        <span style={{ width: 44, fontSize: 12, color: pct > 100 ? ds.dangerText : ds.textMuted }}>{Math.round(pct)} %</span>
                      </span>
                    ) : <span style={{ fontSize: 12, color: ds.textMuted }}>Escribe un límite</span>}
                  </td>
                  <td style={{ ...tdc, textAlign: 'right', color: ds.textMuted }}>{before.has(c) ? cop(before.get(c) || 0) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p style={{ margin: '12px 0 0', fontSize: 12, color: ds.textMuted }}>Las categorías y los gastos se añaden, cambian y quitan en <Link to="/personal/reglas" style={{ color: ds.brand }}>Categorías y reglas</Link>.</p>
      </Card>
    </>
  );
}

function BudgetYearView({ year, onOpenMonth }: { year: number; onOpenMonth: (m: string) => void }) {
  const [view, setView] = useState<YearView>('ambos');
  const { data, error } = useLoad(() => pf<BudgetYear>(`/budget/year?year=${year}`), `year-${year}`);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const budgetOf = new Map(data?.budget.map((b) => [`${b.month}|${b.category}`, b.amount]) || []);
  const spentOf = new Map(data?.spent.map((b) => [`${b.month}|${b.category}`, b.amount]) || []);
  const cats = (data?.categories || []).filter((c) => months.some((m) => budgetOf.has(`${m}|${c}`) || spentOf.has(`${m}|${c}`)));
  const now = data?.current_month || currentMonth();
  const entries = buildEntries(cats, data?.parents || {});
  const sumOf = (map: Map<string, number>, m: string, names: string[]) => names.reduce((a, n) => a + (map.get(`${m}|${n}`) || 0), 0);
  const monthTotal = (m: string, map: Map<string, number>) => cats.reduce((a, c) => a + (map.get(`${m}|${c}`) || 0), 0);
  const yearBudget = months.reduce((a, m) => a + monthTotal(m, budgetOf), 0);
  const yearSpent = months.reduce((a, m) => a + monthTotal(m, spentOf), 0);
  const closed = months.filter((m) => m <= now && monthTotal(m, budgetOf) > 0);
  const within = closed.filter((m) => monthTotal(m, spentOf) <= monthTotal(m, budgetOf)).length;

  /** Una casilla según lo que se quiera ver. */
  const cell = (m: string, budget: number, real: number) => {
    const future = m > now;
    const over = budget > 0 && real > budget;
    const color = over ? ds.dangerText : undefined;
    if (view === 'real') return <span style={{ color }}>{future || !real ? '—' : num2(real)}</span>;
    if (view === 'presupuesto') return <span>{budget ? num2(budget) : '—'}</span>;
    if (view === 'diferencia') {
      if (future || !budget) return <span style={{ color: ds.textMuted }}>—</span>;
      const d = budget - real;
      return <span style={{ color: d < 0 ? ds.dangerText : ds.successText, fontWeight: 600 }}>{d < 0 ? '-' : '+'}{num2(Math.abs(d))}</span>;
    }
    return (
      <span style={{ color }}>
        {future || !real ? '—' : num2(real)}
        {budget ? <span style={{ display: 'block', fontSize: 10, lineHeight: 1.1, color: ds.textMuted, fontWeight: 400 }}>de {num2(budget)}</span> : null}
      </span>
    );
  };
  const cellStyle = (m: string): React.CSSProperties => ({ ...tdc, textAlign: 'right', whiteSpace: 'nowrap', fontSize: 12, padding: '3px 5px', lineHeight: 1.2, background: m === now ? ds.brandBg : undefined, cursor: 'pointer' });

  return (
    <>
      <ErrorNote message={error} />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <Kpi label={`Presupuesto de ${year}`} value={cop(yearBudget)} />
        <Kpi label="Gastado (real)" value={cop(yearSpent)} hint={yearBudget > 0 ? `${Math.round((yearSpent / yearBudget) * 100)} % del presupuesto del año` : undefined} />
        <Kpi label="Meses dentro del presupuesto" value={closed.length ? `${within} de ${closed.length}` : '—'} hint="Meses con presupuesto que ya llegaron" />
      </div>
      <Card
        right={
          <div role="tablist" aria-label="Qué ver" style={{ display: 'inline-flex', gap: 3, background: ds.bgSubtle, borderRadius: 9, padding: 3, flexWrap: 'wrap' }}>
            {YEAR_VIEWS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} style={{ padding: '5px 11px', borderRadius: 7, border: 'none', fontSize: 12, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: view === id ? ds.bgCard : 'transparent', color: view === id ? ds.brand : ds.textSecondary }}>
                {label}
              </button>
            ))}
          </div>
        }
      >
        {data && cats.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Todavía no hay presupuestos ni gastos en {year}. Define el presupuesto de un mes en la pestaña «Mes».</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1500 }}>
              <thead>
                <tr>
                  <th style={th}>Categoría</th>
                  {months.map((m) => (
                    <th key={m} style={{ ...th, textAlign: 'right', padding: '6px 5px', textTransform: 'capitalize', background: m === now ? ds.brandBg : undefined, cursor: 'pointer' }} onClick={() => onOpenMonth(m)} title="Abrir este mes">
                      {monthLabel(m, true)}
                    </th>
                  ))}
                  <th style={{ ...th, textAlign: 'right' }}>Total año</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => {
                  const tb = months.reduce((a, m) => a + sumOf(budgetOf, m, e.items), 0);
                  const tr = months.reduce((a, m) => a + sumOf(spentOf, m, e.items), 0);
                  return (
                    <tr key={`${e.kind}:${e.name}`} style={e.kind === 'group' ? { background: ds.bgSubtle } : undefined}>
                      <td style={{ ...tdc, fontWeight: e.kind === 'group' ? 700 : undefined, paddingLeft: e.indent ? 28 : undefined, color: e.indent ? ds.textSecondary : undefined }}>{e.name}</td>
                      {months.map((m) => (
                        <td key={m} style={cellStyle(m)} onClick={() => onOpenMonth(m)}>{cell(m, sumOf(budgetOf, m, e.items), sumOf(spentOf, m, e.items))}</td>
                      ))}
                      <td style={{ ...tdc, textAlign: 'right', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 700 }}>{cell(TOTAL_COL, tb, tr)}</td>
                    </tr>
                  );
                })}
                <tr>
                  <td style={{ ...tdc, fontWeight: 700, borderTop: `2px solid ${ds.borderCard}` }}>Total</td>
                  {months.map((m) => (
                    <td key={m} style={{ ...cellStyle(m), fontWeight: 700, borderTop: `2px solid ${ds.borderCard}` }} onClick={() => onOpenMonth(m)}>
                      {cell(m, monthTotal(m, budgetOf), monthTotal(m, spentOf))}
                    </td>
                  ))}
                  <td style={{ ...tdc, textAlign: 'right', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 700, borderTop: `2px solid ${ds.borderCard}` }}>{cell(TOTAL_COL, yearBudget, yearSpent)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>Valores en pesos colombianos (COP). Pulsa un mes para abrirlo y editar su presupuesto. Los meses que aún no llegan muestran solo el presupuesto. En rojo, lo que se pasó del límite.</p>
      </Card>
    </>
  );
}

/* ------------------------------------------------ Gastos fijos y suscripciones */
export function SuscripcionesPage() {
  const { data, error } = useAnalytics(currentMonth());
  const list = data?.recurring || [];
  const total = list.reduce((a, r) => a + r.monthly, 0);
  return (
    <div>
      <PageHeader title="Gastos fijos y suscripciones" subtitle="Cobros que se repiten cada mes con un valor parecido. Se detectan solos con tus movimientos." />
      <ErrorNote message={error} />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <Kpi label="Gasto fijo estimado al mes" value={cop(total)} hint={`${list.length} cobros que se repiten`} />
        <Kpi label="Al año" value={cop(total * 12)} />
      </div>
      <Card>
        {list.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Todavía no hay cobros repetidos. Hacen falta al menos dos meses de movimientos del mismo comercio.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Comercio</th><th style={th}>Categoría</th><th style={th}>Meses vistos</th><th style={{ ...th, textAlign: 'right' }}>Al mes</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.name}><td style={td}>{r.name}</td><td style={td}>{r.category}</td><td style={td}>{r.months_seen}</td><td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{cop(r.monthly)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------ Plantillas de análisis */
const TEMPLATES = [
  ['categoria', 'Gasto por categoría'],
  ['ingresos', 'Ingresos vs gastos'],
  ['presupuesto', 'Presupuesto vs real'],
  ['suscripciones', 'Suscripciones'],
  ['flujo', 'Flujo acumulado'],
] as const;

export function PlantillasPage() {
  const [month, setMonth] = useState(currentMonth());
  const [tpl, setTpl] = useState<(typeof TEMPLATES)[number][0]>('categoria');
  const { data, error } = useAnalytics(month);
  const maxCat = Math.max(0, ...(data?.by_category.map((c) => c.amount) || [0]));
  const series = data?.series || [];
  const maxSeries = Math.max(1, ...series.flatMap((s) => [s.income, s.expense]));
  return (
    <div>
      <PageHeader title="Plantillas de análisis" subtitle="Elige una plantilla y se llena sola con tus movimientos." right={<MonthPicker month={month} onChange={setMonth} />} />
      <ErrorNote message={error} />
      <div role="tablist" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
        {TEMPLATES.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tpl === id} onClick={() => setTpl(id)} style={tpl === id ? btnPrimary : btn}>{label}</button>
        ))}
      </div>

      {tpl === 'categoria' ? (
        <Card title={`Gasto por categoría · ${monthLabel(month)}`}>
          {data?.by_category.length ? data.by_category.map((c, i) => <BarRow key={c.category} label={c.category} value={c.amount} max={maxCat} color={colorOf(i)} />) : <Empty />}
        </Card>
      ) : null}

      {tpl === 'ingresos' ? (
        <Card title="Ingresos vs gastos · últimos 6 meses">
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, height: 190, paddingTop: 10 }}>
            {series.map((s) => (
              <div key={s.month} style={{ flex: 1, textAlign: 'center', fontSize: 11, color: ds.textMuted }}>
                <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', justifyContent: 'center', height: 150 }}>
                  <span title={`Ingresos ${cop(s.income)}`} style={{ width: 20, height: `${(s.income / maxSeries) * 100}%`, background: '#1d9e75', borderRadius: '4px 4px 0 0' }} />
                  <span title={`Gastos ${cop(s.expense)}`} style={{ width: 20, height: `${(s.expense / maxSeries) * 100}%`, background: ds.brand, borderRadius: '4px 4px 0 0' }} />
                </div>
                <div style={{ marginTop: 6, textTransform: 'capitalize' }}>{monthLabel(s.month, true)}</div>
                <div style={{ color: s.income - s.expense >= 0 ? ds.successText : ds.dangerText }}>{copSigned(s.income - s.expense)}</div>
              </div>
            ))}
          </div>
          <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}><span style={{ color: '#1d9e75' }}>■</span> Ingresos &nbsp; <span style={{ color: ds.brand }}>■</span> Gastos &nbsp; Debajo de cada mes: lo que quedó.</p>
        </Card>
      ) : null}

      {tpl === 'presupuesto' ? (
        <Card title={`Presupuesto vs real · ${monthLabel(month)}`}>
          {data?.budget_vs_real.length ? (
            data.budget_vs_real.map((b) => (
              <BarRow key={b.category} label={b.category} value={b.spent} max={Math.max(b.budget, b.spent)} color={b.spent > b.budget ? ds.dangerText : ds.successText} right={`${cop(b.spent)} de ${cop(b.budget)}`} />
            ))
          ) : (
            <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Aún no tienes presupuestos. Defínelos en <Link to="/personal/presupuesto" style={{ color: ds.brand }}>Presupuesto</Link>.</p>
          )}
        </Card>
      ) : null}

      {tpl === 'suscripciones' ? (
        <Card title="Suscripciones y gastos fijos detectados">
          {data?.recurring.length ? data.recurring.map((r, i) => <BarRow key={r.name} label={r.name} value={r.monthly} max={data.recurring[0].monthly} color={colorOf(i)} />) : <Empty />}
        </Card>
      ) : null}

      {tpl === 'flujo' ? (
        <Card title="Flujo acumulado · últimos 6 meses">
          <FlowChart values={series.map((s) => s.cumulative)} labels={series.map((s) => monthLabel(s.month, true))} />
          <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textMuted }}>Es la suma de ingresos menos gastos mes a mes. No es el saldo de tus cuentas, porque los bancos no entregan el saldo al importar movimientos.</p>
        </Card>
      ) : null}
    </div>
  );
}

function Empty() {
  return <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Todavía no hay datos para esta plantilla en el periodo elegido.</p>;
}

function FlowChart({ values, labels }: { values: number[]; labels: string[] }) {
  if (!values.length) return <Empty />;
  const w = 560;
  const h = 170;
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const x = (i: number) => 30 + (i * (w - 60)) / Math.max(1, values.length - 1);
  const y = (v: number) => 14 + ((max - v) / span) * (h - 44);
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', maxWidth: 640 }} role="img" aria-label="Flujo acumulado">
      <line x1={30} x2={w - 30} y1={y(0)} y2={y(0)} stroke={ds.borderRow} strokeDasharray="4 4" />
      <path d={path} fill="none" stroke={ds.brand} strokeWidth={2.5} />
      {values.map((v, i) => (
        <g key={labels[i] + i}>
          <circle cx={x(i)} cy={y(v)} r={4} fill={ds.brand} />
          <text x={x(i)} y={h - 8} textAnchor="middle" fontSize={11} fill="currentColor" style={{ textTransform: 'capitalize' }}>{labels[i]}</text>
          <text x={x(i)} y={y(v) - 9} textAnchor="middle" fontSize={10} fill="currentColor">{cop(v)}</text>
        </g>
      ))}
    </svg>
  );
}

/* ------------------------------------------------------ Cuentas e integraciones */
const BANK_PRESETS: { bank: string; label: string }[] = [
  { bank: 'nequi', label: 'Nequi' },
  { bank: 'nu', label: 'Nu' },
  { bank: 'bancolombia', label: 'Bancolombia' },
];

export function CuentasPage() {
  const { data, error, reload } = useLoad(() => pf<{ accounts: Account[] }>('/accounts'), 'accounts');
  const [importFor, setImportFor] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [otherName, setOtherName] = useState('');
  const accounts = data?.accounts || [];
  const act = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div>
      <PageHeader title="Cuentas e integraciones" subtitle="Añade tus cuentas y trae sus movimientos." />
      <ErrorNote message={err || error} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        {accounts.map((a) => (
          <div key={a.id} style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: '16px 18px' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>{a.name}</div>
            <div style={{ fontSize: 12, color: ds.textMuted, margin: '2px 0 8px' }}>{BANK_LABEL[a.bank] || a.bank}</div>
            <div style={{ fontSize: 13, color: ds.textSecondary }}>{a.movements ? `${a.movements} movimientos · último ${a.last_date ? String(a.last_date).slice(0, 10) : ''}` : 'Sin movimientos todavía'}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button type="button" style={btnPrimary} onClick={() => setImportFor(a.id)}>Importar extracto</button>
              <button type="button" style={{ ...btn, color: ds.dangerText }} onClick={() => { if (window.confirm(`¿Quitar la cuenta ${a.name}? Sus movimientos se conservan sin cuenta.`)) void act(() => pf(`/accounts/${a.id}`, { method: 'DELETE' })); }}>Quitar</button>
            </div>
          </div>
        ))}
      </div>

      <Card title="Añadir cuenta">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {BANK_PRESETS.map((p) => (
            <button key={p.bank} type="button" style={btn} disabled={accounts.some((a) => a.bank === p.bank)} onClick={() => void act(() => pf('/accounts', { method: 'POST', body: { name: p.label, bank: p.bank } }))}>
              + {p.label}
            </button>
          ))}
          <input value={otherName} onChange={(e) => setOtherName(e.target.value)} placeholder="Otra cuenta (nombre)" style={{ ...input, width: 190 }} aria-label="Nombre de otra cuenta" />
          <button type="button" style={btn} disabled={otherName.trim().length < 2} onClick={() => void act(async () => { await pf('/accounts', { method: 'POST', body: { name: otherName.trim(), bank: 'otro' } }); setOtherName(''); })}>Añadir</button>
        </div>
      </Card>

      <Card title="Cómo entran los movimientos">
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Vía</th><th style={th}>Qué hace</th><th style={th}>Estado</th></tr></thead>
          <tbody>
            <Via name="Extracto" what="Subes el CSV o el Excel que descargas de tu banco; KOVO lo lee y lo categoriza." state="Disponible" ok />
            <Via name="Entrada manual" what="Añades un gasto en segundos desde Movimientos." state="Disponible" ok />
            <Via name="Correos de aviso" what="KOVO leería los avisos de compra y transferencia de tu correo y registraría el movimiento al instante." state="Pronto: falta confirmar qué avisos envía cada banco" />
            <Via name="Conexión directa del banco" what="Sin subir nada. Depende de las finanzas abiertas obligatorias en Colombia." state="Más adelante" />
          </tbody>
        </table>
      </Card>
      {importFor !== null ? <ImportDialog accounts={accounts} accountId={importFor} onClose={() => setImportFor(null)} onDone={reload} /> : null}
    </div>
  );
}

function Via({ name, what, state, ok }: { name: string; what: string; state: string; ok?: boolean }) {
  return (
    <tr>
      <td style={{ ...td, fontWeight: 600, width: '22%' }}>{name}</td>
      <td style={td}>{what}</td>
      <td style={{ ...td, width: '26%' }}>
        <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 7, background: ok ? ds.successBg : ds.bgSubtle, color: ok ? ds.successText : ds.textSecondary }}>{state}</span>
      </td>
    </tr>
  );
}

/* ------------------------------------------------------ Categorías y reglas */
export function ReglasPage() {
  const { data, error, reload } = useLoad(() => pf<{ rules: { id: number; pattern: string; category: string }[]; categories: string[]; parents?: Record<string, string> }>('/rules'), 'rules');
  const [pattern, setPattern] = useState('');
  const [category, setCategory] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const cats = (data?.categories || []).filter((c) => c !== 'Ingreso');
  const act = async (fn: () => Promise<unknown>) => {
    setErr(null);
    setNote(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div>
      <PageHeader title="Categorías y reglas" subtitle="Tus categorías y las palabras que las asignan solas." />
      <ErrorNote message={err || error} />
      <CategoriesManager onChanged={reload} />
      <Card title="Nueva regla">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 13 }}>Si el detalle contiene</span>
          <input value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="ej. rappi" style={{ ...input, width: 170 }} aria-label="Palabra" />
          <span style={{ fontSize: 13 }}>la categoría es</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={input} aria-label="Categoría">
            <option value="">Elige…</option>
            {cats.map((c) => <option key={c} value={c}>{itemLabel(c, data?.parents)}</option>)}
          </select>
          <button type="button" style={btnPrimary} disabled={pattern.trim().length < 2 || !category} onClick={() => void act(async () => { await pf('/rules', { method: 'POST', body: { pattern, category } }); setPattern(''); })}>Guardar</button>
        </div>
      </Card>
      <Card title="Tus reglas" right={<button type="button" style={btn} onClick={() => void act(async () => { const r = await pf<{ changed: number }>('/rules/apply', { method: 'POST' }); setNote(`${r.changed} movimientos recategorizados.`); })}>Aplicar a mis movimientos</button>}>
        {note ? <p style={{ margin: '0 0 10px', fontSize: 13, color: ds.successText }}>{note}</p> : null}
        {data && data.rules.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Aún no tienes reglas propias. KOVO ya reconoce comercios comunes (Netflix, Uber, supermercados…); tus reglas siempre tienen prioridad.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {data?.rules.map((r) => (
                <tr key={r.id}>
                  <td style={td}>Contiene «{r.pattern}»</td>
                  <td style={td}>{r.category}</td>
                  <td style={{ ...td, textAlign: 'right' }}><button type="button" style={{ ...btn, color: ds.dangerText, padding: '3px 8px' }} aria-label="Quitar regla" onClick={() => void act(() => pf(`/rules/${r.id}`, { method: 'DELETE' }))}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p style={{ margin: '12px 0 0', fontSize: 12, color: ds.textMuted }}>Las categorías que corriges a mano en Movimientos no se tocan al aplicar reglas.</p>
      </Card>
    </div>
  );
}

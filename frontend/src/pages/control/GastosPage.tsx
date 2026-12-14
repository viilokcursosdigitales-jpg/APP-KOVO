import { useEffect, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { loadBudget, saveBudget, type BudgetLine } from '../../control/api';
import { MONTHS, yearTotals } from '../../control/meses';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page, Table, Tabs } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { parseAmount } from '../../fisico/data';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice, Stat } from '../../fisico/ui';

type Field = 'budget' | 'actual';
/** Los valores se escriben en miles; se guardan completos. */
type Row = { name: string; budget: string[]; actual: string[] };

const EXAMPLE = ['Sueldo fijo del dueño', 'Equipo', 'Primas', 'Arriendo de bodega', 'Software y servicios'];
const blank = (name: string): Row => ({ name, budget: Array(12).fill(''), actual: Array(12).fill('') });
const toFull = (s: string) => {
  const v = parseAmount(s || '0');
  return Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : 0;
};
const toText = (v: number) => (v ? String(v / 1000).replace('.', ',') : '');
const toLines = (rows: Row[]): BudgetLine[] =>
  rows.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), budget: r.budget.map(toFull), actual: r.actual.map(toFull) }));

const CELL_TEXT = { fontFamily: 'inherit', fontSize: 13 } as const;

/** Casilla tan ancha como el texto más largo de su columna, con 20 px libres a cada lado. */
function FitInput({ value, ...props }: InputHTMLAttributes<HTMLInputElement> & { value: string }) {
  return (
    <span style={{ display: 'inline-grid', width: '100%' }}>
      <span aria-hidden style={{ ...CELL_TEXT, gridArea: '1 / 1', visibility: 'hidden', whiteSpace: 'pre', padding: '0 20px', border: '1px solid transparent' }}>
        {value || '0'}
      </span>
      <input {...props} value={value} size={1} style={{ ...smallInput, ...CELL_TEXT, gridArea: '1 / 1', width: '100%', minWidth: 0, padding: '7px 20px' }} />
    </span>
  );
}

const Figure = ({ children }: { children: ReactNode }) => <strong style={{ display: 'block', padding: '0 20px', whiteSpace: 'nowrap' }}>{children}</strong>;

/** Tarjetas que crecen con su contenido: ninguna cifra queda por fuera. */
function CardRow({ children }: { children: ReactNode[] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
      {children.map((c, i) => (
        <div key={i} style={{ flex: '1 0 auto', minWidth: 180, display: 'grid', whiteSpace: 'nowrap' }}>
          {c}
        </div>
      ))}
    </div>
  );
}

export default function GastosPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [tab, setTab] = useState<Field>('budget');
  const [loaded, setLoaded] = useState<{ year: number; rows: Row[] } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const rows = loaded?.year === year ? loaded.rows : null;

  useEffect(() => {
    let cancelled = false;
    loadBudget(year)
      .then((lines) => {
        if (cancelled) return;
        const next = lines.length
          ? lines.map((l) => ({ name: l.name, budget: l.budget.map(toText), actual: l.actual.map(toText) }))
          : EXAMPLE.map(blank);
        setLoaded({ year, rows: next });
        setDirty(false);
      })
      .catch((e: Error) => {
        if (!cancelled) setErr(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [year]);

  const change = (next: Row[]) => {
    setLoaded({ year, rows: next });
    setDirty(true);
    setMsg('');
  };

  const save = async () => {
    if (!rows) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await saveBudget(year, toLines(rows));
      setDirty(false);
      setMsg(`Gastos de ${year} guardados.`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const lines = rows ? toLines(rows) : [];
  const totals = yearTotals(lines, tab);
  const budgetTotals = yearTotals(lines, 'budget');
  const total = totals.reduce((s, v) => s + v, 0);
  const top = Math.max(0, ...totals);
  const filled = totals.filter((v) => v > 0).length;
  const thousands = (v: number) => fmt.n(v / 1000);
  const word = tab === 'budget' ? 'Presupuesto' : 'Gasto real';

  return (
    <Page>
      <Bar
        right={
          canEdit ? (
            <button type="button" style={buttonSt(true)} disabled={busy || !rows} onClick={() => void save()}>
              {busy ? 'Guardando…' : 'Guardar'}
            </button>
          ) : null
        }
      >
        <select
          style={smallInput}
          value={year}
          aria-label="Año"
          onChange={(e) => {
            if (dirty && !window.confirm('Hay cambios sin guardar. ¿Cambiar de año y perderlos?')) return;
            setDirty(false);
            setMsg('');
            setErr('');
            setYear(Number(e.target.value));
          }}
        >
          {[-1, 0, 1].map((d) => {
            const y = new Date().getFullYear() + d;
            return (
              <option key={y} value={y}>
                Año: {y}
              </option>
            );
          })}
        </select>
        {canEdit && rows ? (
          <>
            <button type="button" style={buttonSt(false)} onClick={() => change(rows.map((r) => ({ ...r, [tab]: Array(12).fill(r[tab][0]) })))}>
              Repetir enero en todo el año
            </button>
            <button type="button" style={buttonSt(false)} onClick={() => change([...rows, blank('')])}>
              + Agregar concepto
            </button>
          </>
        ) : null}
      </Bar>

      <Tabs<Field>
        items={[
          ['budget', 'Presupuesto'],
          ['actual', 'Real'],
        ]}
        value={tab}
        onChange={setTab}
      />

      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      {!rows && !err ? <p>Cargando…</p> : null}

      {rows ? (
        <>
          <CardRow>
            <Stat label={`${word} del año`} value={fmt.money(total)} hint="enero a diciembre" />
            <Stat label="Promedio por mes" value={fmt.money(filled ? total / filled : 0)} hint={filled && filled < 12 ? `de ${filled} ${filled === 1 ? 'mes' : 'meses'} con valor` : undefined} />
            <Stat label="Mes más alto" value={fmt.money(top)} hint={top ? MONTHS.filter((_, i) => totals[i] === top).join(', ').toLowerCase() : undefined} />
          </CardRow>

          <Card title={`${word} mes por mes (valores en miles)`}>
            <Table
              head={['Concepto', ...MONTHS.map((m) => m.slice(0, 3)), 'Año', '']}
              rows={[
                ...rows.map((r, i) => [
                  <FitInput
                    value={r.name}
                    disabled={!canEdit}
                    aria-label={`Nombre del concepto ${i + 1}`}
                    onChange={(e) => change(rows.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))}
                  />,
                  ...r[tab].map((v, m) => (
                    <FitInput
                      inputMode="decimal"
                      value={v}
                      placeholder="0"
                      disabled={!canEdit}
                      aria-label={`${r.name || `Concepto ${i + 1}`} en ${MONTHS[m]}`}
                      onChange={(e) =>
                        change(rows.map((x, k) => (k === i ? { ...x, [tab]: x[tab].map((y, j) => (j === m ? e.target.value : y)) } : x)))
                      }
                    />
                  )),
                  <Figure>{thousands(r[tab].reduce((s, v) => s + toFull(v), 0))}</Figure>,
                  canEdit ? (
                    <button
                      type="button"
                      aria-label={`Quitar ${r.name || 'concepto'}`}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: ds.textSecondary }}
                      onClick={() => change(rows.filter((_, k) => k !== i))}
                    >
                      ✕
                    </button>
                  ) : null,
                ]),
                [<Figure>Total</Figure>, ...totals.map((v) => <Figure>{thousands(v)}</Figure>), <Figure>{thousands(total)}</Figure>, null],
              ]}
            />
          </Card>

          <CardRow>
            {MONTHS.map((m, i) => (
              <Stat
                key={m}
                label={m}
                value={fmt.money(totals[i])}
                tone={tab === 'actual' && totals[i] > budgetTotals[i] ? 'bad' : null}
                hint={tab === 'budget' ? 'presupuestado' : `de ${fmt.money(budgetTotals[i])} presupuestado`}
              />
            ))}
          </CardRow>
        </>
      ) : null}
    </Page>
  );
}

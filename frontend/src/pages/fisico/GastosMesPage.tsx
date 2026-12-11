import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { loadMonthExpenses, parseAmount, sendJson, type MonthData, type MonthExpense } from '../../fisico/data';
import { buttonSt, card, inputSt, td, th, useFmt } from '../../fisico/format';
import { Notice, PeriodSelect, Pill, SectionTitle } from '../../fisico/ui';

type Draft = { goal: string; values: Record<string, { budget: string; actual: string }> };

const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const keyOf = (i: { kind: string; category: string }) => `${i.kind}|${i.category}`;
const asText = (n: number) => (n ? String(Math.round(n)) : '');
const asNum = (s: string) => {
  const v = parseAmount(s || '0');
  return Number.isFinite(v) && v >= 0 ? v : NaN;
};

function lastMonths(count: number): { value: string; label: string }[] {
  const now = new Date();
  const out: { value: string; label: string }[] = [];
  for (let i = 0; i < count; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: `${MONTHS_ES[d.getMonth()]} ${d.getFullYear()}` });
  }
  return out;
}

function toDraft(d: MonthData): Draft {
  const values: Draft['values'] = {};
  for (const it of d.items) values[keyOf(it)] = { budget: asText(it.budget), actual: asText(it.actual) };
  return { goal: asText(d.sales_goal), values };
}

/** Gastos del mes: presupuesto contra real por categoría, meta de ventas y cierre del mes. */
export default function GastosMesPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const months = useMemo(() => lastMonths(12), []);
  const [month, setMonth] = useState(months[0].value);
  const [data, setData] = useState<MonthData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback((m: string) => {
    setData(null);
    setDraft(null);
    setErr('');
    setMsg('');
    loadMonthExpenses(m)
      .then((d) => {
        setData(d);
        setDraft(toDraft(d));
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  useEffect(() => load(month), [month, load]);

  const dirty = useMemo(() => {
    if (!data || !draft) return false;
    return JSON.stringify(toDraft(data)) !== JSON.stringify(draft);
  }, [data, draft]);

  const items: MonthExpense[] = useMemo(() => {
    if (!data || !draft) return [];
    return data.items.map((it) => {
      const v = draft.values[keyOf(it)] || { budget: '', actual: '' };
      return { ...it, budget: asNum(v.budget), actual: asNum(v.actual) };
    });
  }, [data, draft]);

  const invalid = items.some((i) => Number.isNaN(i.budget) || Number.isNaN(i.actual)) || Number.isNaN(asNum(draft?.goal || ''));
  const sumOf = (kind: 'admin' | 'fin', f: 'budget' | 'actual') => items.filter((i) => i.kind === kind).reduce((a, i) => a + (Number.isFinite(i[f]) ? i[f] : 0), 0);
  const admB = sumOf('admin', 'budget');
  const admA = sumOf('admin', 'actual');
  const finB = sumOf('fin', 'budget');
  const finA = sumOf('fin', 'actual');
  const goal = draft ? asNum(draft.goal) || 0 : 0;
  const rate = goal > 0 ? (admB / goal) * 100 : 0;
  const closed = Boolean(data?.closed);

  const save = async () => {
    if (!draft || invalid) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const saved = await sendJson<MonthData>('/api/fisico/finanzas/gastos-mes', 'PUT', {
        month,
        sales_goal: asNum(draft.goal) || 0,
        items: items.map((i) => ({ kind: i.kind, category: i.category, budget: i.budget, actual: i.actual })),
      });
      setData(saved);
      setDraft(toDraft(saved));
      setMsg('Guardado');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setClosed = async (value: boolean) => {
    if (dirty) {
      setErr('Guarda los cambios antes de cambiar el estado del mes.');
      return;
    }
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const saved = await sendJson<MonthData>('/api/fisico/finanzas/gastos-mes/cierre', 'PUT', { month, closed: value });
      setData(saved);
      setDraft(toDraft(saved));
      setMsg(value ? 'Mes cerrado: presupuesto y meta quedan bloqueados.' : 'Mes reabierto.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setVal = (k: string, f: 'budget' | 'actual', v: string) =>
    setDraft((d) => (d ? { ...d, values: { ...d.values, [k]: { ...(d.values[k] || { budget: '', actual: '' }), [f]: v } } } : d));

  const table = (kind: 'admin' | 'fin') => {
    const rows = items.filter((i) => i.kind === kind);
    const tb = kind === 'admin' ? admB : finB;
    const ta = kind === 'admin' ? admA : finA;
    const diffTot = tb - ta;
    return (
      <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620 }}>
          <thead>
            <tr>
              <th style={th}>Categoría</th>
              <th style={{ ...th, textAlign: 'right' }}>Presupuesto</th>
              <th style={{ ...th, textAlign: 'right' }}>Real</th>
              <th style={{ ...th, textAlign: 'right' }}>Diferencia</th>
              <th style={{ ...th, textAlign: 'right', minWidth: 120 }}>Ejecutado</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const k = keyOf(r);
              const v = draft?.values[k] || { budget: '', actual: '' };
              const b = Number.isFinite(r.budget) ? r.budget : 0;
              const a = Number.isFinite(r.actual) ? r.actual : 0;
              const diff = b - a;
              const pc = b > 0 ? (a / b) * 100 : a > 0 ? 100 : 0;
              return (
                <tr key={k}>
                  <td style={td}>{r.category}</td>
                  <td style={{ ...td, textAlign: 'right' }}>
                    <input
                      aria-label={`Presupuesto de ${r.category}`}
                      style={{ ...inputSt, width: 130, textAlign: 'right' }}
                      inputMode="numeric"
                      value={v.budget}
                      disabled={!canEdit || closed}
                      onChange={(e) => setVal(k, 'budget', e.target.value)}
                    />
                  </td>
                  <td style={{ ...td, textAlign: 'right' }}>
                    <input
                      aria-label={`Real de ${r.category}`}
                      style={{ ...inputSt, width: 130, textAlign: 'right' }}
                      inputMode="numeric"
                      value={v.actual}
                      disabled={!canEdit}
                      onChange={(e) => setVal(k, 'actual', e.target.value)}
                    />
                  </td>
                  <td style={{ ...td, textAlign: 'right', color: diff < 0 ? ds.dangerText : undefined }}>
                    {diff < 0 ? 'se pasó ' : 'sobran '}
                    {fmt.money(Math.abs(diff))}
                  </td>
                  <td style={{ ...td, textAlign: 'right' }}>
                    <div style={{ height: 8, borderRadius: 4, background: ds.bgSubtle, minWidth: 90 }}>
                      <div style={{ height: '100%', width: `${Math.min(100, pc)}%`, borderRadius: 4, background: pc > 100 ? '#b91c1c' : '#1d5bd8' }} />
                    </div>
                    <div style={{ fontSize: 11, color: ds.textMuted }}>{Math.round(pc)} %</div>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td style={{ ...td, fontWeight: 800, background: ds.bgSubtle }}>Total</td>
              <td style={{ ...td, textAlign: 'right', fontWeight: 800, background: ds.bgSubtle }}>{fmt.money(tb)}</td>
              <td style={{ ...td, textAlign: 'right', fontWeight: 800, background: ds.bgSubtle }}>{fmt.money(ta)}</td>
              <td style={{ ...td, textAlign: 'right', fontWeight: 800, background: ds.bgSubtle, color: diffTot < 0 ? ds.dangerText : undefined }}>
                {diffTot < 0 ? 'se pasó ' : 'sobran '}
                {fmt.money(Math.abs(diffTot))}
              </td>
              <td style={{ ...td, background: ds.bgSubtle }} />
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  const kpis: [string, string, string][] = [
    ['Gastos administrativos', fmt.money(admA), `presupuesto ${fmt.money(admB)}`],
    ['Gastos financieros', fmt.money(finA), `presupuesto ${fmt.money(finB)}`],
    ['Total gastos del mes', fmt.money(admA + finA), `presupuesto ${fmt.money(admB + finB)}`],
    ['% para el informe diario', goal > 0 ? `${rate.toFixed(1).replace('.', ',')} %` : '—', goal > 0 ? 'de las ventas entregadas' : 'escribe la meta de ventas'],
  ];

  return (
    <div>
      <PageHeader
        title="Gastos del mes"
        subtitle="Presupuesto contra real por categoría. El presupuesto administrativo dividido entre la meta de ventas da el porcentaje que usa el informe diario."
        right={<PeriodSelect<string> value={month} onChange={setMonth} options={months} />}
      />
      {!canEdit ? <Notice tone="info">Solo el dueño o un administrador puede cambiar estos valores.</Notice> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      {!data || !draft ? (
        !err ? <p style={{ color: ds.textSecondary, fontSize: 14 }}>Cargando…</p> : null
      ) : (
        <>
          <div style={{ ...card, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Meta de ventas del mes</div>
              <div style={{ fontSize: 12, color: ds.textMuted }}>Ventas entregadas que esperas lograr</div>
            </div>
            <input
              aria-label="Meta de ventas del mes"
              style={{ ...inputSt, width: 160, textAlign: 'right' }}
              inputMode="numeric"
              value={draft.goal}
              disabled={!canEdit || closed}
              onChange={(e) => setDraft({ ...draft, goal: e.target.value })}
            />
            <div style={{ flex: 1 }} />
            <Pill tone={closed ? 'good' : 'warn'}>{closed ? 'Mes cerrado' : 'Mes abierto'}</Pill>
            {canEdit ? (
              <button type="button" style={buttonSt(!closed)} disabled={busy} onClick={() => void setClosed(!closed)}>
                {closed ? 'Reabrir' : 'Cerrar mes'}
              </button>
            ) : null}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, marginBottom: 6 }}>
            {kpis.map(([t, v, d]) => (
              <div key={t} style={card}>
                <div style={{ fontSize: 12.5, color: ds.textMuted, fontWeight: 600 }}>{t}</div>
                <div style={{ fontSize: 21, fontWeight: 800 }}>{v}</div>
                <div style={{ fontSize: 12, color: ds.textMuted }}>{d}</div>
              </div>
            ))}
          </div>

          <SectionTitle>Gastos administrativos (antes del EBITDA)</SectionTitle>
          <p style={{ margin: '0 0 10px', fontSize: 13, color: ds.textSecondary }}>
            Escribe el presupuesto al empezar el mes y el valor real cuando lo pagues. Con el mes cerrado, el presupuesto queda bloqueado y el real se puede seguir corrigiendo.
          </p>
          {table('admin')}
          <Notice tone="info">
            {closed
              ? `Mes cerrado: el estado de resultado usa el total real (${fmt.money(admA)}). El presupuesto era ${fmt.money(admB)}; ${admA > admB ? 'se pasó' : 'quedó por debajo'} en ${fmt.money(Math.abs(admA - admB))}.`
              : goal > 0
                ? `El informe diario descontará ${rate.toFixed(1).replace('.', ',')} % de cada venta entregada (${fmt.money(admB)} ÷ ${fmt.money(goal)}). Al cerrar el mes se reemplaza por el real.`
                : 'Escribe la meta de ventas para calcular el porcentaje del informe diario.'}
          </Notice>

          <SectionTitle>Gastos financieros (debajo del EBITDA)</SectionTitle>
          <p style={{ margin: '0 0 10px', fontSize: 13, color: ds.textSecondary }}>Solo intereses y comisiones. El capital de un préstamo no es un gasto: no se escribe aquí.</p>
          {table('fin')}

          {canEdit ? (
            <div style={{ marginTop: 16, display: 'flex', gap: 10, alignItems: 'center' }}>
              <button type="button" style={buttonSt(true)} disabled={busy || !dirty || invalid} onClick={() => void save()}>
                {busy ? 'Guardando…' : 'Guardar cambios'}
              </button>
              {invalid ? <span style={{ fontSize: 13, color: ds.dangerText }}>Revisa los montos: deben ser números positivos.</span> : null}
              {dirty && !invalid ? <span style={{ fontSize: 13, color: ds.textMuted }}>Hay cambios sin guardar.</span> : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

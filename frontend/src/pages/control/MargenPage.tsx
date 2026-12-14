import { useState } from 'react';
import * as XLSX from 'xlsx';
import { contribution, periodMonths, type View } from '../../control/analisis';
import { target } from '../../control/avance';
import { Bar, Card, Page, Table } from '../../control/ui';
import { useAnalysis } from '../../control/useAnalysis';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import PeriodPicker from './PeriodPicker';

const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(1).replace('.', ',')} %`);

export default function MargenPage() {
  const fmt = useFmt();
  const [view, setView] = useState<View>('mensual');
  const [month, setMonth] = useState(currentMonth);
  const months = periodMonths(view, month);
  const { data, error } = useAnalysis(months);

  const rows = data
    ? [...data.real.products.entries()]
        .map(([name, p]) => {
          const c = data.costings.find((x) => x.product_name === name);
          const left = contribution(p);
          return { name, p, left, margin: p.ventas > 0 ? (left / p.ventas) * 100 : null, plan: c ? target(c).planPct : null };
        })
        .sort((a, b) => b.left - a.left)
    : [];
  const top = Math.max(1, ...rows.map((r) => Math.abs(r.left)));

  const download = () => {
    const out = rows.map((r) => ({
      Producto: r.name,
      Entregados: r.p.delivered,
      Devueltos: r.p.returned,
      Ventas: Math.round(r.p.ventas),
      Deja: Math.round(r.left),
      'Margen real %': r.margin === null ? '' : Number(r.margin.toFixed(1)),
      'Margen plan %': r.plan === null ? '' : Number(r.plan.toFixed(1)),
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out), 'Margen');
    XLSX.writeFile(wb, `margen-por-producto-${months[0]}_${months[months.length - 1]}.xlsx`);
  };

  return (
    <Page>
      <Bar
        right={
          <button type="button" style={buttonSt(true)} disabled={!rows.length} onClick={download}>
            Descargar Excel
          </button>
        }
      >
        <PeriodPicker view={view} month={month} onView={setView} onMonth={setMonth} />
      </Bar>

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {data?.warnings.map((w) => (
        <Notice key={w} tone="warn">
          {w}
        </Notice>
      ))}
      {!data && !error ? <p>Calculando…</p> : null}

      {data ? (
        <>
          {data.real.uncosted.orders ? (
            <Notice tone="warn">{`Entregados sin costeo que no aparecen aquí: ${data.real.uncosted.orders} (${data.real.uncosted.names.slice(0, 5).join(', ')}).`}</Notice>
          ) : null}
          {data.real.adsWithoutProduct > 0 ? (
            <Notice tone="warn">{`Publicidad sin producto: ${fmt.money(data.real.adsWithoutProduct)}. No está repartida en esta tabla; asígnala en «Campañas de Meta».`}</Notice>
          ) : null}

          <Card title="Margen de contribución con lo entregado en Dropi">
            <Table
              empty="Todavía no hay entregas ni devoluciones en este periodo."
              head={['Producto', 'Entregados', 'Devueltos', 'Ventas', 'Deja', 'Margen real', 'Margen plan']}
              rows={rows.map((r) => [
                r.name,
                fmt.n(r.p.delivered),
                fmt.n(r.p.returned),
                fmt.money(r.p.ventas),
                fmt.money(r.left),
                r.margin === null ? '—' : <Pill tone={r.margin < 0 ? 'bad' : r.plan !== null && r.margin < r.plan ? 'warn' : 'good'}>{pct(r.margin)}</Pill>,
                pct(r.plan),
              ])}
            />
          </Card>

          {rows.length ? (
            <Card title="De dónde salió la ganancia">
              <Table
                head={['Producto', 'Parte del margen de contribución']}
                rows={rows.map((r) => [
                  r.name,
                  <div style={{ minWidth: 240 }}>
                    <div
                      title={fmt.money(r.left)}
                      style={{ height: 12, borderRadius: 3, width: `${Math.max(1, (Math.abs(r.left) / top) * 100)}%`, background: r.left < 0 ? ds.dangerText : ds.brand }}
                    />
                  </div>,
                ])}
              />
            </Card>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

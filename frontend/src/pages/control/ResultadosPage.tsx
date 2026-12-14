import { useState } from 'react';
import * as XLSX from 'xlsx';
import { contribution, periodMonths, type Lines, type View } from '../../control/analisis';
import { Bar, Card, Page, Table } from '../../control/ui';
import { useAnalysis } from '../../control/useAnalysis';
import { buttonSt, useFmt } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';
import PeriodPicker from './PeriodPicker';

const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

type Row = { label: string; planned: number | null; real: number; cost?: boolean; strong?: boolean };

export default function ResultadosPage() {
  const fmt = useFmt();
  const [view, setView] = useState<View>('mensual');
  const [month, setMonth] = useState(currentMonth);
  const months = periodMonths(view, month);
  const { data, error } = useAnalysis(months);

  const rows: Row[] = (() => {
    if (!data) return [];
    const p = data.planned;
    const r = data.real.total;
    const line = (label: string, k: keyof Lines, cost = true): Row => ({ label, planned: p ? p[k] : null, real: r[k], cost });
    const planMargin = p ? contribution(p) : null;
    return [
      line('Ventas entregadas', 'ventas', false),
      line('− Reembolsos y garantías', 'reembolsos'),
      line('− Costo del producto (con todo)', 'producto'),
      line('− Fletes, incluidas devoluciones', 'fletes'),
      line('− Publicidad de Meta', 'publicidad'),
      line('− Comisiones de cobro', 'comisiones'),
      { label: 'Margen de contribución', planned: planMargin, real: contribution(r), strong: true },
      { label: '− Gastos fijos', planned: p ? data.fixedBudget : null, real: data.fixedReal, cost: true },
      { label: 'EBITDA de gestión', planned: planMargin === null ? null : planMargin - data.fixedBudget, real: contribution(r) - data.fixedReal, strong: true },
    ];
  })();

  const ebitda = rows[rows.length - 1];
  // La diferencia se lee como efecto en la ganancia: en un costo, gastar menos es positivo.
  const effect = (row: Row) => (row.planned === null ? null : row.cost ? row.planned - row.real : row.real - row.planned);
  const diff = (row: Row) => {
    const d = effect(row);
    if (d === null) return '—';
    const text = Math.abs(d) < 0.5 ? fmt.money(0) : `${d > 0 ? '+' : '−'}${fmt.money(Math.abs(d))}`;
    return <Pill tone={d >= -0.5 ? 'good' : 'bad'}>{text}</Pill>;
  };

  const download = () => {
    const out = rows.map((r) => ({
      Concepto: r.label,
      Planeado: r.planned === null ? '' : Math.round(r.planned),
      Real: Math.round(r.real),
      Diferencia: r.planned === null ? '' : Math.round(effect(r) as number),
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out), 'Resultados');
    XLSX.writeFile(wb, `estado-de-resultados-${months[0]}_${months[months.length - 1]}.xlsx`);
  };

  const open = months[months.length - 1] >= currentMonth() || (data?.real.onTheWay || 0) > 0;

  return (
    <Page>
      <Bar
        right={
          <button type="button" style={buttonSt(true)} disabled={!data} onClick={download}>
            Descargar Excel
          </button>
        }
      >
        <PeriodPicker view={view} month={month} onView={setView} onMonth={setMonth} />
        <Pill tone="info">Fuente: Dropi, entregados</Pill>
      </Bar>

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {data?.warnings.map((w) => (
        <Notice key={w} tone="warn">
          {w}
        </Notice>
      ))}
      {!data && !error ? <p>Calculando…</p> : null}

      {data && ebitda ? (
        <>
          {!data.connected ? <Notice tone="warn">Dropi no está conectado: sin entregados no hay resultado real.</Notice> : null}
          {data.real.uncosted.orders ? (
            <Notice tone="warn">{`Entregados sin costeo: ${data.real.uncosted.orders} (${fmt.money(data.real.uncosted.sales)}). No están en este estado: ${data.real.uncosted.names.slice(0, 5).join(', ')}.`}</Notice>
          ) : null}
          {data.plannedMonths < months.length ? (
            <Notice tone="info">
              {data.plannedMonths === 0
                ? 'No hay un plan aprobado para este periodo: apruébalo en «Meta y presupuesto» para comparar.'
                : `Solo ${data.plannedMonths} de ${months.length} meses tienen plan aprobado: la columna «Planeado» suma esos.`}
            </Notice>
          ) : null}

          <Grid>
            <Stat label="EBITDA planeado" value={ebitda.planned === null ? '—' : fmt.money(ebitda.planned)} />
            <Stat
              label="EBITDA real"
              value={fmt.money(ebitda.real)}
              tone={ebitda.real < 0 ? 'bad' : null}
              hint={data.real.total.ventas > 0 ? `${((ebitda.real / data.real.total.ventas) * 100).toFixed(1).replace('.', ',')} % de las ventas` : 'Sin ventas entregadas'}
            />
            <Stat label="Pedidos aún en camino" value={fmt.n(data.real.onTheWay)} hint={open ? 'Periodo sin cerrar' : 'Periodo cerrado'} />
          </Grid>

          <Card title="Planeado contra real">
            <Table
              head={['Concepto', 'Planeado', 'Real', 'Diferencia']}
              rows={rows.map((r) => {
                const cell = (text: string) => (r.strong ? <strong>{text}</strong> : text);
                return [cell(r.label), cell(r.planned === null ? '—' : fmt.money(r.planned)), cell(fmt.money(r.real)), diff(r)];
              })}
            />
          </Card>
          <p style={{ fontSize: 12, margin: 0 }}>
            EBITDA de gestión: no es el estado financiero oficial. No incluye intereses, impuesto de renta, depreciaciones ni amortizaciones. Los reembolsos se
            estiman con el porcentaje de cada costeo.
            {data.monthsUsingBudget ? ` Meses sin gasto real escrito, donde se usa el presupuesto: ${data.monthsUsingBudget}.` : ''}
          </p>
        </>
      ) : null}
    </Page>
  );
}

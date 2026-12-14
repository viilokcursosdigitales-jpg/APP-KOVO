import { findCosting, totals, type ActiveCosting } from '../../control/avance';
import { costing, sumGroup } from '../../control/costeo';
import { Card, Table } from '../../control/ui';
import { useActuals } from '../../control/useActuals';
import { useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { dateKey, today } from '../../utils/dateRange';

/** Lo costeado (versión vigente) contra lo que va del mes. */
export default function RealCard({ saved }: { saved: ActiveCosting }) {
  const fmt = useFmt();
  const now = today();
  const from = dateKey(new Date(now.getFullYear(), now.getMonth(), 1));
  const to = dateKey(now);
  const { data, error } = useActuals(from, to);
  const title = `Costeado contra real · del 1 al ${now.getDate()} de ${now.toLocaleDateString('es-CO', { month: 'long' })}`;

  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Card title={title}>Calculando…</Card>;

  const real = findCosting(saved.product_name, data.costings);
  const sold = data.sold.filter((s) => s.product === saved.product_name);
  const ads = data.spend.filter((s) => s.product === saved.product_name).reduce((s, x) => s + x.spend, 0);
  if (!sold.length || !real) {
    return (
      <Card title={title}>
        <p style={{ margin: 0, fontSize: 13 }}>Este mes todavía no hay pedidos despachados de este producto.</p>
      </Card>
    );
  }

  const planned = costing(saved.price, saved.lines, saved.rates);
  const t = totals(sold, ads);
  const units = sold.reduce((s, x) => s + x.units, 0);
  const price = sold.reduce((s, x) => s + x.total, 0) / units;
  // higherIsBetter: en precio y en lo que queda, más es mejor; en costos, menos.
  const row = (label: string, a: number, b: number, higherIsBetter: boolean) => {
    const diff = b - a;
    const good = higherIsBetter ? diff >= -0.5 : diff <= 0.5;
    const text = Math.abs(diff) < 0.5 ? fmt.money(0) : `${diff > 0 ? '+' : '−'}${fmt.money(Math.abs(diff))}`;
    return [label, fmt.money(a), fmt.money(b), <Pill tone={good ? 'good' : 'bad'}>{text}</Pill>];
  };

  return (
    <Card title={title}>
      <Table
        head={['Concepto', 'Costeado', 'Real', 'Diferencia']}
        rows={[
          row('Precio promedio', saved.price, price, true),
          row('Costo del producto', planned.costoProducto, sumGroup(real.lines, 'producto'), false),
          row('Publicidad por pedido', planned.ant.publicidad, ads / t.orders, false),
          row('Te queda por pedido', planned.promedio, t.margen / t.orders, true),
        ]}
      />
      <p style={{ fontSize: 12, margin: '10px 0 0' }}>{`${fmt.n(t.orders)} pedidos despachados en Shopify y POSCake. Las devoluciones son estimadas.`}</p>
    </Card>
  );
}

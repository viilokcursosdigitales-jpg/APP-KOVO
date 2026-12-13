import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { DateRangePicker } from '../../components/DateRangePicker';
import { loadShopifyOrders, loadStoreOrders } from '../../control/api';
import {
  duplicates,
  fromDropi,
  fromPancake,
  fromShopify,
  matchDropi,
  sumTotal,
  type OrderRow,
  type Source,
} from '../../control/pedidos';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page, Table, Tabs } from '../../control/ui';
import { buttonSt, useFmt } from '../../fisico/format';
import { dropiStatusTone } from '../../control/status';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';
import { presetValue, type DateRangeValue } from '../../utils/dateRange';

const NAMES: Record<Source, string> = { shopify: 'Shopify', poscake: 'POSCake', dropi: 'Dropi' };
const PAGE_SIZE = 200;

type Data = {
  /** Rango al que pertenecen los datos; si no coincide con el elegido, se está cargando. */
  key: string;
  shopify: OrderRow[];
  poscake: OrderRow[];
  dropi: OrderRow[];
  connected: Record<Source, boolean>;
  errors: string[];
};

const stamp = (s: string) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : '—');
const payLabel = (r: OrderRow) => (r.payment === 'ant' ? 'Anticipado' : r.payment === 'cod' ? 'Contra entrega' : 'Sin dato');

export default function BasePedidosPage() {
  const fmt = useFmt();
  const [range, setRange] = useState<DateRangeValue>(() => presetValue('Hoy'));
  const [tab, setTab] = useState<Source>('shopify');
  const [product, setProduct] = useState('');
  const [loaded, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState<{ key: string; text: string } | null>(null);
  const rangeKey = `${range.from}_${range.to}`;
  const data = loaded?.key === rangeKey ? loaded : null;
  const err = failed?.key === rangeKey ? failed.text : '';

  useEffect(() => {
    let cancelled = false;
    const key = `${range.from}_${range.to}`;
    // Si una fuente falla, las demás se muestran igual.
    Promise.allSettled([loadShopifyOrders(range.from, range.to), loadStoreOrders(range.from, range.to)]).then(([s, o]) => {
      if (cancelled) return;
      const errors: string[] = [];
      if (s.status === 'rejected') errors.push((s.reason as Error).message);
      if (o.status === 'rejected') errors.push((o.reason as Error).message);
      if (errors.length === 2) return setFailed({ key, text: errors.join(' · ') });
      const shop = s.status === 'fulfilled' ? s.value : { connected: false, orders: [] };
      const other = o.status === 'fulfilled' ? o.value : null;
      setData({
        key,
        shopify: shop.orders.map(fromShopify),
        poscake: (other?.poscake.orders || []).map(fromPancake),
        dropi: (other?.dropi.orders || []).map(fromDropi),
        connected: { shopify: shop.connected, poscake: Boolean(other?.poscake.connected), dropi: Boolean(other?.dropi.connected) },
        errors,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [range.from, range.to]);

  const view = useMemo(() => {
    if (!data) return null;
    const has = (r: OrderRow) => !product || r.products === product;
    const shopify = data.shopify.filter(has);
    const poscake = data.poscake.filter(has);
    const match = matchDropi([...data.poscake, ...data.shopify], data.dropi);
    const origin = new Map<string, Source>();
    for (const [key, env] of match) origin.set(env.id, key.startsWith('shopify:') ? 'shopify' : 'poscake');
    // La consulta trae envíos hasta 7 días después para poder cruzar; la pestaña muestra solo los del rango.
    const dropi = data.dropi.filter((r) => has(r) && r.created.slice(0, 10) <= range.to);
    const dup = duplicates(shopify, poscake);
    const products = [...new Set([...data.shopify, ...data.poscake, ...data.dropi].map((r) => r.products).filter(Boolean))].sort();
    return { shopify, poscake, dropi, match, origin, dup, products };
  }, [data, product, range.to]);

  const rows = view ? view[tab] : [];
  const dropiStatus = (r: OrderRow) => {
    const env = view?.match.get(`${r.source}:${r.id}`);
    return env ? env.status : 'Sin cruzar';
  };

  const download = () => {
    const out = rows.map((r) => ({
      Fecha: r.created.replace('T', ' '),
      Pedido: r.id,
      Origen: tab === 'dropi' ? NAMES[view?.origin.get(r.id) || 'dropi'] : NAMES[r.source],
      Producto: r.products,
      Pago: payLabel(r),
      Valor: r.total,
      Estado: r.status,
      'Estado en Dropi': tab === 'dropi' ? r.status : dropiStatus(r),
      Guía: tab === 'dropi' ? r.tracking : view?.match.get(`${r.source}:${r.id}`)?.tracking || r.tracking,
      Transportadora: tab === 'dropi' ? r.carrier : view?.match.get(`${r.source}:${r.id}`)?.carrier || '',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out), NAMES[tab]);
    XLSX.writeFile(wb, `pedidos-${tab}-${range.from}_${range.to}.xlsx`);
  };

  const count = (test: (s: string) => boolean) => (view ? view.dropi.filter((r) => test(dropiStatusTone(r.status))).length : 0);
  const unique = view ? [...view.shopify, ...view.poscake.filter((r) => !view.dup.includes(r))] : [];
  const sent = view ? unique.filter((r) => view.match.has(`${r.source}:${r.id}`)).length : 0;

  return (
    <Page>
      <Bar
        right={
          <button type="button" style={buttonSt(true)} disabled={!rows.length} onClick={download}>
            Descargar Excel
          </button>
        }
      >
        <DateRangePicker value={range} onChange={setRange} align="left" />
        <select style={{ ...smallInput, maxWidth: 300 }} value={product} onChange={(e) => setProduct(e.target.value)} aria-label="Producto">
          <option value="">Producto: todos</option>
          {view?.products.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </Bar>

      {err ? <Notice tone="bad">{err}</Notice> : null}
      {data?.errors.map((e) => (
        <Notice key={e} tone="warn">
          {e}
        </Notice>
      ))}
      {!data && !err ? <p>Cargando pedidos…</p> : null}

      {view ? (
        <>
          <Grid>
            <Stat
              label="Total de pedidos"
              value={fmt.n(unique.length)}
              hint={`${fmt.money(sumTotal(unique))}${view.dup.length ? ` · ${view.dup.length} repetidos en POSCake no se suman` : ''}`}
            />
            <Stat label="Shopify" value={fmt.n(view.shopify.length)} hint={data?.connected.shopify ? fmt.money(sumTotal(view.shopify)) : 'Sin conectar'} />
            <Stat label="POSCake" value={fmt.n(view.poscake.length)} hint={data?.connected.poscake ? fmt.money(sumTotal(view.poscake)) : 'Sin conectar'} />
            <Stat label="Cruzados con Dropi" value={fmt.n(sent)} hint={data?.connected.dropi ? `de ${fmt.n(unique.length)} pedidos` : 'Sin conectar'} />
          </Grid>

          <Tabs<Source>
            items={[
              ['shopify', 'Shopify'],
              ['poscake', 'POSCake'],
              ['dropi', 'Dropi'],
            ]}
            value={tab}
            onChange={setTab}
          />

          {tab === 'dropi' ? (
            <>
              <Grid min={150}>
                <Stat label="Envíos en Dropi" value={fmt.n(view.dropi.length)} />
                <Stat label="En camino" value={fmt.n(count((t) => t === 'camino'))} />
                <Stat label="Entregados" value={fmt.n(count((t) => t === 'entregado'))} />
                <Stat label="Devueltos" value={fmt.n(count((t) => t === 'devuelto'))} />
                <Stat label="Cancelados o sin enviar" value={fmt.n(count((t) => t === 'cancelado' || t === 'pendiente'))} />
              </Grid>
              <Card title="Envíos en Dropi">
                <Table
                  empty={data?.connected.dropi ? 'No hay envíos en este rango.' : 'Dropi no está conectado.'}
                  head={['Fecha', 'Pedido', 'Origen', 'Guía', 'Transportadora', 'Producto', 'Pago', 'Valor', 'Estado']}
                  rows={rows.slice(0, PAGE_SIZE).map((r) => [
                    stamp(r.created),
                    r.id,
                    view.origin.has(r.id) ? NAMES[view.origin.get(r.id) as Source] : 'Sin cruzar',
                    r.tracking || '—',
                    r.carrier || '—',
                    r.products || '—',
                    payLabel(r),
                    fmt.money(r.total),
                    <Pill tone={toneOf(r.status)}>{r.status || '—'}</Pill>,
                  ])}
                />
              </Card>
            </>
          ) : (
            <Card title={`Pedidos de ${NAMES[tab]}`}>
              <Table
                empty={data?.connected[tab] ? 'No hay pedidos en este rango.' : `${NAMES[tab]} no está conectado.`}
                head={['Fecha', 'Pedido', 'Producto', 'Pago', 'Valor', `Estado en ${NAMES[tab]}`, 'Estado en Dropi']}
                rows={rows.slice(0, PAGE_SIZE).map((r) => [
                  stamp(r.created),
                  r.id,
                  r.products || <Pill tone="bad">Sin producto</Pill>,
                  payLabel(r),
                  fmt.money(r.total),
                  r.status || '—',
                  view.match.has(`${r.source}:${r.id}`) ? <Pill tone={toneOf(dropiStatus(r))}>{dropiStatus(r)}</Pill> : <Pill>Sin cruzar</Pill>,
                ])}
              />
            </Card>
          )}
          {rows.length > PAGE_SIZE ? <Notice tone="info">{`Se muestran los ${PAGE_SIZE} más recientes. El Excel los trae todos (${rows.length}).`}</Notice> : null}
        </>
      ) : null}
    </Page>
  );
}

function toneOf(status: string): 'good' | 'bad' | 'warn' | 'info' | 'neutral' {
  const t = dropiStatusTone(status);
  return t === 'entregado' ? 'good' : t === 'devuelto' ? 'bad' : t === 'camino' ? 'info' : t === 'cancelado' ? 'neutral' : 'warn';
}

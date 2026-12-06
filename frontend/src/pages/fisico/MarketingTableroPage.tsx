import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { loadEmbudos, type EmbudosData, type Funnel } from '../../fisico/data';
import { card, useFmt, type Fmt } from '../../fisico/format';
import { LinkButton, Notice, PeriodSelect, Pill, SectionTitle } from '../../fisico/ui';

type Days = '7' | '30' | '90';

type Totals = { leads: number; pedidos: number; entregados: number; spend: number; revenue: number; spendPrev: number; revenuePrev: number; pedidosPrev: number };

function funnelTotals(f: Funnel) {
  const last = f.stages.length - 1;
  const at = (i: number | null, w: 'value' | 'prev') => (i != null && f.stages[i] ? f.stages[i][w] || 0 : 0);
  return {
    leads: f.leadIndex != null ? at(f.leadIndex, 'value') : 0,
    pedidos: at(f.orderIndex, 'value'),
    pedidosPrev: at(f.orderIndex, 'prev'),
    entregados: at(last, 'value'),
  };
}

function sum(list: Funnel[]): Totals {
  const t: Totals = { leads: 0, pedidos: 0, entregados: 0, spend: 0, revenue: 0, spendPrev: 0, revenuePrev: 0, pedidosPrev: 0 };
  for (const f of list) {
    const x = funnelTotals(f);
    t.leads += x.leads;
    t.pedidos += x.pedidos;
    t.pedidosPrev += x.pedidosPrev;
    t.entregados += x.entregados;
    t.spend += f.spend.cur || 0;
    t.spendPrev += f.spend.prev || 0;
    t.revenue += f.revenue.cur || 0;
    t.revenuePrev += f.revenue.prev || 0;
  }
  return t;
}

function Delta({ cur, prev, inverse }: { cur: number; prev: number; inverse?: boolean }) {
  if (!prev) return null;
  const x = ((cur - prev) / Math.abs(prev)) * 100;
  if (!Number.isFinite(x) || Math.abs(x) < 0.5) return null;
  const good = inverse ? x < 0 : x > 0;
  return (
    <span style={{ fontSize: 11, color: good ? ds.successText : ds.dangerText, marginLeft: 6 }}>
      {x > 0 ? '▲' : '▼'} {Math.abs(x).toFixed(0)} %
    </span>
  );
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: ds.textSecondary, marginBottom: 3 }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary }}>{children}</div>
    </div>
  );
}

function ChannelCard({ title, icon, funnels, fmt, days, emptyText }: { title: string; icon: string; funnels: Funnel[]; fmt: Fmt; days: Days; emptyText: string }) {
  const t = sum(funnels);
  const roas = t.spend > 0 ? t.revenue / t.spend : null;
  const cpp = t.spend > 0 && t.pedidos > 0 ? t.spend / t.pedidos : null;
  const deliveryRate = t.pedidos > 0 ? (t.entregados / t.pedidos) * 100 : null;
  const hasLeads = funnels.some((f) => f.leadIndex != null && f.leadIndex !== f.orderIndex);
  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span aria-hidden style={{ fontSize: 22 }}>
          {icon}
        </span>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: ds.textPrimary, flex: 1 }}>{title}</h2>
        {funnels.length ? <Pill tone="good">Con datos</Pill> : <Pill>Sin datos</Pill>}
      </div>

      {funnels.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>{emptyText}</p>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 14 }}>
            <Metric label="Inversión">
              {fmt.money(t.spend)}
              <Delta cur={t.spend} prev={t.spendPrev} inverse />
            </Metric>
            <Metric label="Ventas">
              {fmt.money(t.revenue)}
              <Delta cur={t.revenue} prev={t.revenuePrev} />
            </Metric>
            <Metric label="ROAS">{fmt.ratio(roas)}</Metric>
            {hasLeads ? <Metric label="Conversaciones">{fmt.n(t.leads)}</Metric> : null}
            <Metric label="Pedidos">
              {fmt.n(t.pedidos)}
              <Delta cur={t.pedidos} prev={t.pedidosPrev} />
            </Metric>
            <Metric label="Costo por pedido">{fmt.money(cpp)}</Metric>
            <Metric label="Entregados">
              {fmt.n(t.entregados)}
              {deliveryRate != null ? <span style={{ fontSize: 11, color: ds.textMuted, marginLeft: 6 }}>{fmt.pct(deliveryRate, 0)}</span> : null}
            </Metric>
          </div>

          <div style={{ borderTop: `1px solid ${ds.borderRow}`, paddingTop: 10 }}>
            {funnels.map((f) => {
              const x = funnelTotals(f);
              return (
                <Link
                  key={f.id}
                  to={`/embudos?embudo=${encodeURIComponent(f.id)}&dias=${days}`}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', textDecoration: 'none', color: ds.textPrimary, fontSize: 13 }}
                >
                  <Pill tone={f.kind === 'ads' ? 'info' : 'neutral'}>{f.kind === 'ads' ? 'Anuncios' : 'Orgánico'}</Pill>
                  <span style={{ flex: 1 }}>{f.title}</span>
                  <span style={{ color: ds.textSecondary }}>
                    {fmt.n(x.pedidos)} pedidos{f.spend.cur ? ` · ${fmt.money(f.spend.cur)}` : ''}
                  </span>
                  <span style={{ color: ds.brand }}>→</span>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

/** Marketing por canal de venta: Sitio web y WhatsApp. */
export default function MarketingTableroPage() {
  const [days, setDays] = useState<Days>('30');
  const [data, setData] = useState<EmbudosData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    loadEmbudos(Number(days))
      .then((d) => !cancelled && setData(d))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [days]);

  const fmt = useFmt(data?.currency);
  const web = data ? data.funnels.filter((f) => f.channel === 'web') : [];
  const wa = data ? data.funnels.filter((f) => f.channel === 'whatsapp') : [];
  const src = data?.sources;

  return (
    <div>
      <PageHeader
        title="Tablero de marketing"
        subtitle="Cuánto inviertes y cuánto vende cada canal de venta."
        right={
          <PeriodSelect<Days>
            value={days}
            onChange={(d) => {
              setDays(d);
              setData(null);
              setError('');
            }}
            options={[
              { value: '7', label: 'Últimos 7 días' },
              { value: '30', label: 'Últimos 30 días' },
              { value: '90', label: 'Últimos 90 días' },
            ]}
          />
        }
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!data && !error ? <p style={{ color: ds.textSecondary, fontSize: 14 }}>Cargando canales…</p> : null}
      {src && (!src.meta.connected || !src.shopify.connected) ? (
        <Notice tone="warn">
          {!src.meta.connected && !src.shopify.connected
            ? 'Conecta Meta Ads y Shopify para ver la inversión y las ventas de cada canal.'
            : !src.meta.connected
              ? 'Conecta Meta Ads para ver la inversión y el ROAS de cada canal.'
              : 'Conecta Shopify para ver las ventas del sitio web.'}{' '}
          <Link to="/integraciones">Ir a Integraciones</Link>
        </Notice>
      ) : null}

      {data ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
          <ChannelCard
            title="Sitio web"
            icon="🛒"
            funnels={web}
            fmt={fmt}
            days={days}
            emptyText="No hay ventas del sitio web en este periodo. Conecta Shopify y Meta Ads para ver anuncios y compras de tu tienda."
          />
          <ChannelCard
            title="WhatsApp"
            icon="💬"
            funnels={wa}
            fmt={fmt}
            days={days}
            emptyText="No hay conversaciones de WhatsApp en este periodo. Conecta Meta Ads (anuncios a WhatsApp) y Pancake para medir mensajes y pedidos."
          />
        </div>
      ) : null}

      <SectionTitle>Más análisis</SectionTitle>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <LinkButton to="/embudos">Embudos de venta</LinkButton>
        <LinkButton to="/meta-ads">Campañas Meta</LinkButton>
        <LinkButton to="/analisis-producto">Análisis de productos</LinkButton>
        <LinkButton to="/gasto-publicitario">Gasto publicitario</LinkButton>
      </div>
    </div>
  );
}

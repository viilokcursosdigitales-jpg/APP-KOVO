import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../auth/api';
import { DateRangePicker } from '../components/DateRangePicker';
import { presetValue, type DateRangeValue } from '../utils/dateRange';
import { ds } from '../design-system/ds';
import { DataTable, Td, Th, tableBase } from '../design-system/DataTable';
import { PageHeader } from '../design-system/PageHeader';
import { getOrgCurrency, getOrgLocale } from '../utils/orgCurrency';

type Stage = { key: string; label: string; value: number | null };
type Leak = { fromLabel: string; toLabel: string; lostRate: number } | null;
type StageCounts = {
  pedidos: number;
  confirmados: number;
  despachados: number;
  entregados: number;
  devueltos: number;
  cancelados: number;
  valorPedidos: number;
  valorEntregado: number;
};
type AdRow = {
  ad_id: string;
  name: string | null;
  status: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number | null;
  conversations: number;
  pedidos: number;
  confirmados: number;
  entregados: number;
  devueltos: number;
  valorEntregado: number;
  costoPorConversacion: number | null;
  costoPorEntregado: number | null;
};
type FunnelResponse = {
  connected: boolean;
  currency: string | null;
  lastSyncAt: string | null;
  adsStatsOk: boolean;
  adsStatsError: string | null;
  kpis: Record<string, number | null>;
  funnel: { stages: Stage[]; leak: Leak };
  whatsappFunnel: { stages: Stage[]; leak: Leak };
  byAd: AdRow[];
  byCampaign: ({ campaign: string } & StageCounts)[];
  bySource: ({ source: string } & StageCounts)[];
  byChannel?: {
    platform: string;
    label: string;
    conversations: number;
    fromAds: number;
    pedidos: number;
    confirmados: number;
    entregados: number;
    valorEntregado: number;
    tasaPedido: number | null;
  }[];
  attributionDays: number;
};

const card: React.CSSProperties = {
  background: ds.bgCard,
  border: `1px solid ${ds.borderCard}`,
  borderRadius: 14,
  padding: 20,
};

const fmtNum = (n: number | null | undefined) =>
  n == null ? '—' : new Intl.NumberFormat('es-ES').format(Math.round(n));

function useMoney(currency: string | null) {
  return (n: number | null | undefined) => {
    if (n == null) return '—';
    try {
      return new Intl.NumberFormat(getOrgLocale(), {
        style: 'currency',
        currency: currency || getOrgCurrency(),
        maximumFractionDigits: 0,
      }).format(n);
    } catch {
      return fmtNum(n);
    }
  };
}

const fmtPct = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(1)}%`);

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div style={{ ...card, padding: '16px 18px' }}>
      <div style={{ fontSize: 11, color: ds.textMuted, marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: ds.textPrimary }}>{value}</div>
      {hint ? <div style={{ fontSize: 11, color: ds.textHint, marginTop: 4 }}>{hint}</div> : null}
    </div>
  );
}

function FunnelBars({ title, subtitle, stages, leak }: { title: string; subtitle: string; stages: Stage[]; leak: Leak }) {
  const visible = stages.filter((s) => s.value != null);
  const max = Math.max(1, ...visible.map((s) => s.value || 0));
  return (
    <div style={card}>
      <div style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary }}>{title}</div>
      <div style={{ fontSize: 11, color: ds.textMuted, marginTop: 4, marginBottom: 16 }}>{subtitle}</div>
      {visible.map((s, i) => {
        const prev = i > 0 ? visible[i - 1] : null;
        const conv = prev && prev.value ? ((s.value || 0) / prev.value) * 100 : null;
        const isLeak = leak && prev && leak.fromLabel === prev.label && leak.toLabel === s.label;
        const width = Math.max(2, ((s.value || 0) / max) * 100);
        return (
          <div key={s.key} style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
              <span style={{ color: ds.textSecondary, fontWeight: 500 }}>{s.label}</span>
              <span style={{ color: ds.textPrimary, fontWeight: 600 }}>
                {fmtNum(s.value)}
                {conv != null ? (
                  <span style={{ marginLeft: 8, fontWeight: 500, color: isLeak ? ds.dangerText : ds.textMuted }}>
                    {conv.toFixed(1)}% del paso anterior
                  </span>
                ) : null}
              </span>
            </div>
            <div style={{ background: ds.bgSubtle, borderRadius: 6, height: 14, overflow: 'hidden' }}>
              <div
                style={{
                  width: `${width}%`,
                  height: '100%',
                  borderRadius: 6,
                  background: isLeak ? ds.dangerText : ds.brand,
                  opacity: isLeak ? 0.85 : 1,
                }}
              />
            </div>
          </div>
        );
      })}
      {leak ? (
        <div
          style={{
            marginTop: 14,
            padding: '10px 12px',
            borderRadius: 8,
            background: ds.dangerBg,
            color: ds.dangerText,
            fontSize: 12,
          }}
        >
          <b>Mayor fuga:</b> de «{leak.fromLabel}» a «{leak.toLabel}» se pierde el {leak.lostRate.toFixed(1)}%.
        </div>
      ) : null}
    </div>
  );
}

export default function EmbudoWhatsappPage() {
  const [range, setRange] = useState<DateRangeValue>(() => presetValue('Últimos 30 días'));
  const [data, setData] = useState<FunnelResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({
      since: range.from,
      until: range.to,
      tz: String(new Date().getTimezoneOffset()),
    });
    apiFetch(`/api/pancake/funnel?${qs.toString()}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Error');
        if (alive) setData(j);
      })
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [range.from, range.to]);

  const money = useMoney(data?.currency ?? null);
  const k = data?.kpis || {};

  const periodSelect = (
    <DateRangePicker
      value={range}
      onChange={(v) => {
        if (v.from !== range.from || v.to !== range.to) {
          setLoading(true);
          setError(null);
        }
        setRange(v);
      }}
    />
  );

  return (
    <>
      <PageHeader
        title="Ciclo de venta WhatsApp"
        subtitle="De cada anuncio a la entrega: dónde se pierden los clientes (datos de Pancake)."
        right={periodSelect}
      />

      {loading ? <div style={{ ...card, fontSize: 13, color: ds.textMuted }}>Cargando ciclo…</div> : null}
      {error ? <div style={{ ...card, color: ds.dangerText, fontSize: 13 }}>{error}</div> : null}

      {!loading && data && !data.connected ? (
        <div style={{ ...card, fontSize: 13 }}>
          Aún no has conectado Pancake. <Link to="/conexion-pancake">Conectar ahora</Link>.
        </div>
      ) : null}

      {!loading && data && data.connected ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {!data.adsStatsOk ? (
            <div style={{ ...card, background: ds.warningBg, color: ds.warningText, fontSize: 12 }}>
              No se pudieron leer las estadísticas de anuncios de Pancake ({data.adsStatsError}). El resto del ciclo sí está actualizado.
            </div>
          ) : null}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
            <Kpi label="Gasto en anuncios" value={money(k.gasto)} />
            <Kpi label="Conversaciones nuevas" value={fmtNum(k.conversaciones)} hint={`${fmtNum(k.conversacionesAnuncio)} desde anuncio`} />
            <Kpi label="Pedidos" value={fmtNum(k.pedidos)} hint={`Confirmación ${fmtPct(k.tasaConfirmacion)}`} />
            <Kpi label="Entregados" value={fmtNum(k.entregados)} hint={`Entrega ${fmtPct(k.tasaEntrega)} de despachados`} />
            <Kpi label="Costo por conversación" value={money(k.costoPorConversacion)} />
            <Kpi label="Costo por pedido entregado" value={money(k.costoPorEntregado)} />
            <Kpi label="Valor entregado" value={money(k.valorEntregado)} hint={k.roasEntregado != null ? `ROAS real ${k.roasEntregado}` : undefined} />
            <Kpi label="Devueltos / cancelados" value={`${fmtNum(k.devueltos)} / ${fmtNum(k.cancelados)}`} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
            <FunnelBars
              title="Ciclo completo"
              subtitle="Todos los canales: anuncios → chats → pedidos (web y WhatsApp) → entrega."
              stages={data.funnel.stages}
              leak={data.funnel.leak}
            />
            <FunnelBars
              title="Ciclo de venta WhatsApp desde anuncios"
              subtitle={`Conversaciones que llegaron de un anuncio y los pedidos ligados a ellas (por teléfono, ventana ${data.attributionDays} días).`}
              stages={data.whatsappFunnel.stages}
              leak={data.whatsappFunnel.leak}
            />
          </div>

          {k.pedidosConUtmPct != null && k.pedidosConUtmPct < 50 ? (
            <div style={{ ...card, background: ds.infoBg, color: ds.infoText, fontSize: 12 }}>
              Solo el {fmtPct(k.pedidosConUtmPct)} de los pedidos dice de qué campaña viene. Añade parámetros UTM a tus anuncios de Meta
              (utm_source=facebook&amp;utm_campaign={'{{campaign.name}}'}&amp;utm_content={'{{ad.name}}'}) para medir cada campaña.
            </div>
          ) : null}

          <DataTable title="Por anuncio" subtitle="Gasto y clics de Pancake; conversaciones y pedidos ligados por teléfono.">
            <table style={tableBase}>
              <thead>
                <tr>
                  <Th>Anuncio</Th>
                  <Th>Gasto</Th>
                  <Th>Clics</Th>
                  <Th>CTR</Th>
                  <Th>Conversaciones</Th>
                  <Th>Costo/conv.</Th>
                  <Th>Pedidos</Th>
                  <Th>Entregados</Th>
                  <Th>Devueltos</Th>
                  <Th>Costo/entregado</Th>
                </tr>
              </thead>
              <tbody>
                {data.byAd.length === 0 ? (
                  <tr>
                    <Td isLast>Sin datos de anuncios en este periodo.</Td>
                  </tr>
                ) : (
                  data.byAd.map((a, i) => {
                    const last = i === data.byAd.length - 1;
                    return (
                      <tr key={a.ad_id}>
                        <Td isLast={last}>
                          <div style={{ fontWeight: 600, color: ds.textPrimary }}>{a.name || `Anuncio ${a.ad_id}`}</div>
                          <div style={{ fontSize: 10.5, color: ds.textHint }}>
                            {a.ad_id}
                            {a.status ? ` · ${a.status}` : ''}
                          </div>
                        </Td>
                        <Td isLast={last}>{money(a.spend)}</Td>
                        <Td isLast={last}>{fmtNum(a.clicks)}</Td>
                        <Td isLast={last}>{a.ctr != null ? `${a.ctr}%` : '—'}</Td>
                        <Td isLast={last}>{fmtNum(a.conversations)}</Td>
                        <Td isLast={last}>{money(a.costoPorConversacion)}</Td>
                        <Td isLast={last}>{fmtNum(a.pedidos)}</Td>
                        <Td isLast={last}>{fmtNum(a.entregados)}</Td>
                        <Td isLast={last}>{fmtNum(a.devueltos)}</Td>
                        <Td isLast={last}>{money(a.costoPorEntregado)}</Td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </DataTable>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
            <DataTable title="Por campaña (UTM)" subtitle="Pedidos de la tienda web según su campaña.">
              <table style={tableBase}>
                <thead>
                  <tr>
                    <Th>Campaña</Th>
                    <Th>Pedidos</Th>
                    <Th>Confirmados</Th>
                    <Th>Entregados</Th>
                    <Th>Devueltos</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.byCampaign.map((c, i) => {
                    const last = i === data.byCampaign.length - 1;
                    return (
                      <tr key={c.campaign}>
                        <Td isLast={last}>{c.campaign}</Td>
                        <Td isLast={last}>{fmtNum(c.pedidos)}</Td>
                        <Td isLast={last}>{fmtNum(c.confirmados)}</Td>
                        <Td isLast={last}>{fmtNum(c.entregados)}</Td>
                        <Td isLast={last}>{fmtNum(c.devueltos)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DataTable>

            <DataTable title="Por canal" subtitle="De dónde entran los pedidos.">
              <table style={tableBase}>
                <thead>
                  <tr>
                    <Th>Canal</Th>
                    <Th>Pedidos</Th>
                    <Th>Entregados</Th>
                    <Th>Valor entregado</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.bySource.map((s, i) => {
                    const last = i === data.bySource.length - 1;
                    return (
                      <tr key={s.source}>
                        <Td isLast={last}>{s.source}</Td>
                        <Td isLast={last}>{fmtNum(s.pedidos)}</Td>
                        <Td isLast={last}>{fmtNum(s.entregados)}</Td>
                        <Td isLast={last}>{money(s.valorEntregado)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DataTable>
          </div>

          {data.byChannel && data.byChannel.length ? (
            <DataTable
              title="Por red social"
              subtitle="Conversaciones nuevas de cada red y los pedidos que salieron de ellas."
            >
              <table style={tableBase}>
                <thead>
                  <tr>
                    <Th>Red social</Th>
                    <Th>Conversaciones</Th>
                    <Th>Desde anuncio</Th>
                    <Th>Pedidos</Th>
                    <Th>% a pedido</Th>
                    <Th>Entregados</Th>
                    <Th>Valor entregado</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.byChannel.map((c, i) => {
                    const last = i === data.byChannel!.length - 1;
                    return (
                      <tr key={c.platform}>
                        <Td isLast={last}>{c.label}</Td>
                        <Td isLast={last}>{fmtNum(c.conversations)}</Td>
                        <Td isLast={last}>{fmtNum(c.fromAds)}</Td>
                        <Td isLast={last}>{fmtNum(c.pedidos)}</Td>
                        <Td isLast={last}>{c.tasaPedido == null ? '—' : `${c.tasaPedido} %`}</Td>
                        <Td isLast={last}>{fmtNum(c.entregados)}</Td>
                        <Td isLast={last}>{money(c.valorEntregado)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DataTable>
          ) : null}

          <div style={{ fontSize: 11, color: ds.textHint }}>
            Pedidos y entregas se cuentan por fecha de creación del pedido. Última sincronización:{' '}
            {data.lastSyncAt ? new Date(data.lastSyncAt).toLocaleString('es-ES') : '—'}.{' '}
            <Link to="/conexion-pancake">Gestionar conexión</Link>
          </div>
        </div>
      ) : null}
    </>
  );
}

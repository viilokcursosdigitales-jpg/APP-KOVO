import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { addDays, previousPeriod, quickPeriods, ymd, type Period } from '../../fisico/data';
import { buttonSt, card, inputSt, td, th } from '../../fisico/format';
import { Grid, LinkButton, Notice, PeriodSelect, Pill, SectionTitle, Stat } from '../../fisico/ui';
import { getOrgLocale } from '../../utils/orgCurrency';

type Connection = { connected: boolean; status?: string; account_title?: string | null; last_error?: string | null };

type Membership = {
  id: string;
  status: string;
  product: string | null;
  plan_id: string | null;
  price: number | null;
  currency: string;
  period_days: number | null;
  created_at: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
  cancel_at_period_end: boolean;
  cancellation_reason: string | null;
  customer_name: string | null;
  customer_email: string | null;
};

type Payment = {
  id: string;
  membership_id: string | null;
  status: string;
  amount: number | null;
  currency: string;
  created_at: string | null;
  failure_message: string | null;
};

type Payload = { memberships: Membership[]; payments: Payment[]; summary: { currency: string }; synced_at: string };

/** Estados de Whop en español, con su color. */
const STATUS: Record<string, { label: string; tone: 'good' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
  active: { label: 'Activa', tone: 'good' },
  trialing: { label: 'En prueba', tone: 'info' },
  past_due: { label: 'Pago fallido', tone: 'bad' },
  canceling: { label: 'Se cancela', tone: 'warn' },
  canceled: { label: 'Cancelada', tone: 'neutral' },
  expired: { label: 'Vencida', tone: 'neutral' },
  completed: { label: 'Terminada', tone: 'neutral' },
  unresolved: { label: 'En disputa', tone: 'bad' },
  scheduled: { label: 'Programada', tone: 'info' },
  paused: { label: 'Pausada', tone: 'warn' },
};
const statusOf = (s: string) => STATUS[s] || { label: s || '—', tone: 'neutral' as const };
const ENDED = ['canceled', 'expired', 'completed'];

const FILTERS: Array<{ id: string; label: string; match: (s: string) => boolean }> = [
  { id: 'all', label: 'Todas', match: () => true },
  { id: 'active', label: 'Activas', match: (s) => s === 'active' },
  { id: 'trialing', label: 'En prueba', match: (s) => s === 'trialing' },
  { id: 'past_due', label: 'Pago fallido', match: (s) => s === 'past_due' },
  { id: 'canceling', label: 'Se cancelan', match: (s) => s === 'canceling' },
  { id: 'ended', label: 'Canceladas', match: (s) => ENDED.includes(s) },
];

type PeriodKey = '7d' | '30d' | 'mes' | 'mes-anterior' | '90d' | 'todo';

function periods(): Record<PeriodKey, Period> {
  const q = quickPeriods();
  const t = ymd(new Date());
  return {
    '7d': q['7d'],
    '30d': q['30d'],
    mes: q.mes,
    'mes-anterior': q['mes-anterior'],
    '90d': { since: addDays(t, -89), until: t, label: 'Últimos 90 días' },
    todo: { since: '2000-01-01', until: t, label: 'Desde el inicio' },
  };
}

function periodLabel(days: number | null) {
  if (!days) return '';
  if (days <= 8) return '/semana';
  if (days <= 31) return '/mes';
  if (days <= 95) return '/3 meses';
  if (days <= 190) return '/6 meses';
  if (days <= 370) return '/año';
  return ` cada ${days} días`;
}

const moneyFormats = new Map<string, Intl.NumberFormat>();

/** Importe con su moneda (los formatos se guardan para no crearlos en cada fila). */
function money(v: number | null | undefined, currency = 'USD') {
  if (v == null || !Number.isFinite(v)) return '—';
  let f = moneyFormats.get(currency);
  if (!f) {
    try {
      f = new Intl.NumberFormat(getOrgLocale(), { style: 'currency', currency, maximumFractionDigits: 2 });
    } catch {
      f = new Intl.NumberFormat(getOrgLocale(), { maximumFractionDigits: 2 });
    }
    moneyFormats.set(currency, f);
  }
  return f.format(v);
}

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleDateString(getOrgLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

/** Día local (YYYY-MM-DD) de una fecha ISO, para compararla con el rango. */
const dayOf = (s: string | null) => (s ? ymd(new Date(s)) : null);
const inRange = (s: string | null, p: Period) => {
  const d = dayOf(s);
  return d != null && d >= p.since && d <= p.until;
};

/** Ingreso mensual recurrente: precio llevado a 30 días, solo de las que siguen cobrándose. */
function monthlyValue(m: Membership) {
  if (m.price == null || !['active', 'past_due'].includes(m.status)) return 0;
  const days = m.period_days && m.period_days > 0 ? m.period_days : 30;
  return (m.price * 30) / days;
}

/** Cifras de un rango: nuevas, cobrado, pagos fallidos y cancelaciones. */
function rangeTotals(memberships: Membership[], payments: Payment[], p: Period) {
  const paid = payments.filter((x) => x.status === 'paid' && inRange(x.created_at, p));
  return {
    nuevas: memberships.filter((m) => inRange(m.created_at, p)).length,
    cobrado: Math.round(paid.reduce((s, x) => s + (x.amount || 0), 0) * 100) / 100,
    pagos: paid.length,
    fallidos: payments.filter((x) => x.status === 'failed' && inRange(x.created_at, p)).length,
    cancelaciones: memberships.filter((m) => inRange(m.canceled_at, p)).length,
  };
}

/** Suscripciones e ingresos (modelo Plataformas): tablero con lo que llega de Whop. En cero si aún no hay datos. */
export default function SuscripcionesPage() {
  const [conn, setConn] = useState<Connection | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [periodKey, setPeriodKey] = useState<PeriodKey>('30d');
  const [filter, setFilter] = useState('all');
  const [product, setProduct] = useState('all');
  const [query, setQuery] = useState('');

  const loadData = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const r = await apiFetch(`/api/whop-data/subscriptions${refresh ? '?refresh=1' : ''}`);
      const j = (await r.json().catch(() => ({}))) as Payload & { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudieron leer las suscripciones de Whop');
      setData(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    clearApiGetCache('/api/whop-data');
    apiFetch(`/api/whop-data/connection?_=${Date.now()}`)
      .then((r) => r.json().catch(() => ({ connected: false })))
      .then((j: Connection) => {
        if (!alive) return;
        setConn(j);
        if (j.connected && j.status !== 'reauth') void loadData();
      })
      .catch(() => alive && setConn({ connected: false }));
    return () => {
      alive = false;
    };
  }, [loadData]);

  const memberships = useMemo(() => data?.memberships ?? [], [data]);
  const payments = useMemo(() => data?.payments ?? [], [data]);
  const cur = data?.summary.currency || 'USD';
  const all = periods();
  const period = all[periodKey];
  const prev = periodKey === 'todo' ? null : previousPeriod(period);

  const products = useMemo(
    () => [...new Set(memberships.map((m) => m.product).filter(Boolean) as string[])].sort(),
    [memberships],
  );
  const byProduct = useMemo(
    () => (product === 'all' ? memberships : memberships.filter((m) => m.product === product)),
    [memberships, product],
  );
  const productIds = useMemo(() => new Set(byProduct.map((m) => m.id)), [byProduct]);
  const paymentsOfProduct = useMemo(
    () => (product === 'all' ? payments : payments.filter((x) => x.membership_id && productIds.has(x.membership_id))),
    [payments, product, productIds],
  );

  // Hoy: foto actual (no depende del rango)
  const count = (s: string) => byProduct.filter((m) => m.status === s).length;
  const mrr = Math.round(byProduct.reduce((s, m) => s + monthlyValue(m), 0) * 100) / 100;
  const now = rangeTotals(byProduct, paymentsOfProduct, period);
  const before = prev ? rangeTotals(byProduct, paymentsOfProduct, prev) : null;

  // Tabla: suscripciones vigentes en algún momento del rango
  const inPeriod = useMemo(
    () =>
      byProduct.filter((m) => {
        const start = dayOf(m.created_at);
        const end = ENDED.includes(m.status) ? dayOf(m.canceled_at || m.current_period_end) : null;
        return (!start || start <= period.until) && (!end || end >= period.since);
      }),
    [byProduct, period.since, period.until],
  );
  const rows = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter) || FILTERS[0];
    const q = query.trim().toLowerCase();
    return inPeriod.filter(
      (m) =>
        f.match(m.status) &&
        (!q || [m.customer_name, m.customer_email, m.product, m.id].some((v) => v && v.toLowerCase().includes(q))),
    );
  }, [inPeriod, filter, query]);

  const chip = (active: boolean) => ({
    padding: '6px 12px',
    borderRadius: 999,
    border: `1px solid ${active ? ds.brand : ds.borderCard}`,
    background: active ? ds.brandBg : ds.bgCard,
    color: active ? ds.brand : ds.textPrimary,
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  });

  const notConnected = conn != null && (!conn.connected || conn.status === 'reauth');

  return (
    <div>
      <PageHeader
        title="Suscripciones e ingresos"
        subtitle={
          conn?.connected && conn.account_title
            ? `Tus suscripciones de Whop (${conn.account_title}), en automático.`
            : 'Ingreso recurrente de tu app, plan por plan.'
        }
        right={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <PeriodSelect<PeriodKey>
              value={periodKey}
              onChange={setPeriodKey}
              options={(Object.keys(all) as PeriodKey[]).map((k) => ({ value: k, label: all[k].label }))}
            />
            {products.length > 1 ? (
              <select
                aria-label="Producto"
                value={product}
                onChange={(e) => setProduct(e.target.value)}
                style={{ padding: '8px 12px', borderRadius: 10, border: `1px solid ${ds.borderCard}`, background: ds.bgCard, color: ds.textPrimary, fontSize: 13 }}
              >
                <option value="all">Todos los productos</option>
                {products.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            ) : null}
            {conn?.connected && !notConnected ? (
              <button type="button" style={buttonSt(false)} onClick={() => void loadData(true)} disabled={loading}>
                {loading ? 'Actualizando…' : 'Actualizar'}
              </button>
            ) : null}
          </div>
        }
      />

      {notConnected ? (
        <Notice tone={conn?.status === 'reauth' ? 'bad' : 'info'}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span>
              {conn?.status === 'reauth'
                ? 'Whop rechazó la clave guardada. Vuelve a conectarlo para seguir viendo tus datos.'
                : 'Conecta Whop en Integraciones y tus suscripciones aparecerán aquí solas.'}
            </span>
            <LinkButton to="/conexion-whop" primary>
              {conn?.status === 'reauth' ? 'Volver a conectar' : 'Conectar Whop'}
            </LinkButton>
          </div>
        </Notice>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}

      <SectionTitle>Hoy</SectionTitle>
      <Grid min={170}>
        <Stat label="Ingreso mensual recurrente" value={money(mrr, cur)} hint="Activas y con pago pendiente, llevadas a 1 mes." />
        <Stat label="Activas" value={count('active')} tone={count('active') ? 'good' : null} />
        <Stat label="En prueba" value={count('trialing')} />
        <Stat label="Pago fallido" value={count('past_due')} tone={count('past_due') ? 'bad' : null} />
      </Grid>

      <SectionTitle>{period.label}</SectionTitle>
      <Grid min={170}>
        <Stat label="Suscripciones nuevas" value={now.nuevas} cur={now.nuevas} prev={before?.nuevas} />
        <Stat label="Cobrado" value={money(now.cobrado, cur)} hint={`${now.pagos} pagos`} cur={now.cobrado} prev={before?.cobrado} />
        <Stat label="Pagos fallidos" value={now.fallidos} tone={now.fallidos ? 'bad' : null} cur={now.fallidos} prev={before?.fallidos} inverse />
        <Stat label="Cancelaciones" value={now.cancelaciones} cur={now.cancelaciones} prev={before?.cancelaciones} inverse />
      </Grid>

      <div style={{ ...card, marginTop: 18 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          {FILTERS.map((f) => (
            <button key={f.id} type="button" onClick={() => setFilter(f.id)} style={chip(f.id === filter)}>
              {f.label} · {inPeriod.filter((m) => f.match(m.status)).length}
            </button>
          ))}
          <input
            style={{ ...inputSt, width: 240, marginLeft: 'auto' }}
            placeholder="Buscar cliente, correo o producto"
            aria-label="Buscar suscripción"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={th}>Cliente</th>
                <th style={th}>Producto</th>
                <th style={th}>Precio</th>
                <th style={th}>Estado</th>
                <th style={th}>Desde</th>
                <th style={th}>Próximo cobro / fin</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const st = statusOf(m.status);
                const ended = ENDED.includes(m.status);
                return (
                  <tr key={m.id}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: ds.textPrimary }}>{m.customer_name || 'Cliente de Whop'}</div>
                      <div style={{ fontSize: 12, color: ds.textMuted }}>{m.customer_email || m.id}</div>
                    </td>
                    <td style={td}>{m.product || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {m.price != null ? `${money(m.price, m.currency)}${periodLabel(m.period_days)}` : '—'}
                    </td>
                    <td style={td}>
                      <Pill tone={st.tone}>{st.label}</Pill>
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(m.created_at)}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {ended ? `Terminó ${fmtDate(m.canceled_at || m.current_period_end)}` : fmtDate(m.current_period_end)}
                    </td>
                  </tr>
                );
              })}
              {!rows.length ? (
                <tr>
                  <td style={{ ...td, color: ds.textMuted }} colSpan={6}>
                    {loading
                      ? 'Leyendo tus suscripciones de Whop…'
                      : memberships.length
                        ? 'Ninguna suscripción coincide con el rango o el filtro.'
                        : 'Todavía no hay suscripciones.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {data ? (
          <div style={{ marginTop: 10, fontSize: 12, color: ds.textMuted }}>
            Actualizado {new Date(data.synced_at).toLocaleString(getOrgLocale(), { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
            {memberships.length} suscripciones en total
          </div>
        ) : null}
      </div>
    </div>
  );
}

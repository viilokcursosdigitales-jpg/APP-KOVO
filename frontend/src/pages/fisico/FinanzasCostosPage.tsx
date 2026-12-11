import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import {
  loadComplement,
  loadFinanceConfig,
  loadPygDropi,
  loadProductLinks,
  nameSimilarity,
  parseAmount,
  quickPeriods,
  sendJson,
  type ComplementProduct,
  type FinanceSettings,
  type ProductLink,
  type PygBlock,
  type PygDropi,
} from '../../fisico/data';
import { buttonSt, card, inputSt, td, th, useFmt } from '../../fisico/format';
import { Notice, PeriodSelect, Pill, SectionTitle } from '../../fisico/ui';

type PeriodKey = '30d' | 'mes' | 'mes-anterior';
type ShopifyProduct = { id: number; title: string; manual_product_price?: number | null; manual_avg_freight_price?: number | null };

const MIN_SUGGEST = 0.5;
/** Solo las coincidencias casi idénticas se confirman en bloque; el resto se revisa una por una. */
const BULK_MIN = 0.9;

const FIELDS: { key: keyof FinanceSettings; label: string; hint: string; money?: boolean }[] = [
  { key: 'cod_collection_pct', label: 'Recaudo contra entrega (%)', hint: 'Lo que cobra la transportadora por recaudar el pago, como % del valor cobrado. 0 si ya viene en el flete.' },
  { key: 'gateway_pct', label: 'Comisión de la pasarela (%)', hint: 'Wompi, Mercado Pago, PayU, Stripe… sobre las ventas con pago anticipado.' },
  { key: 'gateway_fixed', label: 'Costo fijo por venta con pasarela', hint: 'Valor fijo que cobra la pasarela por cada venta. 0 si no tiene.', money: true },
  { key: 'bank_tax_pct', label: 'Impuesto 4x1000 (%)', hint: 'En Colombia es 0,4 %. En Ecuador y otros países déjalo en 0.' },
  { key: 'return_freight_pct', label: 'Flete de vuelta en devoluciones (% del flete de ida)', hint: 'Normalmente 100 %: una devolución paga el flete de ida y el de vuelta.' },
];

const colHead: CSSProperties = { ...th, textAlign: 'right' };

function SettingsCard({ canEdit }: { canEdit: boolean }) {
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadFinanceConfig()
      .then(({ settings }) => {
        const f: Record<string, string> = {};
        for (const x of FIELDS) f[x.key] = String(settings[x.key] ?? 0).replace('.', ',');
        setForm(f);
        setSaved(Boolean(settings.saved));
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const body: Record<string, number> = {};
      for (const x of FIELDS) {
        const v = parseAmount(form[x.key] || '0');
        if (!Number.isFinite(v)) throw new Error(`Revisa «${x.label}»`);
        body[x.key] = v;
      }
      await sendJson('/api/fisico/finanzas/config', 'PUT', body);
      setSaved(true);
      setMsg('Ajustes guardados. La vista previa de abajo ya los usa.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ ...card, marginBottom: 18 }}>
      <SectionTitle>Costos de operación</SectionTitle>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: ds.textSecondary }}>
        Estos porcentajes completan los costos que Dropi no trae. {saved ? '' : 'Aún no los has guardado: se usan los valores de partida.'}
      </p>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      {!form ? (
        <p style={{ color: ds.textSecondary, fontSize: 14 }}>Cargando…</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
          {FIELDS.map((x) => (
            <label key={x.key} style={{ display: 'block' }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{x.label}</span>
              <input
                style={{ ...inputSt, marginTop: 6 }}
                inputMode="decimal"
                value={form[x.key]}
                disabled={!canEdit}
                onChange={(e) => setForm({ ...form, [x.key]: e.target.value })}
              />
              <span style={{ display: 'block', fontSize: 12, color: ds.textMuted, marginTop: 4, lineHeight: 1.4 }}>{x.hint}</span>
            </label>
          ))}
        </div>
      )}
      {canEdit && form ? (
        <div style={{ marginTop: 14 }}>
          <button type="button" style={buttonSt(true)} disabled={busy} onClick={() => void save()}>
            {busy ? 'Guardando…' : 'Guardar ajustes'}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function PygPreview() {
  const periods = useMemo(() => quickPeriods(), []);
  const [key, setKey] = useState<PeriodKey>('mes');
  const cur = periods[key];
  const [data, setData] = useState<PygDropi | null>(null);
  const [err, setErr] = useState('');
  const fmt = useFmt();

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setErr('');
    loadPygDropi(cur.since, cur.until)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e: Error) => {
        if (!cancelled) setErr(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [cur]);

  const rows: { label: string; pick: (b: PygBlock) => number; minus?: boolean; total?: boolean; indent?: boolean }[] = [
    { label: 'Ventas en tienda (todos los pedidos)', pick: (b) => b.ventas_tienda },
    { label: 'Cancelados y rechazados', pick: (b) => b.cancelados_monto, minus: true, indent: true },
    { label: 'Devueltos', pick: (b) => b.devueltos_monto, minus: true, indent: true },
    { label: 'Aún en camino o pendientes', pick: (b) => b.en_transito_monto, minus: true, indent: true },
    { label: 'Ingresos reales (entregados)', pick: (b) => b.ingresos_reales, total: true },
    { label: 'Costo del producto entregado', pick: (b) => b.costo_producto, minus: true, indent: true },
    { label: 'Costo de envío (pedidos cerrados)', pick: (b) => b.envio, minus: true, indent: true },
    { label: 'Costo de devoluciones (flete de vuelta)', pick: (b) => b.devolucion, minus: true, indent: true },
    { label: 'Recaudo contra entrega', pick: (b) => b.recaudo, minus: true, indent: true },
    { label: 'Comisión de pasarela', pick: (b) => b.pasarela, minus: true, indent: true },
    { label: 'Impuesto 4x1000', pick: (b) => b.impuesto, minus: true, indent: true },
    { label: 'Margen antes de publicidad', pick: (b) => b.margen_antes_publicidad, total: true },
  ];

  const cell = (v: number, r: (typeof rows)[number]): CSSProperties => ({
    ...td,
    textAlign: 'right',
    fontWeight: r.total ? 700 : 400,
    background: r.total ? ds.bgSubtle : undefined,
    color: r.total && v < 0 ? ds.dangerText : ds.textPrimary,
  });

  return (
    <section style={{ ...card, padding: 0, overflowX: 'auto', marginBottom: 18 }}>
      <div style={{ padding: '16px 16px 0' }}>
        <SectionTitle
          right={
            <PeriodSelect<PeriodKey>
              value={key}
              onChange={setKey}
              options={(['mes', 'mes-anterior', '30d'] as PeriodKey[]).map((k) => ({ value: k, label: periods[k].label }))}
            />
          }
        >
          Vista previa con pedidos reales de Dropi
        </SectionTitle>
        <p style={{ margin: '0 0 10px', fontSize: 13, color: ds.textSecondary }}>
          Contra entrega («con recaudo») y pago anticipado («sin recaudo») salen del tipo de tarifa de cada pedido en Dropi. La publicidad es compartida y se suma
          después, por eso aquí termina en el margen antes de publicidad.
        </p>
        {err ? <Notice tone="bad">{err}</Notice> : null}
        {data && data.connected && data.cobertura.productos_sin_costo > 0 ? (
          <Notice tone="warn">
            {data.cobertura.productos_sin_costo} de {data.cobertura.productos} productos no tienen costo o flete ({data.cobertura.entregados_sin_costo} pedidos
            entregados quedan sin costo). El margen se ve más alto de lo real hasta que los completes abajo.
          </Notice>
        ) : null}
        {data && !data.connected ? (
          <Notice tone="warn">
            Dropi no está conectado. <Link to="/integraciones">Ir a Integraciones</Link>
          </Notice>
        ) : null}
      </div>
      {!data && !err ? <p style={{ padding: 16, margin: 0, color: ds.textSecondary, fontSize: 14 }}>Calculando…</p> : null}
      {data && data.connected ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
          <thead>
            <tr>
              <th style={th}>Concepto</th>
              <th style={colHead}>Contra entrega</th>
              <th style={colHead}>Pago anticipado</th>
              <th style={colHead}>Total</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...td, color: ds.textSecondary }}>Pedidos</td>
              {[data.cod, data.ant, data.total].map((b, i) => (
                <td key={i} style={{ ...td, textAlign: 'right', color: ds.textSecondary }}>
                  {fmt.n(b.pedidos)} · entregados {fmt.n(b.entregados)} · devueltos {fmt.n(b.devueltos)}
                </td>
              ))}
            </tr>
            {rows.map((r) => (
              <tr key={r.label}>
                <td style={{ ...td, fontWeight: r.total ? 700 : 400, paddingLeft: r.indent ? 26 : 10, background: r.total ? ds.bgSubtle : undefined }}>{r.label}</td>
                {[data.cod, data.ant, data.total].map((b, i) => {
                  const v = r.pick(b);
                  return (
                    <td key={i} style={cell(v, r)}>
                      {r.minus && v !== 0 ? '− ' : ''}
                      {fmt.money(Math.abs(v))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

function LinkRow({
  p,
  link,
  shopify,
  suggestion,
  canEdit,
  onChange,
  onCopied,
}: {
  p: ComplementProduct;
  link: ProductLink | undefined;
  shopify: ShopifyProduct[];
  suggestion: { product: ShopifyProduct; score: number } | null;
  canEdit: boolean;
  onChange: (dropiKey: string, shopifyId: string | null) => Promise<void>;
  onCopied: (msg: string) => void;
}) {
  const fmt = useFmt();
  const [busy, setBusy] = useState(false);
  const linked = link ? shopify.find((s) => String(s.id) === link.shopify_product_id) : undefined;
  const sCost = linked?.manual_product_price ?? null;
  const sFreight = linked?.manual_avg_freight_price ?? null;
  const canCopy = Boolean(linked) && (sCost != null || sFreight != null) && (p.unit_cost == null || p.avg_freight == null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const copy = () =>
    run(async () => {
      await sendJson('/api/fisico/logistica/complementario', 'PUT', {
        key: p.key,
        name: p.name,
        unit_cost: p.unit_cost ?? sCost,
        avg_freight: p.avg_freight ?? sFreight,
      });
      onCopied(`Costo copiado desde Shopify a «${p.name}»`);
    });

  return (
    <tr>
      <td style={td}>
        <div style={{ fontWeight: 600 }}>{p.name}</div>
        <div style={{ fontSize: 12, color: ds.textMuted }}>
          Costo {p.unit_cost == null ? '—' : fmt.money(p.unit_cost)} · flete {p.avg_freight == null ? '—' : fmt.money(p.avg_freight)}
        </div>
      </td>
      <td style={td}>
        {linked ? (
          <>
            <div style={{ fontWeight: 600 }}>{linked.title}</div>
            <div style={{ fontSize: 12, color: ds.textMuted }}>
              Costo {sCost == null ? '—' : fmt.money(sCost)} · flete {sFreight == null ? '—' : fmt.money(sFreight)}
            </div>
          </>
        ) : link ? (
          <span style={{ color: ds.textMuted, fontSize: 13 }}>Producto de Shopify no encontrado (id {link.shopify_product_id})</span>
        ) : suggestion ? (
          <>
            <div>
              Sugerido: <b>{suggestion.product.title}</b>
            </div>
            <div style={{ fontSize: 12, color: ds.textMuted }}>Parecido {Math.round(suggestion.score * 100)} %</div>
          </>
        ) : (
          <span style={{ color: ds.textMuted, fontSize: 13 }}>Sin sugerencia</span>
        )}
      </td>
      <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
        {link ? <Pill tone="good">Emparejado</Pill> : <Pill tone="warn">Sin emparejar</Pill>}
      </td>
      {canEdit ? (
        <td style={{ ...td, textAlign: 'right' }}>
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {!link && suggestion ? (
              <button type="button" style={{ ...buttonSt(true), padding: '6px 12px' }} disabled={busy} onClick={() => void run(() => onChange(p.key, String(suggestion.product.id)))}>
                Confirmar
              </button>
            ) : null}
            {!link ? (
              <select
                aria-label={`Elegir producto de Shopify para ${p.name}`}
                style={{ ...inputSt, width: 170 }}
                value=""
                disabled={busy}
                onChange={(e) => e.target.value && void run(() => onChange(p.key, e.target.value))}
              >
                <option value="">Elegir otro…</option>
                {shopify.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.title}
                  </option>
                ))}
              </select>
            ) : (
              <>
                {canCopy ? (
                  <button type="button" style={{ ...buttonSt(true), padding: '6px 12px' }} disabled={busy} onClick={() => void copy()}>
                    Copiar costo de Shopify
                  </button>
                ) : null}
                <button type="button" style={{ ...buttonSt(false), padding: '6px 12px' }} disabled={busy} onClick={() => void run(() => onChange(p.key, null))}>
                  Quitar
                </button>
              </>
            )}
          </div>
        </td>
      ) : null}
    </tr>
  );
}

function LinksSection({ canEdit }: { canEdit: boolean }) {
  const [products, setProducts] = useState<ComplementProduct[] | null>(null);
  const [links, setLinks] = useState<ProductLink[]>([]);
  const [shopify, setShopify] = useState<ShopifyProduct[]>([]);
  const [shopifyErr, setShopifyErr] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const reload = useCallback(() => {
    Promise.all([loadComplement(180), loadProductLinks()])
      .then(([c, l]) => {
        setProducts(c.products);
        setLinks(l);
        setErr('');
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  useEffect(() => {
    reload();
    apiFetch('/api/shopify/products?limit=250')
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { products?: ShopifyProduct[]; error?: string };
        if (!r.ok) throw new Error(j.error || 'No se pudieron leer los productos de Shopify');
        setShopify((j.products || []).map((p) => ({ id: p.id, title: String(p.title || ''), manual_product_price: p.manual_product_price ?? null, manual_avg_freight_price: p.manual_avg_freight_price ?? null })));
      })
      .catch((e: Error) => setShopifyErr(e.message));
  }, [reload]);

  const linkByKey = useMemo(() => new Map(links.map((l) => [l.dropi_key, l])), [links]);
  const suggestions = useMemo(() => {
    const out = new Map<string, { product: ShopifyProduct; score: number }>();
    if (!products) return out;
    for (const p of products) {
      if (linkByKey.has(p.key)) continue;
      let best: { product: ShopifyProduct; score: number } | null = null;
      for (const s of shopify) {
        const score = nameSimilarity(p.name, s.title);
        if (score >= MIN_SUGGEST && (!best || score > best.score)) best = { product: s, score };
      }
      if (best) out.set(p.key, best);
    }
    return out;
  }, [products, shopify, linkByKey]);

  const change = async (dropiKey: string, shopifyId: string | null) => {
    try {
      await sendJson('/api/fisico/finanzas/product-links', 'PUT', { dropi_key: dropiKey, shopify_product_id: shopifyId });
      setMsg(shopifyId ? 'Productos emparejados' : 'Emparejamiento quitado');
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const bulk = useMemo(() => [...suggestions].filter(([, sg]) => sg.score >= BULK_MIN), [suggestions]);

  const confirmAll = async () => {
    let ok = 0;
    for (const [key, sg] of bulk) {
      try {
        await sendJson('/api/fisico/finanzas/product-links', 'PUT', { dropi_key: key, shopify_product_id: String(sg.product.id) });
        ok += 1;
      } catch (e) {
        setErr((e as Error).message);
        break;
      }
    }
    setMsg(`${ok} productos emparejados`);
    reload();
  };

  return (
    <section style={{ ...card, padding: 0, overflowX: 'auto' }}>
      <div style={{ padding: '16px 16px 0' }}>
        <SectionTitle
          right={
            canEdit && bulk.length > 1 ? (
              <button type="button" style={{ ...buttonSt(false), padding: '6px 12px' }} onClick={() => void confirmAll()}>
                Confirmar las {bulk.length} coincidencias exactas
              </button>
            ) : null
          }
        >
          Mismo producto en Dropi y en Shopify
        </SectionTitle>
        <p style={{ margin: '0 0 10px', fontSize: 13, color: ds.textSecondary }}>
          Dropi y Shopify llaman distinto al mismo producto. KOVO sugiere el par por el nombre: las coincidencias exactas se pueden confirmar juntas; las demás, revísalas una por una. Con el par confirmado puedes copiar el costo y el
          flete que ya escribiste en Inventario, en vez de escribirlos dos veces. <Link to="/logistica/complementario">Editar costos de Dropi</Link>
        </p>
        {err ? <Notice tone="bad">{err}</Notice> : null}
        {msg ? <Notice tone="info">{msg}</Notice> : null}
        {shopifyErr ? <Notice tone="warn">{shopifyErr}. Sin Shopify no se pueden sugerir pares.</Notice> : null}
      </div>
      {!products ? (
        <p style={{ padding: 16, margin: 0, color: ds.textSecondary, fontSize: 14 }}>Cargando productos…</p>
      ) : products.length === 0 ? (
        <p style={{ padding: 16, margin: 0, color: ds.textSecondary, fontSize: 14 }}>Aún no hay productos de Dropi en los últimos 180 días.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 700 }}>
          <thead>
            <tr>
              <th style={th}>Producto en Dropi</th>
              <th style={th}>Producto en Shopify</th>
              <th style={{ ...th, textAlign: 'right' }}>Estado</th>
              {canEdit ? <th style={th} /> : null}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <LinkRow
                key={p.key}
                p={p}
                link={linkByKey.get(p.key)}
                shopify={shopify}
                suggestion={suggestions.get(p.key) || null}
                canEdit={canEdit}
                onChange={change}
                onCopied={(m) => {
                  setMsg(m);
                  reload();
                }}
              />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Costos y pasarelas: ajustes de la estructura de costos P&G, vista previa con Dropi y emparejado de productos. */
export default function FinanzasCostosPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  return (
    <div>
      <PageHeader
        title="Costos y pasarelas"
        subtitle="La estructura de costos del resultado: lo que cuesta vender por contra entrega y por pago anticipado."
      />
      {!canEdit ? <Notice tone="info">Solo el dueño o un administrador puede cambiar estos valores.</Notice> : null}
      <SettingsCard canEdit={canEdit} />
      <PygPreview />
      <LinksSection canEdit={canEdit} />
    </div>
  );
}

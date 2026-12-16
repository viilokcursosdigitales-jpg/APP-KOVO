import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import {
  campaignsOf,
  campaignUpdates,
  missingLabel,
  type CampaignLinks,
} from '../../control/precioFlete';
import { smallInput } from '../../control/styles';
import { Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { PageHeader } from '../../design-system/PageHeader';
import { parseAmount, sendJson } from '../../fisico/data';
import { buttonSt, card, td, th, useFmt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';

type ApiProduct = {
  id: number;
  title?: string;
  image?: { src?: string } | null;
  variants?: { price?: string }[];
  manual_product_price: number | null;
  manual_avg_freight_price: number | null;
  manual_product_price_motico: number | null;
  manual_avg_freight_price_motico: number | null;
  delivery_effectiveness_pct: number | null;
};

type Values = { dropi: string; campaigns: string[]; cost: string; freight: string };
type Row = { product: ApiProduct; saved: Values; now: Values };
type Filter = 'todos' | 'faltan' | 'completos';

async function getJson<T>(path: string): Promise<T> {
  clearApiGetCache(path);
  const r = await apiFetch(path);
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || 'No se pudieron cargar los datos');
  return j;
}

const loadLinks = async () =>
  (await getJson<{ linkDetails: CampaignLinks }>('/api/meta/campaign-product-links')).linkDetails ?? {};

async function loadRows(): Promise<Row[]> {
  const [shop, dropi, links] = await Promise.all([
    getJson<{ products: ApiProduct[] }>('/api/shopify/products?limit=250'),
    getJson<{ links: Record<string, string> }>('/api/control-gestion/productos-dropi'),
    loadLinks(),
  ]);
  return (shop.products || []).map((product) => {
    const values: Values = {
      dropi: dropi.links?.[String(product.id)] ?? '',
      campaigns: campaignsOf(links, product.id),
      cost: product.manual_product_price == null ? '' : String(product.manual_product_price).replace('.', ','),
      freight: product.manual_avg_freight_price == null ? '' : String(product.manual_avg_freight_price).replace('.', ','),
    };
    return { product, saved: values, now: values };
  });
}

function amount(text: string): number | null {
  if (!text.trim()) return null;
  return parseAmount(text);
}

const isDirty = (r: Row) => JSON.stringify(r.saved) !== JSON.stringify(r.now);

function CampaignIds({ ids, disabled, onChange }: { ids: string[]; disabled: boolean; onChange: (ids: string[]) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const add = () => {
    const id = (draft || '').trim();
    if (/^\d{5,30}$/.test(id)) {
      if (!ids.includes(id)) onChange([...ids, id]);
      setDraft(null);
    } else if (!id) setDraft(null);
  };
  const link = { border: 0, background: 'none', padding: 0, font: 'inherit', cursor: 'pointer', color: ds.brand };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-start', minWidth: 140 }}>
      {ids.map((id) => (
        <span key={id} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 11.5, fontWeight: 600, background: ds.brandBg, color: ds.brand, borderRadius: 8, padding: '5px 8px' }}>
          {id}
          {!disabled ? (
            <button type="button" style={link} aria-label={`Quitar la campaña ${id}`} onClick={() => onChange(ids.filter((x) => x !== id))}>
              ×
            </button>
          ) : null}
        </span>
      ))}
      {draft === null ? (
        !disabled ? (
          <button type="button" style={{ ...link, fontSize: 11.5, fontWeight: 600 }} onClick={() => setDraft('')}>
            + Agregar ID
          </button>
        ) : null
      ) : (
        <>
          <input
            autoFocus
            style={{ ...smallInput, width: 140 }}
            inputMode="numeric"
            placeholder="ID de la campaña"
            aria-label="ID de la campaña de Facebook"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={add}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add();
              if (e.key === 'Escape') setDraft(null);
            }}
          />
          {draft.trim() && !/^\d{5,30}$/.test(draft.trim()) ? (
            <span style={{ fontSize: 11, color: ds.dangerText }}>El ID de campaña son solo números</span>
          ) : null}
        </>
      )}
    </div>
  );
}

export default function PrecioFletePage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<Filter>('todos');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    loadRows()
      .then((r) => alive && setRows(r))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  const edit = (id: number, patch: Partial<Values>) => {
    setMsg('');
    setRows((list) => (list || []).map((r) => (r.product.id === id ? { ...r, now: { ...r.now, ...patch } } : r)));
  };

  const save = useCallback(async () => {
    if (!rows) return;
    const dirty = rows.filter(isDirty);
    setError('');
    setMsg('');
    for (const r of dirty) {
      for (const v of [amount(r.now.cost), amount(r.now.freight)]) {
        if (v !== null && (!Number.isFinite(v) || v < 0)) {
          setError(`Revisa el costo y el flete de «${r.product.title}»: van en números, de 0 en adelante.`);
          return;
        }
      }
    }
    setBusy(true);
    try {
      for (const r of dirty) {
        const p = r.product;
        const cost = amount(r.now.cost);
        const freight = amount(r.now.freight);
        const pricesChanged = r.now.cost !== r.saved.cost || r.now.freight !== r.saved.freight;
        if (pricesChanged) {
          await sendJson('/api/shopify/product-manual-pricing', 'PUT', {
            product_id: p.id,
            manual_product_price: cost,
            manual_avg_freight_price: freight,
            manual_product_price_motico: p.manual_product_price_motico,
            manual_avg_freight_price_motico: p.manual_avg_freight_price_motico,
            delivery_effectiveness_pct: p.delivery_effectiveness_pct,
          });
        }
        const dropi = r.now.dropi.trim();
        if (dropi !== r.saved.dropi) {
          await sendJson('/api/control-gestion/productos-dropi', 'PUT', { product_id: p.id, dropi_id: dropi });
        }
        // Los reportes de Dropi leen el costo por su ID de producto: se les pasa el mismo.
        if (dropi && (pricesChanged || dropi !== r.saved.dropi) && (cost !== null || freight !== null)) {
          await sendJson('/api/fisico/logistica/complementario', 'PUT', {
            key: `id:${dropi}`,
            name: p.title,
            unit_cost: cost,
            avg_freight: freight,
          });
        }
      }
      const changes = dirty.map((r) => ({ productId: r.product.id, before: r.saved.campaigns, after: r.now.campaigns }));
      if (changes.some((c) => c.before.join() !== c.after.join())) {
        const updates = campaignUpdates(await loadLinks(), changes);
        for (const [id, link] of Object.entries(updates)) {
          await sendJson('/api/meta/campaign-product-links', 'PUT', { meta_campaign_id: id, ...link });
        }
      }
      clearApiGetCache('/api/ganancia-diaria');
      setRows(await loadRows());
      setMsg('Guardado. Ya se usa en Utilidad diaria estimada.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [rows]);

  const incomplete = (r: Row) => missingLabel(amount(r.now.cost), amount(r.now.freight)) !== null;
  const all = rows || [];
  const nMissing = all.filter(incomplete).length;
  const q = query.trim().toLowerCase();
  const shown = all.filter(
    (r) =>
      (filter === 'todos' || (filter === 'faltan') === incomplete(r)) &&
      (!q || `${r.product.title ?? ''} ${r.product.id} ${r.now.dropi}`.toLowerCase().includes(q)),
  );
  const dirtyCount = all.filter(isDirty).length;

  const chip = (id: Filter, label: string) => (
    <button
      key={id}
      type="button"
      aria-pressed={filter === id}
      onClick={() => setFilter(id)}
      style={{
        border: `1px solid ${filter === id ? ds.brand : ds.borderCard}`,
        background: filter === id ? ds.brand : ds.bgCard,
        color: filter === id ? '#fff' : ds.textSecondary,
        borderRadius: 999,
        padding: '8px 14px',
        fontSize: 12.5,
        fontWeight: 600,
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );

  const field = (r: Row, key: 'dropi' | 'cost' | 'freight', placeholder: string, label: string) => (
    <input
      style={{
        ...smallInput,
        width: 128,
        ...(r.now[key].trim() || key === 'dropi' ? null : { border: `1.5px dashed ${ds.warningText}`, background: ds.warningBg }),
      }}
      inputMode={key === 'dropi' ? 'text' : 'decimal'}
      placeholder={placeholder}
      aria-label={`${label} de ${r.product.title}`}
      disabled={!canEdit || busy}
      value={r.now[key]}
      onChange={(e) => edit(r.product.id, { [key]: e.target.value })}
    />
  );

  const head = (title: string, hint: string) => (
    <>
      {title}
      <span style={{ display: 'block', fontWeight: 400, fontSize: 10.5, color: ds.textMuted, textTransform: 'none', letterSpacing: 0 }}>{hint}</span>
    </>
  );

  return (
    <Page>
      <PageHeader
        title="Precio y flete por producto"
        subtitle="Lo que te cuesta cada producto y cada envío"
        right={
          canEdit ? (
            <button type="button" style={{ ...buttonSt(true), opacity: dirtyCount && !busy ? 1 : 0.55 }} disabled={busy || !dirtyCount} onClick={() => void save()}>
              Guardar
            </button>
          ) : null
        }
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      {!rows ? (
        error ? null : <p style={{ fontSize: 13, color: ds.textSecondary }}>Cargando productos…</p>
      ) : (
        <>
          {nMissing ? (
            <Notice tone="warn">
              {nMissing === 1 ? '1 producto no tiene' : `${nMissing} productos no tienen`} los datos completos. Mientras falten, tu utilidad diaria se ve más alta de lo que es.
            </Notice>
          ) : null}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9, alignItems: 'center' }}>
            {chip('todos', `Todos · ${all.length}`)}
            {chip('faltan', `Sin completar · ${nMissing}`)}
            {chip('completos', `Completos · ${all.length - nMissing}`)}
            <input
              type="search"
              style={{ ...smallInput, marginLeft: 'auto', width: 250, maxWidth: '100%' }}
              placeholder="Buscar producto…"
              aria-label="Buscar producto"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {shown.length ? (
            <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1080 }}>
                <thead>
                  <tr>
                    <th style={th}>{head('Producto', 'El ID de Shopify llega solo')}</th>
                    <th style={{ ...th, textAlign: 'right' }}>Precio de venta</th>
                    <th style={th}>{head('ID en Dropi', 'Cruza pedidos y entregas')}</th>
                    <th style={th}>{head('ID en Facebook', 'Cruza la inversión en anuncios')}</th>
                    <th style={th}>{head('Costo del producto', 'Por unidad')}</th>
                    <th style={th}>{head('Flete promedio', 'Por pedido')}</th>
                    <th style={{ ...th, textAlign: 'right' }}>{head('Te queda', 'Antes de anuncios')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const cost = amount(r.now.cost);
                    const freight = amount(r.now.freight);
                    const price = Number(r.product.variants?.[0]?.price);
                    const hasPrice = Number.isFinite(price) && price > 0;
                    const missing = missingLabel(cost, freight);
                    return (
                      <tr key={r.product.id}>
                        <td style={td}>
                          <div style={{ display: 'flex', gap: 11, alignItems: 'center', minWidth: 210 }}>
                            {r.product.image?.src ? (
                              <img src={r.product.image.src} alt="" width={40} height={40} loading="lazy" style={{ borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
                            ) : (
                              <span aria-hidden style={{ width: 40, height: 40, borderRadius: 10, background: ds.bgSubtle, flexShrink: 0 }} />
                            )}
                            <div>
                              <b style={{ fontSize: 13, color: ds.textPrimary }}>{r.product.title}</b>
                              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, fontSize: 11, color: ds.textSecondary }}>
                                <span style={{ background: ds.bgSubtle, borderRadius: 6, padding: '2px 6px', fontWeight: 600 }}>Shopify</span>
                                {r.product.id}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>{hasPrice ? fmt.money(price) : '—'}</td>
                        <td style={td}>{field(r, 'dropi', 'Escribe el ID', 'ID en Dropi')}</td>
                        <td style={td}>
                          <CampaignIds ids={r.now.campaigns} disabled={!canEdit || busy} onChange={(campaigns) => edit(r.product.id, { campaigns })} />
                        </td>
                        <td style={td}>{field(r, 'cost', 'Costo', 'Costo del producto')}</td>
                        <td style={td}>{field(r, 'freight', 'Flete', 'Flete promedio')}</td>
                        <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {missing ? (
                            <span style={{ fontSize: 11.5, fontWeight: 600, color: ds.warningText, background: ds.warningBg, borderRadius: 999, padding: '6px 10px' }}>{missing}</span>
                          ) : hasPrice && Number.isFinite(cost) && Number.isFinite(freight) ? (
                            <b style={{ color: price - cost! - freight! >= 0 ? ds.successText : ds.dangerText }}>{fmt.money(price - cost! - freight!)}</b>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ fontSize: 13, color: ds.textSecondary }}>{all.length ? 'Ningún producto con ese filtro.' : 'No hay productos en tu tienda de Shopify.'}</p>
          )}
          <p style={{ margin: 0, fontSize: 12.5, color: ds.textSecondary }}>
            Lo que guardes aquí se usa en{' '}
            <Link to="/ganancia-diaria" style={{ color: ds.brand, fontWeight: 600 }}>
              Utilidad diaria estimada →
            </Link>
          </p>
        </>
      )}
    </Page>
  );
}

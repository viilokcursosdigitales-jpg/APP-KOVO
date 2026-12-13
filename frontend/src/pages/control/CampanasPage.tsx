import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import {
  getJson,
  loadSettings,
  loadShopifyProducts,
  saveSettings,
  type Channel,
  type ShopifyProduct,
} from '../../control/api';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page, Table } from '../../control/ui';
import { sendJson } from '../../fisico/data';
import { buttonSt, useFmt } from '../../fisico/format';
import { Grid, Notice, Stat } from '../../fisico/ui';

type Campaign = { id: string; name: string; spend: number };
type Link = { product_ids: number[]; complementary_product_ids: number[] };

export default function CampanasPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const [period, setPeriod] = useState('7d');
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [products, setProducts] = useState<ShopifyProduct[]>([]);
  const [links, setLinks] = useState<Record<string, Link>>({});
  const [channels, setChannels] = useState<Record<string, Channel>>({});
  const [picked, setPicked] = useState<Record<string, number | null>>({});
  const [dirtyChannels, setDirtyChannels] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadShopifyProducts().then(setProducts);
    loadSettings()
      .then((s) => setChannels(s.campaign_channels))
      .catch((e: Error) => setErr(e.message));
    getJson<{ linkDetails?: Record<string, Link> }>('/api/meta/campaign-product-links')
      .then((j) => setLinks(j.linkDetails || {}))
      .catch((e: Error) => setErr(e.message));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setCampaigns(null);
    getJson<{ rows?: { id: string; name: string; spend: number }[] }>(`/api/meta/insights?level=campaigns&period=${period}`, 'No se pudieron leer las campañas de Meta')
      .then((j) => {
        if (!cancelled) setCampaigns((j.rows || []).map((r) => ({ id: String(r.id), name: r.name, spend: Number(r.spend) || 0 })).sort((a, b) => b.spend - a.spend));
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setErr(e.message);
        setCampaigns([]);
      });
    return () => {
      cancelled = true;
    };
  }, [period]);

  const productOf = (id: string) => (id in picked ? picked[id] : links[id]?.product_ids?.[0] ?? null);

  const save = async () => {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const next = { ...links };
      for (const [id, pid] of Object.entries(picked)) {
        const complementary = links[id]?.complementary_product_ids || [];
        const body = { meta_campaign_id: id, product_ids: pid ? [pid] : [], complementary_product_ids: complementary };
        await sendJson('/api/meta/campaign-product-links', 'PUT', body);
        next[id] = { product_ids: body.product_ids, complementary_product_ids: complementary };
      }
      if (dirtyChannels) await saveSettings({ campaign_channels: channels });
      setLinks(next);
      setPicked({});
      setDirtyChannels(false);
      setMsg('Campañas guardadas.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const total = (campaigns || []).reduce((s, c) => s + c.spend, 0);
  const unassigned = (campaigns || []).filter((c) => !productOf(c.id)).reduce((s, c) => s + c.spend, 0);
  const dirty = dirtyChannels || Object.keys(picked).length > 0;

  return (
    <Page>
      <Bar
        right={
          canEdit ? (
            <button type="button" style={buttonSt(true)} disabled={busy || !dirty} onClick={() => void save()}>
              {busy ? 'Guardando…' : 'Guardar cambios'}
            </button>
          ) : null
        }
      >
        <select style={smallInput} value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Rango de tiempo">
          <option value="7d">Rango de tiempo: últimos 7 días</option>
          <option value="14d">Rango de tiempo: últimos 14 días</option>
          <option value="30d">Rango de tiempo: últimos 30 días</option>
        </select>
      </Bar>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      <Grid>
        <Stat label="Gasto de Meta" value={fmt.money(total)} />
        <Stat label="Sin producto asignado" value={fmt.money(unassigned)} tone={unassigned > 0 ? 'bad' : null} hint={unassigned > 0 ? 'No entra en la rentabilidad por producto' : undefined} />
      </Grid>
      <Card title="Canal y producto de cada campaña">
        {!campaigns ? (
          <p>Cargando campañas…</p>
        ) : (
          <Table
            empty="No hay campañas con datos en este rango."
            head={['Campaña', 'Gasto', 'Canal', 'Producto']}
            rows={campaigns.map((c) => {
              const extra = (links[c.id]?.product_ids.length || 0) - 1;
              return [
                c.name,
                fmt.money(c.spend),
                <select
                  style={smallInput}
                  disabled={!canEdit}
                  value={channels[c.id] || ''}
                  aria-label={`Canal de ${c.name}`}
                  onChange={(e) => {
                    const next = { ...channels };
                    if (e.target.value) next[c.id] = e.target.value as Channel;
                    else delete next[c.id];
                    setChannels(next);
                    setDirtyChannels(true);
                  }}
                >
                  <option value="">Sin definir</option>
                  <option value="shopify">Shopify</option>
                  <option value="poscake">POSCake</option>
                </select>,
                <span>
                  <select
                    style={{ ...smallInput, maxWidth: 280 }}
                    disabled={!canEdit || !products.length}
                    value={productOf(c.id) ?? ''}
                    aria-label={`Producto de ${c.name}`}
                    onChange={(e) => setPicked({ ...picked, [c.id]: e.target.value ? Number(e.target.value) : null })}
                  >
                    <option value="">{products.length ? 'Sin asignar' : 'Conecta Shopify'}</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                  {extra > 0 && !(c.id in picked) ? <span style={{ fontSize: 12, marginLeft: 6 }}>+{extra} más</span> : null}
                </span>,
              ];
            })}
          />
        )}
      </Card>
    </Page>
  );
}

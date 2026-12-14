import { useEffect, useState } from 'react';
import { loadComplement } from '../fisico/data';
import { buildActuals, withOfficial, type Actuals } from './actuals';
import {
  getJson,
  loadCampaignSpend,
  loadCostings,
  loadSettings,
  loadShopifyOrders,
  loadShopifyProducts,
  loadStoreOrders,
  type Rules,
} from './api';
import type { ActiveCosting } from './avance';
import { fromDropi, fromPancake, fromShopify } from './pedidos';

export type LoadedActuals = Actuals & { costings: ActiveCosting[]; rules: Rules; warnings: string[] };

type Links = { linkDetails?: Record<string, { product_ids: number[] }> };

/** Lo real de un rango. Si una fuente falla, las demás se calculan igual y se avisa. */
export function useActuals(from: string, to: string) {
  const [loaded, setLoaded] = useState<{ key: string; data: LoadedActuals | null; error: string } | null>(null);
  const key = `${from}_${to}`;

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const warnings: string[] = [];
      const soft = <T>(p: Promise<T>, fallback: T) =>
        p.catch((e: Error) => {
          warnings.push(e.message);
          return fallback;
        });
      const [all, settings, complement, shop, store, spend, links, products] = await Promise.all([
        loadCostings(),
        loadSettings(),
        soft(loadComplement(), { products: [] } as unknown as Awaited<ReturnType<typeof loadComplement>>),
        soft(loadShopifyOrders(from, to), { connected: false, orders: [] }),
        soft(loadStoreOrders(from, to), { dropi: { connected: false, orders: [] }, poscake: { connected: false, orders: [] } }),
        soft(loadCampaignSpend(from, to), { connected: false, rows: [], errors: [] }),
        soft(getJson<Links>('/api/meta/campaign-product-links'), {} as Links),
        loadShopifyProducts(),
      ]);
      if (!spend.connected) warnings.push('No hay datos de Meta: la publicidad está en cero.');
      warnings.push(...spend.errors);
      const costings = withOfficial(
        all.filter((c) => c.active),
        complement.products.map((p) => ({ name: p.name, cost: p.unit_cost, freight: p.avg_freight })),
      );
      const titles = new Map(products.map((p) => [p.id, p.title]));
      const campaignProducts = Object.fromEntries(
        Object.entries(links.linkDetails || {}).map(([id, l]) => [id, l.product_ids.map((pid) => titles.get(pid) || '').filter(Boolean)]),
      );
      const actuals = buildActuals({
        shopify: shop.orders.map(fromShopify),
        poscake: store.poscake.orders.map(fromPancake),
        dropi: store.dropi.orders.map(fromDropi),
        until: to,
        costings,
        campaigns: spend.rows,
        channels: settings.campaign_channels,
        campaignProducts,
      });
      return { ...actuals, costings, rules: settings.rules, warnings };
    };
    run()
      .then((data) => {
        if (!cancelled) setLoaded({ key: `${from}_${to}`, data, error: '' });
      })
      .catch((e: Error) => {
        if (!cancelled) setLoaded({ key: `${from}_${to}`, data: null, error: e.message });
      });
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const current = loaded?.key === key ? loaded : null;
  return { data: current?.data || null, error: current?.error || '' };
}

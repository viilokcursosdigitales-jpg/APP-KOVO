import { useEffect, useState } from 'react';
import { loadComplement } from '../fisico/data';
import { dateKey, today } from '../utils/dateRange';
import { withOfficial } from './actuals';
import { emptyResult, planResult, realResult, type Lines, type RealResult } from './analisis';
import { getJson, loadBudget, loadCampaignSpend, loadCostings, loadPlan, loadShipments, loadShopifyProducts } from './api';
import { assignSpend, findCosting, type ActiveCosting } from './avance';
import { monthTotal } from './meses';
import { fromDropi } from './pedidos';

export type Analysis = {
  real: RealResult;
  /** null si ningún mes del periodo tiene plan aprobado. */
  planned: Lines | null;
  plannedMonths: number;
  fixedBudget: number;
  fixedReal: number;
  /** Meses sin gasto real escrito: ahí se usa el presupuesto. */
  monthsUsingBudget: number;
  costings: ActiveCosting[];
  connected: boolean;
  warnings: string[];
};

type Links = { linkDetails?: Record<string, { product_ids: number[] }> };

/** months: meses seguidos del mismo año, «YYYY-MM». */
export function useAnalysis(months: string[]) {
  const key = months.join(',');
  const [loaded, setLoaded] = useState<{ key: string; data: Analysis | null; error: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const list = key.split(',');
    const run = async (): Promise<Analysis> => {
      const warnings: string[] = [];
      const soft = <T>(p: Promise<T>, fallback: T) =>
        p.catch((e: Error) => {
          warnings.push(e.message);
          return fallback;
        });
      const since = `${list[0]}-01`;
      const [y, m] = list[list.length - 1].split('-').map(Number);
      const end = dateKey(new Date(y, m, 0));
      const now = dateKey(today());
      const until = end > now ? now : end;
      const future = since > until;
      const [all, complement, shipments, spend, links, products, plans, budget] = await Promise.all([
        loadCostings(),
        soft(loadComplement(), { products: [] } as unknown as Awaited<ReturnType<typeof loadComplement>>),
        future ? Promise.resolve({ connected: true, orders: [] }) : loadShipments(since, until),
        future ? Promise.resolve({ connected: true, rows: [], errors: [] }) : soft(loadCampaignSpend(since, until), { connected: false, rows: [], errors: [] }),
        soft(getJson<Links>('/api/meta/campaign-product-links'), {} as Links),
        loadShopifyProducts(),
        Promise.all(list.map(loadPlan)),
        loadBudget(y),
      ]);
      if (!spend.connected) warnings.push('No hay datos de Meta: la publicidad está en cero.');
      warnings.push(...spend.errors);
      const costings = all.filter((c) => c.active);
      // Lo real usa el costo y el flete oficiales de «Costos y fletes»; el plan, lo que dice cada costeo.
      const official = withOfficial(
        costings,
        complement.products.map((p) => ({ name: p.name, cost: p.unit_cost, freight: p.avg_freight })),
      );
      const titles = new Map(products.map((p) => [p.id, p.title]));
      const byCampaign = links.linkDetails || {};
      const assigned = assignSpend(spend.rows, {}, (id) =>
        (byCampaign[id]?.product_ids || [])
          .map((pid) => titles.get(pid) || '')
          .filter(Boolean)
          .map((name) => findCosting(name, official)?.product_name || name),
      );
      const real = realResult(shipments.orders.map(fromDropi), official, assigned);

      const approved = plans.filter((p) => p.approved_at);
      const planned = approved.length
        ? approved.reduce((sum, p) => {
            const r = planResult(p.items, costings);
            for (const k of Object.keys(sum) as (keyof Lines)[]) sum[k] += r[k];
            return sum;
          }, emptyResult())
        : null;

      let fixedBudget = 0;
      let fixedReal = 0;
      let monthsUsingBudget = 0;
      for (const month of list) {
        const i = Number(month.slice(5)) - 1;
        const b = monthTotal(budget, i, 'budget');
        const a = monthTotal(budget, i, 'actual');
        fixedBudget += b;
        fixedReal += a || b;
        if (!a && b) monthsUsingBudget += 1;
      }
      return { real, planned, plannedMonths: approved.length, fixedBudget, fixedReal, monthsUsingBudget, costings, connected: shipments.connected, warnings };
    };
    run()
      .then((data) => {
        if (!cancelled) setLoaded({ key, data, error: '' });
      })
      .catch((e: Error) => {
        if (!cancelled) setLoaded({ key, data: null, error: e.message });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const current = loaded?.key === key ? loaded : null;
  return { data: current?.data || null, error: current?.error || '' };
}

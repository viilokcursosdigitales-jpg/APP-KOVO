/** Lectura y guardado para «Control de gestión». */
import { apiFetch } from '../auth/api';
import { sendJson } from '../fisico/data';
import type { CostLine, Rates } from './costeo';
import type { DropiRowApi, PancakeRow, ShopifyOrder } from './pedidos';

export type Costing = {
  id: number;
  product_key: string;
  product_name: string;
  label: string;
  price: number;
  lines: CostLine[];
  rates: Rates;
  active: boolean;
  created_at: string;
};

export type Rules = {
  share_ant_pct: number;
  reemb_ant_pct: number;
  dev_cod_pct: number;
  min_margin_pct: number;
  min_orders: number;
};
export type Channel = 'shopify' | 'poscake';
export type Settings = { rules: Rules; campaign_channels: Record<string, Channel> };

export async function getJson<T>(path: string, fallback = 'No se pudieron leer los datos'): Promise<T> {
  const r = await apiFetch(path);
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || fallback);
  return j;
}

export const loadCostings = () => getJson<{ costings: Costing[] }>('/api/control-gestion/costeos').then((j) => j.costings);
export const saveCosting = (body: Omit<Costing, 'id' | 'active' | 'created_at'>) =>
  sendJson<{ costings: Costing[] }>('/api/control-gestion/costeos', 'POST', body).then((j) => j.costings);
export const activateCosting = (id: number) =>
  sendJson<{ costings: Costing[] }>(`/api/control-gestion/costeos/${id}/vigente`, 'PUT', {}).then((j) => j.costings);
export const deleteCosting = (id: number) =>
  sendJson<{ costings: Costing[] }>(`/api/control-gestion/costeos/${id}`, 'DELETE').then((j) => j.costings);

export const loadSettings = () => getJson<Settings>('/api/control-gestion/ajustes');
export const saveSettings = (body: Partial<Settings>) => sendJson<Settings>('/api/control-gestion/ajustes', 'PUT', body);

export type OrdersResponse = {
  dropi: { connected: boolean; orders: DropiRowApi[] };
  poscake: { connected: boolean; orders: PancakeRow[] };
};
export const loadStoreOrders = (since: string, until: string) =>
  getJson<OrdersResponse>(`/api/control-gestion/pedidos?since=${since}&until=${until}`, 'No se pudieron leer los pedidos');

export async function loadShopifyOrders(since: string, until: string): Promise<{ connected: boolean; orders: ShopifyOrder[] }> {
  const r = await apiFetch(`/api/shopify/orders?date_from=${since}&date_to=${until}&purpose=productos_top`);
  const j = (await r.json().catch(() => ({}))) as { orders?: ShopifyOrder[]; error?: string; code?: string };
  if (j.code === 'not_connected') return { connected: false, orders: [] };
  if (!r.ok) throw new Error(j.error || 'No se pudieron leer los pedidos de Shopify');
  return { connected: true, orders: j.orders || [] };
}

export type ShopifyProduct = { id: number; title: string };
/** Sin Shopify conectado devuelve una lista vacía. */
export const loadShopifyProducts = () =>
  getJson<{ products?: ShopifyProduct[] }>('/api/shopify/products')
    .then((j) => j.products || [])
    .catch(() => [] as ShopifyProduct[]);

export type BudgetLine = { name: string; budget: number[]; actual: number[] };
export const loadBudget = (year: number) => getJson<{ year: number; lines: BudgetLine[] }>(`/api/control-gestion/gastos?year=${year}`).then((j) => j.lines);
export const saveBudget = (year: number, lines: BudgetLine[]) =>
  sendJson<{ lines: BudgetLine[] }>('/api/control-gestion/gastos', 'PUT', { year, lines }).then((j) => j.lines);

export const loadShipments = (since: string, until: string) =>
  getJson<{ connected: boolean; orders: DropiRowApi[] }>(
    `/api/control-gestion/envios?since=${since}&until=${until}`,
    'No se pudieron leer los envíos de Dropi',
  );

export type PlanItem = { product_key: string; product_name: string; orders: number };
export type Plan = { month: string; saved: boolean; ebitda_goal: number; items: PlanItem[]; approved_at: string | null };
export const loadPlan = (month: string) => getJson<Plan>(`/api/control-gestion/plan?month=${month}`);
export const savePlan = (body: { month: string; ebitda_goal: number; items: PlanItem[] }) =>
  sendJson<Plan>('/api/control-gestion/plan', 'PUT', body);

export type SpendRow = { campaign_id: string; date: string; spend: number };
export const loadCampaignSpend = (since: string, until: string) =>
  getJson<{ connected: boolean; rows: SpendRow[]; errors: string[] }>(
    `/api/control-gestion/publicidad?since=${since}&until=${until}`,
    'No se pudo leer el gasto de Meta',
  );

/** Une pedidos, publicidad y costeos de un rango. Sin React para poder probarlo. */
import {
  assignSpend,
  findCosting,
  norm,
  orderMargin,
  type ActiveCosting,
  type CampaignSpend,
  type Channel,
  type OrderMargin,
  type Spend,
} from './avance';
import { dropiStatusTone } from './status';
import { duplicates, matchDropi, type OrderRow } from './pedidos';

/** Costo y flete oficiales (se fijan desde «Costeo de productos»); mandan sobre los escritos en el costeo. */
export type Official = { name: string; cost: number | null; freight: number | null };

export function withOfficial(costings: ActiveCosting[], official: Official[]): ActiveCosting[] {
  const byName = new Map(official.map((o) => [norm(o.name), o]));
  return costings.map((c) => {
    const o = byName.get(norm(c.product_name));
    if (!o) return c;
    let lines = c.lines;
    if (o.cost != null && o.cost > 0) lines = [...lines.filter((l) => l.group !== 'producto'), { name: 'Costo oficial', group: 'producto', value: o.cost }];
    if (o.freight != null && o.freight > 0) lines = [...lines.filter((l) => l.group !== 'envio'), { name: 'Flete oficial', group: 'envio', value: o.freight }];
    return { ...c, lines };
  });
}

export type Sold = OrderMargin & { channel: Channel; date: string; total: number };

export type Actuals = {
  sold: Sold[];
  /** Despachados cuyos productos no tienen costeo: no entran en el margen. */
  uncosted: { channel: Channel; products: string }[];
  spend: Spend[];
  dropi: OrderRow[];
};

export function buildActuals(input: {
  shopify: OrderRow[];
  poscake: OrderRow[];
  dropi: OrderRow[];
  until: string;
  costings: ActiveCosting[];
  campaigns: CampaignSpend[];
  channels: Record<string, Channel>;
  /** Nombres de los productos vinculados a cada campaña. */
  campaignProducts: Record<string, string[]>;
}): Actuals {
  const { shopify, poscake, dropi, until, costings } = input;
  const match = matchDropi([...poscake, ...shopify], dropi);
  const repeated = new Set(duplicates(shopify, poscake));
  const sent = (r: OrderRow) => {
    const env = match.get(`${r.source}:${r.id}`);
    const tone = env ? dropiStatusTone(env.status) : null;
    if (r.canceled || tone === 'cancelado') return false;
    return r.dispatched || (tone !== null && tone !== 'pendiente');
  };
  const sold: Sold[] = [];
  const uncosted: Actuals['uncosted'] = [];
  for (const r of [...shopify, ...poscake.filter((p) => !repeated.has(p))]) {
    if (!sent(r)) continue;
    const channel = r.source as Channel;
    const m = orderMargin(r, costings);
    if (m) sold.push({ ...m, channel, date: r.created.slice(0, 10), total: r.total });
    else uncosted.push({ channel, products: r.products || 'Sin producto' });
  }
  const spend = assignSpend(input.campaigns, input.channels, (id) =>
    (input.campaignProducts[id] || []).map((name) => findCosting(name, costings)?.product_name || name),
  );
  return { sold, uncosted, spend, dropi: dropi.filter((r) => r.created.slice(0, 10) <= until) };
}

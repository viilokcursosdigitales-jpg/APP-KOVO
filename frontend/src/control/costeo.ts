/** Cálculo del costeo por pedido despachado. Sin dependencias para poder probarlo. */

export const COST_GROUPS = [
  { id: 'producto', label: 'Producto' },
  { id: 'envio', label: 'Envío' },
  { id: 'devolucion', label: 'Envío si devuelven' },
  { id: 'publicidad', label: 'Publicidad' },
] as const;

export type CostGroup = (typeof COST_GROUPS)[number]['id'];
export type CostLine = { name: string; group: CostGroup; value: number };
export type Rates = {
  share_ant_pct: number;
  reemb_ant_pct: number;
  dev_cod_pct: number;
  fee_ant_pct: number;
  fee_cod_pct: number;
  min_margin_pct: number;
};

export type PerOrder = {
  venta: number;
  producto: number;
  envio: number;
  publicidad: number;
  comision: number;
  queda: number;
};

/** Ejemplo de partida: cada negocio cambia nombres, agrega o quita. */
export const EXAMPLE_LINES: CostLine[] = [
  { name: 'Mercancía', group: 'producto', value: 0 },
  { name: 'Flete internacional y seguro', group: 'producto', value: 0 },
  { name: 'Aranceles y tributos', group: 'producto', value: 0 },
  { name: 'Empaque', group: 'producto', value: 0 },
  { name: 'Muestras e imprevistos', group: 'producto', value: 0 },
  { name: 'Flete al cliente', group: 'envio', value: 0 },
  { name: 'Flete si devuelven (ida y vuelta)', group: 'devolucion', value: 0 },
  { name: 'Publicidad por pedido', group: 'publicidad', value: 0 },
];

export function sumGroup(lines: CostLine[], group: CostGroup): number {
  return lines.reduce((s, l) => (l.group === group ? s + (Number.isFinite(l.value) ? l.value : 0) : s), 0);
}

export function costing(price: number, lines: CostLine[], rates: Rates) {
  const producto = sumGroup(lines, 'producto');
  const flete = sumGroup(lines, 'envio');
  const vuelta = sumGroup(lines, 'devolucion');
  const publicidad = sumGroup(lines, 'publicidad');

  // Anticipado: ya está pagado; solo se restan reembolsos y garantías.
  const ant: PerOrder = {
    venta: price * (1 - rates.reemb_ant_pct / 100),
    producto,
    envio: flete,
    publicidad,
    comision: price * (rates.fee_ant_pct / 100),
    queda: 0,
  };
  // Contra entrega: lo devuelto no se cobra ni gasta producto, pero paga el flete de ida y vuelta.
  const d = rates.dev_cod_pct / 100;
  const cod: PerOrder = {
    venta: price * (1 - d),
    producto: producto * (1 - d),
    envio: flete * (1 - d) + vuelta * d,
    publicidad,
    comision: price * (1 - d) * (rates.fee_cod_pct / 100),
    queda: 0,
  };
  for (const x of [ant, cod]) x.queda = x.venta - x.producto - x.envio - x.publicidad - x.comision;

  const share = rates.share_ant_pct / 100;
  const promedio = share * ant.queda + (1 - share) * cod.queda;
  const sinPublicidad = promedio + publicidad;
  return {
    costoProducto: producto,
    ant,
    cod,
    promedio,
    margen: price > 0 ? (promedio / price) * 100 : 0,
    publicidadMaxima: sinPublicidad - price * (rates.min_margin_pct / 100),
    publicidadTope: sinPublicidad,
  };
}

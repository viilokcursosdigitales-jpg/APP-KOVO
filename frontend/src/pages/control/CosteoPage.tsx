import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import {
  activateCosting,
  deleteCosting,
  loadCostings,
  loadSettings,
  loadShopifyProducts,
  saveCosting,
  type Costing,
} from '../../control/api';
import { COST_GROUPS, EXAMPLE_LINES, costing, type CostGroup, type Rates } from '../../control/costeo';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page, Table } from '../../control/ui';
import { ds } from '../../design-system/ds';
import RealCard from './RealCard';
import { loadComplement, loadFinanceConfig, parseAmount, sendJson } from '../../fisico/data';
import { buttonSt, useFmt } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';

type Product = { key: string; name: string; cost: number | null; freight: number | null };
type Line = { name: string; group: CostGroup; value: string };

const NEW_PRODUCT = '__nuevo__';
const toNum = (s: string) => {
  const v = parseAmount(s || '0');
  return Number.isFinite(v) ? v : 0;
};
const monthLabel = () => {
  const s = new Date().toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const emptyLines = (): Line[] => EXAMPLE_LINES.map((l) => ({ name: l.name, group: l.group, value: '' }));

const RATE_FIELDS: [keyof Rates, string][] = [
  ['share_ant_pct', 'Pedidos con pago anticipado (%)'],
  ['reemb_ant_pct', 'Reembolsos y garantías (%)'],
  ['dev_cod_pct', 'Devolución contra entrega (%)'],
  ['fee_ant_pct', 'Comisión de la pasarela (%)'],
  ['fee_cod_pct', 'Comisión de recaudo (%)'],
  ['min_margin_pct', 'Margen mínimo que quieres (%)'],
];

export default function CosteoPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();

  const [products, setProducts] = useState<Product[]>([]);
  const [costings, setCostings] = useState<Costing[]>([]);
  const [defaults, setDefaults] = useState<Rates | null>(null);
  const [productKey, setProductKey] = useState('');
  const [newName, setNewName] = useState('');
  const [label, setLabel] = useState(monthLabel);
  const [price, setPrice] = useState('');
  const [lines, setLines] = useState<Line[]>(emptyLines);
  const [rates, setRates] = useState<Record<keyof Rates, string> | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const asText = (r: Rates) => Object.fromEntries(RATE_FIELDS.map(([k]) => [k, String(r[k] ?? 0).replace('.', ',')])) as Record<keyof Rates, string>;

  useEffect(() => {
    Promise.all([
      loadCostings(),
      loadSettings(),
      loadFinanceConfig(),
      loadComplement().catch(() => ({ products: [] })),
      loadShopifyProducts(),
    ])
      .then(([saved, settings, finance, dropi, shopify]) => {
        const list: Product[] = dropi.products.map((p) => ({ key: p.key, name: p.name, cost: p.unit_cost, freight: p.avg_freight }));
        const names = new Set(list.map((p) => p.name.trim().toLowerCase()));
        for (const s of shopify) if (!names.has(s.title.trim().toLowerCase())) list.push({ key: `sh:${s.id}`, name: s.title, cost: null, freight: null });
        for (const c of saved) if (!list.some((p) => p.key === c.product_key)) list.push({ key: c.product_key, name: c.product_name, cost: null, freight: null });
        setProducts(list);
        setCostings(saved);
        const d: Rates = {
          share_ant_pct: settings.rules.share_ant_pct,
          reemb_ant_pct: settings.rules.reemb_ant_pct,
          dev_cod_pct: settings.rules.dev_cod_pct,
          min_margin_pct: settings.rules.min_margin_pct,
          fee_ant_pct: finance.settings.gateway_pct,
          fee_cod_pct: finance.settings.cod_collection_pct,
        };
        setDefaults(d);
        setRates(asText(d));
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  const loadVersion = (c: Costing) => {
    setLabel(c.label);
    setPrice(String(c.price));
    setLines(c.lines.map((l) => ({ name: l.name, group: l.group, value: String(l.value) })));
    setRates(asText(c.rates));
  };

  const pickProduct = (key: string) => {
    setProductKey(key);
    setMsg('');
    setErr('');
    const current = costings.find((c) => c.product_key === key && c.active);
    if (current) return loadVersion(current);
    // Sin costeo guardado: el ejemplo, con el costo y el flete que ya estén registrados.
    const p = products.find((x) => x.key === key);
    const next = emptyLines();
    if (p?.cost != null) next[0].value = String(p.cost);
    const envio = next.find((l) => l.group === 'envio');
    if (envio && p?.freight != null) envio.value = String(p.freight);
    setLines(next);
    setPrice('');
    setLabel(monthLabel());
    if (defaults) setRates(asText(defaults));
  };

  const numRates = useMemo(
    () => (rates ? (Object.fromEntries(RATE_FIELDS.map(([k]) => [k, toNum(rates[k])])) as unknown as Rates) : null),
    [rates],
  );
  const numLines = lines.map((l) => ({ name: l.name, group: l.group, value: toNum(l.value) }));
  const priceNum = toNum(price);
  const result = numRates ? costing(priceNum, numLines, numRates) : null;
  const productName = productKey === NEW_PRODUCT ? newName.trim() : products.find((p) => p.key === productKey)?.name || '';
  const realKey = productKey === NEW_PRODUCT ? `n:${newName.trim().toLowerCase()}` : productKey;
  const current = costings.find((c) => c.product_key === realKey && c.active);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await action();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const edit = (c: Costing) => {
    setProductKey(c.product_key);
    loadVersion(c);
    setShowAll(false);
    setErr('');
    setMsg(`Estás editando «${c.label}» de ${c.product_name}. Guarda para actualizarlo; si cambias el nombre de la versión, se guarda aparte.`);
  };

  const save = () =>
    run(async () => {
      if (!numRates) return;
      if (!productName) throw new Error('Elige un producto antes de guardar el costeo.');
      setCostings(
        await saveCosting({
          product_key: realKey,
          product_name: productName,
          label: label.trim(),
          price: priceNum,
          lines: numLines.filter((l) => l.name.trim()),
          rates: numRates,
        }),
      );
      if (productKey === NEW_PRODUCT) {
        setProducts((list) => (list.some((x) => x.key === realKey) ? list : [...list, { key: realKey, name: productName, cost: null, freight: null }]));
        setProductKey(realKey);
      }
      setMsg(`Costeo de ${productName} guardado. Lo encuentras en «Ver costeos».`);
    });

  const applyOfficialCost = () =>
    run(async () => {
      const envio = numLines.filter((l) => l.group === 'envio').reduce((s, l) => s + l.value, 0);
      await sendJson('/api/fisico/logistica/complementario', 'PUT', {
        key: realKey,
        name: productName,
        unit_cost: result?.costoProducto ?? 0,
        avg_freight: envio,
      });
      setMsg('Listo: desde hoy ese es el costo y flete oficial de este producto.');
    });

  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const money = (v: number) => fmt.money(Math.round(v));
  // Los productos de Dropi usan claves «id:» o «n:»; solo a esos se les puede fijar el costo oficial.
  const isDropiKey = /^(id|n):/.test(realKey);

  return (
    <Page>
      <Bar
        right={
          <>
            <button type="button" style={buttonSt(false)} aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Ocultar costeos' : `Ver costeos (${costings.length})`}
            </button>
            {canEdit ? (
              <button type="button" style={buttonSt(true)} disabled={busy} onClick={() => void save()}>
                {busy ? 'Guardando…' : 'Guardar costeo'}
              </button>
            ) : null}
          </>
        }
      >
        <select style={{ ...smallInput, maxWidth: 320 }} value={productKey} onChange={(e) => pickProduct(e.target.value)} aria-label="Producto">
          <option value="">Elige un producto…</option>
          <option value={NEW_PRODUCT}>+ Escribir un producto nuevo</option>
          {products.map((p) => (
            <option key={p.key} value={p.key}>
              {p.name}
            </option>
          ))}
        </select>
        {productKey === NEW_PRODUCT ? (
          <input style={smallInput} placeholder="Nombre del producto" value={newName} onChange={(e) => setNewName(e.target.value)} />
        ) : null}
        <label style={{ fontSize: 13 }}>
          Precio de venta{' '}
          <input style={{ ...smallInput, width: 120 }} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label style={{ fontSize: 13 }}>
          Versión <input style={{ ...smallInput, width: 170 }} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
      </Bar>

      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}

      {showAll ? (
        <Card title="Costeos guardados">
          <Table
            empty="Todavía no hay costeos guardados."
            head={['Producto', 'Versión', 'Guardado', 'Precio', 'Te queda', 'Uso', '']}
            rows={costings.map((c) => [
              c.product_name,
              c.label,
              fmt.date(c.created_at),
              money(c.price),
              money(costing(c.price, c.lines, c.rates).promedio),
              c.active ? <Pill tone="info">Vigente: se compara con lo real</Pill> : <Pill>Anterior</Pill>,
              <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" style={{ ...buttonSt(false), padding: '4px 10px' }} onClick={() => edit(c)}>
                  {canEdit ? 'Editar' : 'Abrir'}
                </button>
                {canEdit && !c.active ? (
                  <button type="button" style={{ ...buttonSt(false), padding: '4px 10px' }} disabled={busy} onClick={() => void run(async () => setCostings(await activateCosting(c.id)))}>
                    Usar esta
                  </button>
                ) : null}
                {canEdit ? (
                  <button
                    type="button"
                    style={{ ...buttonSt(false), padding: '4px 10px' }}
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`¿Borrar el costeo «${c.label}» de ${c.product_name}? No se puede deshacer.`)) void run(async () => setCostings(await deleteCosting(c.id)));
                    }}
                  >
                    Borrar
                  </button>
                ) : null}
              </span>,
            ])}
          />
        </Card>
      ) : null}

      <Card title="Estructura de costos (cambia los nombres, agrega o quita)">
        <Table
          head={['Concepto', 'Grupo', 'Valor por unidad', '']}
          rows={lines.map((l, i) => [
            <input style={{ ...smallInput, width: '100%', minWidth: 180 }} value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} aria-label="Concepto" />,
            <select style={smallInput} value={l.group} onChange={(e) => setLine(i, { group: e.target.value as CostGroup })} aria-label="Grupo">
              {COST_GROUPS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>,
            <input style={{ ...smallInput, width: 130 }} inputMode="decimal" value={l.value} onChange={(e) => setLine(i, { value: e.target.value })} aria-label={`Valor de ${l.name}`} />,
            <button type="button" style={{ ...buttonSt(false), padding: '4px 10px' }} onClick={() => setLines(lines.filter((_, k) => k !== i))} aria-label={`Quitar ${l.name}`}>
              ✕
            </button>,
          ])}
        />
        <Bar
          right={
            canEdit && isDropiKey && productName ? (
              <button type="button" style={buttonSt(false)} disabled={busy} onClick={() => void applyOfficialCost()}>
                Usar como costo y flete oficial
              </button>
            ) : null
          }
        >
          <button type="button" style={{ ...buttonSt(false), marginTop: 10 }} onClick={() => setLines([...lines, { name: '', group: 'producto', value: '' }])}>
            + Agregar concepto
          </button>
          <span style={{ fontSize: 13, marginTop: 10 }}>
            Costo del producto en bodega: <b>{money(result?.costoProducto ?? 0)}</b>
          </span>
        </Bar>
      </Card>

      {rates ? (
        <Card title="Porcentajes de este costeo">
          <Grid min={220}>
            {RATE_FIELDS.map(([k, text]) => (
              <label key={k} style={{ fontSize: 13 }}>
                <span style={{ display: 'block', marginBottom: 4, color: ds.textSecondary }}>{text}</span>
                <input style={{ ...smallInput, width: '100%' }} inputMode="decimal" value={rates[k]} onChange={(e) => setRates({ ...rates, [k]: e.target.value })} />
              </label>
            ))}
          </Grid>
        </Card>
      ) : null}

      {result && priceNum > 0 ? (
        <>
          <Card title="Lo que deja cada pedido despachado">
            <Table
              head={['Concepto', 'Anticipado', 'Contra entrega']}
              rows={[
                ['Venta esperada', money(result.ant.venta), money(result.cod.venta)],
                ['− Costo del producto', money(result.ant.producto), money(result.cod.producto)],
                ['− Envío', money(result.ant.envio), money(result.cod.envio)],
                ['− Publicidad', money(result.ant.publicidad), money(result.cod.publicidad)],
                ['− Comisión de cobro', money(result.ant.comision), money(result.cod.comision)],
                [<b>Te queda</b>, <b>{money(result.ant.queda)}</b>, <b>{money(result.cod.queda)}</b>],
              ]}
            />
          </Card>
          <Grid>
            <Stat label="Promedio por pedido" value={money(result.promedio)} hint={`Margen ${fmt.pct(result.margen)}`} tone={result.promedio < 0 ? 'bad' : null} />
            <Stat label="Publicidad máxima por pedido" value={money(result.publicidadMaxima)} hint={`Para dejar ${fmt.pct(numRates?.min_margin_pct)} de margen`} />
            <Stat label="Para no perder" value={money(result.publicidadTope)} hint="Tope de publicidad por pedido" />
          </Grid>
          <Card title="Simular precio">
            <Table
              head={['Precio', 'Te queda por pedido', 'Margen']}
              rows={[0.95, 1, 1.1].map((f) => {
                const p = Math.round((priceNum * f) / 1000) * 1000 || priceNum * f;
                const s = costing(p, numLines, numRates as Rates);
                return [money(p), money(s.promedio), fmt.pct(s.margen)];
              })}
            />
          </Card>
        </>
      ) : null}

      {current ? <RealCard key={current.id} saved={current} /> : null}

    </Page>
  );
}

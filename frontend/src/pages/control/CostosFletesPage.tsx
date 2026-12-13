import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page, Table } from '../../control/ui';
import { loadComplement, loadFinanceConfig, parseAmount, sendJson, type ComplementProduct } from '../../fisico/data';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';

type Draft = { cost: string; freight: string };

const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export default function CostosFletesPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const [products, setProducts] = useState<ComplementProduct[] | null>(null);
  const [returnPct, setReturnPct] = useState(100);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [from, setFrom] = useState(today);
  const [filter, setFilter] = useState('');
  const [newName, setNewName] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      Promise.all([loadComplement(), loadFinanceConfig()])
        .then(([c, f]) => {
          setProducts(c.products);
          setReturnPct(f.settings.return_freight_pct);
          setDrafts({});
        })
        .catch((e: Error) => setErr(e.message)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const addProduct = () => {
    const name = newName.trim();
    if (!name || !products) return;
    const key = `n:${name.toLowerCase()}`;
    if (!products.some((p) => p.key === key)) {
      setProducts([{ key, name, orders: 0, units: 0, delivered_units: 0, unit_cost: null, avg_freight: null, updated_at: null } as ComplementProduct, ...products]);
    }
    setNewName('');
  };

  const draftOf = (p: ComplementProduct): Draft =>
    drafts[p.key] ?? { cost: p.unit_cost == null ? '' : String(p.unit_cost), freight: p.avg_freight == null ? '' : String(p.avg_freight) };

  const save = async () => {
    if (!products) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      let n = 0;
      for (const p of products) {
        const d = drafts[p.key];
        if (!d) continue;
        const cost = d.cost.trim() ? parseAmount(d.cost) : null;
        const freight = d.freight.trim() ? parseAmount(d.freight) : null;
        if ([cost, freight].some((v) => v !== null && !Number.isFinite(v))) throw new Error(`Revisa los valores de «${p.name}»`);
        await sendJson('/api/fisico/logistica/complementario', 'PUT', { key: p.key, name: p.name, unit_cost: cost, avg_freight: freight, valid_from: from });
        n += 1;
      }
      await load();
      setMsg(`${n} ${n === 1 ? 'producto guardado' : 'productos guardados'}.`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const shown = (products || []).filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const changed = Object.keys(drafts).length;

  return (
    <Page>
      <Bar
        right={
          canEdit ? (
            <button type="button" style={buttonSt(true)} disabled={busy || !changed} onClick={() => void save()}>
              {busy ? 'Guardando…' : 'Guardar cambios'}
            </button>
          ) : null
        }
      >
        <input style={smallInput} placeholder="Buscar producto" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label style={{ fontSize: 13 }}>
          Los cambios valen desde <input type="date" style={smallInput} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        {canEdit ? (
          <>
            <input style={smallInput} placeholder="Producto que no aparece" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button type="button" style={buttonSt(false)} onClick={addProduct} disabled={!newName.trim()}>
              Agregar
            </button>
          </>
        ) : null}
      </Bar>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      <Card title="Costo por producto">
        {!products ? (
          <p>Cargando…</p>
        ) : (
          <Table
            empty="Todavía no hay productos. Agrega uno arriba."
            head={['Producto', 'Costo del producto', 'Flete de envío', 'Flete ida y vuelta si devuelven']}
            rows={shown.map((p) => {
              const d = draftOf(p);
              const freight = d.freight.trim() ? parseAmount(d.freight) : NaN;
              const set = (patch: Partial<Draft>) => setDrafts({ ...drafts, [p.key]: { ...d, ...patch } });
              return [
                p.name,
                <input style={{ ...smallInput, width: 130 }} inputMode="decimal" disabled={!canEdit} value={d.cost} onChange={(e) => set({ cost: e.target.value })} aria-label={`Costo de ${p.name}`} />,
                <input style={{ ...smallInput, width: 130 }} inputMode="decimal" disabled={!canEdit} value={d.freight} onChange={(e) => set({ freight: e.target.value })} aria-label={`Flete de ${p.name}`} />,
                Number.isFinite(freight) ? fmt.money(freight * (1 + returnPct / 100)) : '—',
              ];
            })}
          />
        )}
        <p style={{ margin: '10px 0 0', fontSize: 12, opacity: 0.75 }}>
          El costo incluye compra, importación, empaques, muestras e imprevistos. Si cambia, los pedidos anteriores a la fecha conservan el costo de antes.
        </p>
      </Card>
    </Page>
  );
}

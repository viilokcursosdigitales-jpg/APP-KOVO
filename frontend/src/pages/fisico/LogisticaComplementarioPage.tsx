import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { loadComplement, parseAmount, sendJson, type ComplementProduct } from '../../fisico/data';
import { buttonSt, card, inputSt, td, th, useFmt, type Fmt } from '../../fisico/format';
import { LinkButton, Notice, Pill } from '../../fisico/ui';

function Row({ p, fmt, canEdit, onSaved }: { p: ComplementProduct; fmt: Fmt; canEdit: boolean; onSaved: (msg: string) => void }) {
  const [cost, setCost] = useState(p.unit_cost == null ? '' : String(p.unit_cost));
  const [freight, setFreight] = useState(p.avg_freight == null ? '' : String(p.avg_freight));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const dirty = cost !== (p.unit_cost == null ? '' : String(p.unit_cost)) || freight !== (p.avg_freight == null ? '' : String(p.avg_freight));
  const missing = p.unit_cost == null;

  const save = async () => {
    setSaving(true);
    setErr('');
    try {
      await sendJson('/api/fisico/logistica/complementario', 'PUT', {
        key: p.key,
        name: p.name,
        unit_cost: cost.trim() ? parseAmount(cost) : null,
        avg_freight: freight.trim() ? parseAmount(freight) : null,
      });
      onSaved(`Guardado: ${p.name}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr>
      <td style={td}>
        <div style={{ fontWeight: 600 }}>{p.name}</div>
        <div style={{ fontSize: 12, color: ds.textMuted }}>
          {fmt.n(p.orders)} pedidos · {fmt.n(p.units)} unidades · {fmt.n(p.delivered_units)} entregadas
        </div>
        {err ? <div style={{ fontSize: 12, color: ds.dangerText }}>{err}</div> : null}
      </td>
      <td style={td}>{missing ? <Pill tone="warn">Falta costo</Pill> : <Pill tone="good">Completo</Pill>}</td>
      <td style={{ ...td, width: 160 }}>
        {canEdit ? (
          <input style={inputSt} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Costo unitario" aria-label={`Costo de ${p.name}`} />
        ) : (
          fmt.money(p.unit_cost)
        )}
      </td>
      <td style={{ ...td, width: 160 }}>
        {canEdit ? (
          <input style={inputSt} inputMode="decimal" value={freight} onChange={(e) => setFreight(e.target.value)} placeholder="Flete promedio" aria-label={`Flete de ${p.name}`} />
        ) : (
          fmt.money(p.avg_freight)
        )}
      </td>
      {canEdit ? (
        <td style={{ ...td, textAlign: 'right' }}>
          <button type="button" style={{ ...buttonSt(dirty), padding: '6px 12px', opacity: dirty ? 1 : 0.5 }} disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </td>
      ) : null}
    </tr>
  );
}

/** Complementario: los datos que la conexión con Dropi no trae (costo del producto y flete promedio). */
export default function LogisticaComplementarioPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const [data, setData] = useState<{ connected: boolean; days: number; products: ComplementProduct[] } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);

  const reload = useCallback(() => {
    loadComplement(180)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const products = data ? (onlyMissing ? data.products.filter((p) => p.unit_cost == null) : data.products) : [];
  const missing = data ? data.products.filter((p) => p.unit_cost == null).length : 0;

  return (
    <div>
      <PageHeader
        title="Complementario"
        subtitle="Completa a mano lo que la conexión no trae. Dropi no envía el costo del producto ni el flete promedio: escríbelos una vez y KOVO calcula tu utilidad."
        right={<LinkButton to="/logistica/tablero">← Tablero de logística</LinkButton>}
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      {!canEdit ? <Notice tone="info">Solo el dueño o un administrador puede cambiar los costos.</Notice> : null}
      {data && !data.connected ? (
        <Notice tone="warn">
          Dropi no está conectado. Conéctalo en Integraciones para ver aquí tus productos. <LinkButton to="/integraciones">Ir a Integraciones</LinkButton>
        </Notice>
      ) : null}

      {data && data.products.length ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '4px 0 12px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: ds.textSecondary }}>
            Productos de Dropi de los últimos {data.days} días: {fmt.n(data.products.length)} · {missing ? `${fmt.n(missing)} sin costo` : 'todos con costo'}
          </span>
          <label style={{ fontSize: 13, color: ds.textSecondary, display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Solo los que faltan
          </label>
        </div>
      ) : null}

      <section style={{ ...card, padding: 0, overflowX: 'auto' }}>
        {!data ? (
          <p style={{ padding: 18, margin: 0, color: ds.textSecondary, fontSize: 14 }}>Cargando productos…</p>
        ) : products.length === 0 ? (
          <p style={{ padding: 18, margin: 0, color: ds.textSecondary, fontSize: 14 }}>
            {data.products.length ? 'Todos los productos tienen su costo.' : 'Aún no hay productos de Dropi en los últimos 180 días.'}
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 680 }}>
            <thead>
              <tr>
                <th style={th}>Producto</th>
                <th style={th}>Estado</th>
                <th style={th}>Costo del producto ({fmt.currency})</th>
                <th style={th}>Flete promedio ({fmt.currency})</th>
                {canEdit ? <th style={th} /> : null}
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <Row
                  key={`${p.key}:${p.updated_at || ''}`}
                  p={p}
                  fmt={fmt}
                  canEdit={canEdit}
                  onSaved={(m) => {
                    setMsg(m);
                    reload();
                  }}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

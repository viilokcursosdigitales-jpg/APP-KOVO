import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { loadComplement, loadCostHistory, parseAmount, sendJson, ymd, type ComplementProduct, type CostVersion } from '../../fisico/data';
import { buttonSt, card, inputSt, td, th, useFmt, type Fmt } from '../../fisico/format';
import { LinkButton, Notice, Pill } from '../../fisico/ui';

const dmy = (d: string) => (d <= '1900-01-01' ? 'Desde siempre' : `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`);

type Mode = 'hoy' | 'fecha' | 'todo';

function Row({ p, fmt, canEdit, onSaved }: { p: ComplementProduct; fmt: Fmt; canEdit: boolean; onSaved: (msg: string) => void }) {
  const [cost, setCost] = useState(p.unit_cost == null ? '' : String(p.unit_cost));
  const [freight, setFreight] = useState(p.avg_freight == null ? '' : String(p.avg_freight));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [asking, setAsking] = useState(false);
  const [mode, setMode] = useState<Mode>('hoy');
  const [when, setWhen] = useState(ymd(new Date()));
  const [history, setHistory] = useState<CostVersion[] | null>(null);
  const [showHist, setShowHist] = useState(false);
  const dirty = cost !== (p.unit_cost == null ? '' : String(p.unit_cost)) || freight !== (p.avg_freight == null ? '' : String(p.avg_freight));
  const missing = p.unit_cost == null;
  const hadValues = p.unit_cost != null || p.avg_freight != null;
  const newCost = cost.trim() ? parseAmount(cost) : null;
  const newFreight = freight.trim() ? parseAmount(freight) : null;

  const refreshHistory = () => loadCostHistory(p.key).then(setHistory).catch((e: Error) => setErr(e.message));

  const doSave = async () => {
    setSaving(true);
    setErr('');
    try {
      await sendJson('/api/fisico/logistica/complementario', 'PUT', {
        key: p.key,
        name: p.name,
        unit_cost: newCost,
        avg_freight: newFreight,
        ...(hadValues && mode === 'todo' ? { apply_to: 'todo' } : {}),
        ...(hadValues && mode === 'fecha' ? { valid_from: when } : {}),
      });
      setAsking(false);
      onSaved(hadValues ? `Guardado con vigencia: ${p.name}` : `Guardado para todos los pedidos: ${p.name}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // Primer costo: vale para todo el historial y no hay nada que preguntar. Si ya había un costo, se pregunta desde cuándo vale.
  const onSave = () => {
    if (hadValues) {
      setMode('hoy');
      setAsking(true);
    } else void doSave();
  };

  const optBox = (m: Mode): React.CSSProperties => ({
    display: 'flex',
    gap: 10,
    alignItems: 'flex-start',
    border: `1px solid ${mode === m ? '#1d5bd8' : '#e5e7eb'}`,
    background: mode === m ? '#e8effd' : '#fff',
    borderRadius: 10,
    padding: '10px 12px',
    marginBottom: 8,
    cursor: 'pointer',
  });
  const when_ = mode === 'hoy' ? 'hoy' : dmy(when);
  const money = (v: number | null) => fmt.money(v);

  return (
    <>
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
        <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
          {canEdit ? (
            <button type="button" style={{ ...buttonSt(dirty), padding: '6px 12px', opacity: dirty ? 1 : 0.5 }} disabled={!dirty || saving} onClick={onSave}>
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          ) : null}{' '}
          {hadValues ? (
            <button
              type="button"
              style={{ ...buttonSt(false), padding: '6px 12px' }}
              onClick={() => {
                const next = !showHist;
                setShowHist(next);
                if (next) void refreshHistory();
              }}
            >
              Historial
            </button>
          ) : null}
        </td>
      </tr>
      {asking || showHist ? (
        <tr>
          <td colSpan={5} style={{ ...td, background: ds.bgSubtle }}>
            {asking ? (
              <div style={{ background: '#fff', border: '2px solid #1d5bd8', borderRadius: 12, padding: 14, maxWidth: 760 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>¿Desde cuándo vale el nuevo costo?</div>
                <div style={{ fontSize: 12.5, color: ds.textMuted, margin: '2px 0 10px' }}>
                  Costo {money(p.unit_cost)} → <b>{money(newCost)}</b> · flete {money(p.avg_freight)} → <b>{money(newFreight)}</b>
                </div>
                <label style={optBox('hoy')}>
                  <input type="radio" checked={mode === 'hoy'} onChange={() => setMode('hoy')} />
                  <span>
                    <b style={{ display: 'block', fontSize: 13.5 }}>Desde hoy</b>
                    <span style={{ fontSize: 12.5, color: ds.textMuted }}>Lo normal: el proveedor subió el precio. Los meses anteriores no cambian.</span>
                  </span>
                </label>
                <label style={optBox('fecha')}>
                  <input type="radio" checked={mode === 'fecha'} onChange={() => setMode('fecha')} />
                  <span>
                    <b style={{ display: 'block', fontSize: 13.5 }}>Desde otra fecha</b>
                    <span style={{ fontSize: 12.5, color: ds.textMuted }}>
                      Si el cambio ocurrió antes o va a ocurrir después.{' '}
                      <input type="date" value={when} onChange={(e) => { setWhen(e.target.value); setMode('fecha'); }} style={{ marginLeft: 6 }} />
                    </span>
                  </span>
                </label>
                <label style={optBox('todo')}>
                  <input type="radio" checked={mode === 'todo'} onChange={() => setMode('todo')} />
                  <span>
                    <b style={{ display: 'block', fontSize: 13.5 }}>Corregir todo el historial</b>
                    <span style={{ fontSize: 12.5, color: ds.textMuted }}>Si lo que tenías escrito estaba mal. Cambia también los meses cerrados.</span>
                  </span>
                </label>
                <div style={{ background: '#f3f6fd', borderRadius: 10, padding: '10px 12px', fontSize: 13, lineHeight: 1.6, margin: '10px 0' }}>
                  {mode === 'todo' ? (
                    <>
                      <b>Todos</b> los pedidos, incluso los de meses cerrados, pasarán a usar <b>{money(newCost)}</b> de costo y <b>{money(newFreight)}</b> de flete. Los informes de meses anteriores <b>cambian</b>.
                    </>
                  ) : (
                    <>
                      Los pedidos hechos <b>antes de {when_}</b> siguen con <b>{money(p.unit_cost)}</b> de costo y <b>{money(p.avg_freight)}</b> de flete.
                      <br />
                      Los pedidos <b>desde {when_}</b> usarán <b>{money(newCost)}</b> y <b>{money(newFreight)}</b>.
                    </>
                  )}
                </div>
                <button type="button" style={buttonSt(true)} disabled={saving || (mode === 'fecha' && !when)} onClick={() => void doSave()}>
                  {saving ? 'Guardando…' : 'Guardar con esta fecha'}
                </button>{' '}
                <button type="button" style={buttonSt(false)} onClick={() => setAsking(false)}>
                  Cancelar
                </button>
              </div>
            ) : null}
            {showHist ? (
              <div style={{ marginTop: asking ? 14 : 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Historial de costos</div>
                {!history ? (
                  <span style={{ fontSize: 13, color: ds.textMuted }}>Cargando…</span>
                ) : history.length === 0 ? (
                  <span style={{ fontSize: 13, color: ds.textMuted }}>Sin historial: el costo guardado vale para todos los pedidos.</span>
                ) : (
                  <div style={{ borderLeft: '3px solid #e5e7eb', marginLeft: 6, paddingLeft: 14 }}>
                    {history.map((h, i) => (
                      <div key={h.valid_from} style={{ padding: '3px 0', fontSize: 13 }}>
                        <b>{dmy(h.valid_from)}</b> · costo {money(h.unit_cost)} · flete {money(h.avg_freight)}{' '}
                        {i === 0 && h.valid_from <= ymd(new Date()) ? <Pill tone="good">vigente</Pill> : h.valid_from > ymd(new Date()) ? <Pill tone="info">programado</Pill> : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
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
        subtitle="Completa a mano lo que la conexión no trae. Dropi no envía el costo del producto ni el flete promedio: escríbelos una vez y KOVO calcula tu utilidad. Si cambias un costo ya guardado, KOVO te pregunta desde cuándo vale, para no alterar los meses anteriores."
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
                <th style={th} />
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

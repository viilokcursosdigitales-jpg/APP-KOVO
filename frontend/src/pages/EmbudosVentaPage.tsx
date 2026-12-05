import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch, clearApiGetCache, orgScopedKey } from '../auth/api';
import { getOrgCurrency, getOrgLocale } from '../utils/orgCurrency';
import './embudosVenta/embudosVenta.css';

/* ---------- Tipos de la API /api/embudos ---------- */

type Stage = { key: string; label: string; value: number | null; prev: number | null };
type CampaignRow = { id: string; name: string; funnel: string; auto: string; spend: number; values: number[] };
type Funnel = {
  id: string;
  kind: 'ads' | 'organic';
  channel: string;
  title: string;
  source: string;
  leadIndex: number | null;
  orderIndex: number;
  stages: Stage[];
  leak: { fromIndex: number; toIndex: number; fromLabel: string; toLabel: string; lostRate: number; lost: number } | null;
  spend: { cur: number; prev: number };
  revenue: { cur: number; prev: number };
  orderValue: { cur: number; prev: number };
  post: { pedidos: number; sinConfirmar: number; porDespachar?: number; cancelados: number; devueltos: number; enCamino: number; entregados: number };
  daily: { date: string; spend: number; values: (number | null)[] }[];
  heat: number[][];
  heatLabel: string;
  campaigns: CampaignRow[];
  campaignStageCount: number;
  notes: string[];
};
type EmbudosResponse = {
  range: { days: number; since: string; until: string; timezone: string };
  currency: string | null;
  sources: {
    meta: { connected: boolean; ok: boolean; error: string | null; campaigns: number };
    pancake: { connected: boolean; error: string | null; lastSyncAt: string | null };
    shopify: { connected: boolean; ok: boolean; error: string | null };
    dropi?: { connected: boolean; error: string | null; matched: number };
  };
  funnels: Funnel[];
  unassignedCampaigns: { id: string; name: string; funnel: string; auto: string; spend: number }[];
};
type Group = { name: string; ids: string[] };

/* ---------- Apariencia de cada embudo ---------- */

const LOOK: Record<string, { color: string; logo: string }> = {
  'meta-web': { color: '#0f9d8a', logo: 'M→S' },
  'meta-whatsapp': { color: '#1d5bd8', logo: 'M→W' },
  'meta-instagram': { color: '#c13584', logo: 'M→IG' },
  'meta-facebook': { color: '#1877f2', logo: 'M→FB' },
  'meta-tiktok': { color: '#111111', logo: 'M→TT' },
  'org-web': { color: '#7a5af8', logo: 'WEB' },
  'org-whatsapp': { color: '#2f8a12', logo: 'WA' },
  'org-instagram': { color: '#e1306c', logo: 'IG' },
  'org-facebook': { color: '#4267b2', logo: 'FB' },
  'org-tiktok': { color: '#333333', logo: 'TT' },
};
const look = (id: string) => LOOK[id] || { color: '#6b7280', logo: '•' };

const FUNNEL_LABEL: Record<string, string> = { web: 'Sitio web', mensajes: 'Mensajes', ninguno: 'Ninguno', otro: 'Sin clasificar' };
const LEAD_UNIT: Record<string, string> = { Conversaciones: 'conversación', 'Visitas a la página': 'visita', Compras: 'compra' };
const DAYS_ES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/* ---------- Formatos ---------- */

function useFormat(currency: string | null) {
  return useMemo(() => {
    const locale = getOrgLocale();
    const cur = currency || getOrgCurrency();
    const nf = new Intl.NumberFormat(locale);
    let mf: Intl.NumberFormat;
    try {
      mf = new Intl.NumberFormat(locale, { style: 'currency', currency: cur, maximumFractionDigits: 0 });
    } catch {
      mf = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    }
    const n = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : nf.format(Math.round(v)));
    const money = (v: number | null | undefined) => {
      if (v == null || !Number.isFinite(v)) return '—';
      if (Math.abs(v) >= 1e6) {
        try {
          return new Intl.NumberFormat(locale, { style: 'currency', currency: cur, notation: 'compact', maximumFractionDigits: 1 }).format(v);
        } catch {
          return mf.format(v);
        }
      }
      return mf.format(v);
    };
    const pct = (a: number | null | undefined, b: number | null | undefined, d = 1) =>
      a == null || !b ? '—' : `${((a / b) * 100).toLocaleString(locale, { maximumFractionDigits: d })} %`;
    const date = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return { n, money, pct, date };
  }, [currency]);
}

const div = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null || !b ? null : a / b);
/** Costo por unidad: sin inversión no hay costo (se muestra «—», no $ 0). */
const cost = (spend: number | null | undefined, n: number | null | undefined) => (!spend || !n ? null : spend / n);

function Delta({ cur, prev, inverse }: { cur: number | null; prev: number | null; inverse?: boolean }) {
  if (cur == null || prev == null || !prev) return null;
  const x = ((cur - prev) / Math.abs(prev)) * 100;
  if (!Number.isFinite(x)) return null;
  if (Math.abs(x) < 0.5) return <em style={{ color: 'var(--e-mut)' }}>= igual que el periodo anterior</em>;
  const good = inverse ? x < 0 : x > 0;
  return (
    <em className={good ? 'up' : 'down'}>
      {x > 0 ? '▲' : '▼'} {Math.abs(x).toFixed(0)} % vs periodo anterior
    </em>
  );
}

/* ---------- Totales comunes de un embudo ---------- */

function totals(f: Funnel) {
  const last = f.stages.length - 1;
  const leadIdx = f.leadIndex ?? f.orderIndex;
  const v = (i: number, w: 'value' | 'prev') => (f.stages[i] ? f.stages[i][w] : null);
  const mk = (w: 'value' | 'prev', spend: number, rev: number) => ({
    lead: v(leadIdx, w),
    ord: v(f.orderIndex, w),
    conf: v(f.orderIndex + 1, w),
    del: v(last, w),
    spend,
    rev,
  });
  return { cur: mk('value', f.spend.cur, f.revenue.cur), prev: mk('prev', f.spend.prev, f.revenue.prev), leadIdx, last };
}

/* ---------- Página ---------- */

export default function EmbudosVentaPage() {
  const [params, setParams] = useSearchParams();
  const [days, setDays] = useState<number>(() => Number(params.get('dias')) || 30);
  const [data, setData] = useState<EmbudosResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const refreshRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const refresh = refreshRef.current;
      refreshRef.current = false;
      if (refresh) clearApiGetCache('/api/embudos');
      const r = await apiFetch(`/api/embudos?days=${days}${refresh ? '&refresh=1' : ''}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudieron cargar los embudos');
      setData(j as EmbudosResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const fmt = useFormat(data?.currency ?? null);
  const funnelId = params.get('embudo');
  const compareIds = params.get('comparar');

  const go = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    p.delete('embudo');
    p.delete('comparar');
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    setParams(p);
    window.scrollTo(0, 0);
  };
  const changeDays = (d: number) => {
    setDays(d);
    const p = new URLSearchParams(params);
    p.set('dias', String(d));
    setParams(p, { replace: true });
  };
  const reload = () => {
    refreshRef.current = true;
    setReloadKey((k) => k + 1);
  };

  const periodSel = (
    <div className="row">
      <label className="note" htmlFor="emb-per">
        Periodo
      </label>
      <select id="emb-per" value={days} onChange={(e) => changeDays(Number(e.target.value))}>
        {[7, 30, 90].map((d) => (
          <option key={d} value={d}>
            Últimos {d} días
          </option>
        ))}
      </select>
      <button className="btn" type="button" onClick={reload} disabled={loading}>
        {loading ? 'Cargando…' : 'Actualizar'}
      </button>
    </div>
  );

  let body: React.ReactNode;
  if (!data && loading) body = <p className="note">Calculando los embudos con tus datos de Meta, Pancake y Shopify…</p>;
  else if (!data) body = <div className="panel">{error || 'Sin datos'}</div>;
  else if (funnelId) {
    const f = data.funnels.find((x) => x.id === funnelId);
    body = f ? (
      <FunnelView f={f} data={data} fmt={fmt} periodSel={periodSel} onBack={() => go({})} onSaved={reload} />
    ) : (
      <div className="panel">
        Este embudo no tiene datos en el periodo. <button className="back" onClick={() => go({})}>← Volver</button>
      </div>
    );
  } else if (compareIds) {
    const fs = compareIds
      .split(',')
      .map((id) => data.funnels.find((x) => x.id === id))
      .filter((x): x is Funnel => !!x);
    body = <CompareView fs={fs} fmt={fmt} periodSel={periodSel} dates={data.funnels[0]?.daily.map((d) => d.date) || []} onBack={() => go({})} />;
  } else {
    body = (
      <Board data={data} fmt={fmt} periodSel={periodSel} onOpen={(id) => go({ embudo: id })} onCompare={(ids) => go({ comparar: ids.join(',') })} onSaved={reload} />
    );
  }

  return (
    <div className="emb">
      {error && data && <div className="warn">{error}</div>}
      {body}
    </div>
  );
}

type Fmt = ReturnType<typeof useFormat>;

/* ---------- Avisos de conexión ---------- */

function SourceWarnings({ data }: { data: EmbudosResponse }) {
  const s = data.sources;
  const msgs: string[] = [];
  if (!s.meta.connected) msgs.push('Meta Ads no está conectado: los embudos de anuncios no tendrán impresiones, clics ni inversión.');
  else if (!s.meta.ok) msgs.push(`Meta respondió con un error: ${s.meta.error || 'sin detalle'}.`);
  if (!s.pancake.connected) msgs.push('Pancake no está conectado: no se ven los embudos de WhatsApp, Instagram y Messenger.');
  if (!s.shopify.connected) msgs.push('Shopify no está conectado: no se ven las compras reales de la web.');
  else if (!s.shopify.ok) msgs.push(`Shopify respondió con un error: ${s.shopify.error || 'sin detalle'}.`);
  if (!msgs.length) return null;
  return (
    <div className="warn">
      {msgs.map((m) => (
        <div key={m}>{m}</div>
      ))}
      <Link to="/integraciones">Ir a Integraciones</Link>
    </div>
  );
}

/* ---------- Tablero ---------- */

function useGroups() {
  const key = orgScopedKey('kovoEmbudosGrupos');
  const [groups, setGroups] = useState<Group[]>(() => {
    try {
      const g = JSON.parse(localStorage.getItem(key) || 'null');
      return Array.isArray(g) ? g : [];
    } catch {
      return [];
    }
  });
  const save = (g: Group[]) => {
    setGroups(g);
    try {
      localStorage.setItem(key, JSON.stringify(g));
    } catch {
      /* sin espacio */
    }
  };
  return { groups, save };
}

function GroupDialog({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (name: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setName('');
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="emb-dialog" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
          onClose();
        }}
      >
        <h2>Guardar grupo</h2>
        <p className="note">Ponle un nombre para encontrarlo en el tablero.</p>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Ej.: Meta sitio contra WhatsApp" required autoFocus />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn" style={{ background: 'var(--e-brand)', color: '#fff', borderColor: 'var(--e-brand)' }}>
            Guardar
          </button>
        </div>
      </form>
    </dialog>
  );
}

function Board({
  data,
  fmt,
  periodSel,
  onOpen,
  onCompare,
  onSaved,
}: {
  data: EmbudosResponse;
  fmt: Fmt;
  periodSel: React.ReactNode;
  onOpen: (id: string) => void;
  onCompare: (ids: string[]) => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<'Todos' | 'Anuncios' | 'Orgánico'>('Todos');
  const [sel, setSel] = useState<string[]>([]);
  const [dlg, setDlg] = useState(false);
  const { groups, save } = useGroups();
  const fs = data.funnels;
  const counts = { Todos: fs.length, Anuncios: fs.filter((f) => f.kind === 'ads').length, Orgánico: fs.filter((f) => f.kind === 'organic').length };
  const shown = fs.filter((f) => tab === 'Todos' || (tab === 'Anuncios' ? f.kind === 'ads' : f.kind === 'organic'));
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const validGroups = groups.map((g) => ({ ...g, ids: g.ids.filter((id) => fs.some((f) => f.id === id)) }));

  return (
    <>
      <div className="top">
        <div>
          <h1>Embudos de venta</h1>
          <div className="note">
            Elige un embudo para ver su tablero, o márcalo con el círculo para compararlo con otros. Del {fmt.date(data.range.since)} al {fmt.date(data.range.until)}.
            {data.sources.dropi?.connected
              ? ` Entregas completadas con Dropi: ${fmt.n(data.sources.dropi.matched)} pedidos ligados por teléfono.`
              : ' Conecta Dropi para saber qué pedidos se entregaron de verdad.'}
          </div>
        </div>
        <div className="row">
          {periodSel}
          {fs.length > 1 && (
            <button className="btn" type="button" onClick={() => setSel(sel.length ? [] : fs.map((f) => f.id))}>
              {sel.length ? 'Quitar selección' : 'Seleccionar todos'}
            </button>
          )}
        </div>
      </div>
      <SourceWarnings data={data} />
      {validGroups.length > 0 && (
        <div className="panel" style={{ padding: '10px 14px' }}>
          <div className="note">Grupos guardados</div>
          <div className="chips">
            {validGroups.map((g, i) => (
              <span key={`${g.name}-${i}`} className="chip">
                <span role="button" tabIndex={0} onClick={() => g.ids.length > 1 && onCompare(g.ids)} onKeyDown={(e) => e.key === 'Enter' && g.ids.length > 1 && onCompare(g.ids)}>
                  {g.name} · {g.ids.length}
                </span>
                <button className="x" type="button" aria-label={`Borrar grupo ${g.name}`} onClick={() => save(groups.filter((_, k) => k !== i))}>
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="tabs panel" role="tablist">
        {(Object.keys(counts) as (keyof typeof counts)[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === tab} className={`tab ${k === tab ? 'on' : ''}`} onClick={() => setTab(k)}>
            {k}
            <b>{counts[k]}</b>
          </button>
        ))}
      </div>
      {fs.length === 0 ? (
        <div className="panel">
          <h2>Aún no hay embudos con datos en este periodo</h2>
          <p className="note">
            Los embudos se arman solos con lo que conectes: Meta Ads (anuncios), Pancake (WhatsApp, Instagram y Messenger) y Shopify (compras de la web).{' '}
            <Link to="/integraciones">Conectar en Integraciones</Link>
          </p>
        </div>
      ) : (
        <div className="grid">
          {shown.map((f) => (
            <FunnelCard key={f.id} f={f} fmt={fmt} selected={sel.includes(f.id)} onOpen={() => onOpen(f.id)} onToggle={() => toggle(f.id)} />
          ))}
          {tab !== 'Orgánico' && (
            <div className="card off">
              <div className="ch">
                <div className="logo" style={{ background: '#111' }}>
                  TT
                </div>
                <div>
                  <strong>TikTok Ads → WhatsApp</strong>
                  <div className="path">Falta conectar TikTok</div>
                </div>
              </div>
              <span className="pill soon">Próximamente</span>
            </div>
          )}
        </div>
      )}
      {data.unassignedCampaigns.length > 0 && <UnassignedPanel data={data} fmt={fmt} onSaved={onSaved} />}
      {sel.length > 0 && (
        <div className="bar">
          <span>
            {sel.length} embudo{sel.length > 1 ? 's' : ''} seleccionado{sel.length > 1 ? 's' : ''}
          </span>
          <div className="row">
            <button className="btn" type="button" disabled={sel.length < 2} onClick={() => setDlg(true)}>
              Guardar como grupo
            </button>
            <button className="btn" type="button" disabled={sel.length < 2} onClick={() => onCompare(sel)}>
              Comparar y sumar
            </button>
          </div>
        </div>
      )}
      <GroupDialog open={dlg} onClose={() => setDlg(false)} onSave={(name) => save([...groups, { name, ids: [...sel] }])} />
    </>
  );
}

function FunnelCard({ f, fmt, selected, onOpen, onToggle }: { f: Funnel; fmt: Fmt; selected: boolean; onOpen: () => void; onToggle: () => void }) {
  const t = totals(f);
  const c = t.cur;
  const lk = look(f.id);
  const base = Math.max(c.lead || 0, c.ord || 0, c.del || 0, 1);
  const bars = [c.lead, c.ord, c.del].map((v) => Math.min(100, Math.max(6, ((v || 0) / base) * 100)));
  const third: [string, string] =
    f.kind === 'ads' ? ['Costo por entregado', fmt.money(cost(c.spend, c.del))] : ['Ventas entregadas', fmt.money(c.rev)];
  return (
    <div
      className={`card ${selected ? 'sel' : ''}`}
      tabIndex={0}
      role="button"
      aria-label={`Abrir ${f.title}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen();
        if (e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      <button
        type="button"
        className="chk"
        role="checkbox"
        aria-checked={selected}
        aria-label={`Seleccionar ${f.title} para comparar`}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
      >
        {selected ? '✓' : ''}
      </button>
      <div className="ch">
        <div className="logo" style={{ background: lk.color }}>
          {lk.logo}
        </div>
        <div>
          <strong>{f.title}</strong>
          <div className="path">{f.source}</div>
        </div>
      </div>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div className="kv">
          <div>
            <span>{f.stages[t.leadIdx]?.label}</span>
            <strong>{fmt.n(c.lead)}</strong>
          </div>
          <div>
            <span>{f.stages[t.last]?.label}</span>
            <strong>{fmt.n(c.del)}</strong>
          </div>
          <div>
            <span>{third[0]}</span>
            <strong>{third[1]}</strong>
          </div>
        </div>
        <div className="mini" aria-hidden="true">
          {bars.map((h, i) => (
            <i key={i} style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="pill ok">{f.kind === 'ads' ? 'Anuncios' : 'Orgánico'}</span>
        <span className="note">Entrega {fmt.pct(c.del, c.ord, 0)} de los pedidos</span>
      </div>
    </div>
  );
}

async function saveCampaignFunnel(campaignId: string, funnel: string) {
  const r = await apiFetch(`/api/embudos/campaigns/${encodeURIComponent(campaignId)}`, { method: 'PUT', body: JSON.stringify({ funnel }) });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || 'No se pudo guardar');
  }
  clearApiGetCache('/api/embudos');
}

function CampaignFunnelSelect({ c, onSaved }: { c: { id: string; funnel: string; auto: string }; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const value = c.funnel === c.auto ? 'auto' : c.funnel;
  return (
    <select
      aria-label="Embudo de esta campaña"
      value={value}
      disabled={busy}
      onClick={(e) => e.stopPropagation()}
      onChange={async (e) => {
        setBusy(true);
        try {
          await saveCampaignFunnel(c.id, e.target.value);
          onSaved();
        } catch (err) {
          window.alert(err instanceof Error ? err.message : 'Error');
        } finally {
          setBusy(false);
        }
      }}
    >
      <option value="auto">Automático ({FUNNEL_LABEL[c.auto] || c.auto})</option>
      <option value="web">Sitio web</option>
      <option value="mensajes">Mensajes</option>
      <option value="ninguno">Ninguno</option>
    </select>
  );
}

function UnassignedPanel({ data, fmt, onSaved }: { data: EmbudosResponse; fmt: Fmt; onSaved: () => void }) {
  const list = data.unassignedCampaigns;
  return (
    <div className="panel sec">
      <h2>
        {list.length} campaña{list.length > 1 ? 's' : ''} de Meta no entra{list.length > 1 ? 'n' : ''} en ningún embudo
      </h2>
      <div className="note" style={{ marginBottom: 8 }}>
        No miden conversaciones ni visitas (por ejemplo, alcance o reproducciones de video). Si alguna lleva a tu web o a WhatsApp, asígnala aquí.
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Campaña</th>
              <th>Inversión</th>
              <th>Embudo</th>
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>{fmt.money(c.spend)}</td>
                <td>
                  <CampaignFunnelSelect c={c} onSaved={onSaved} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- Un embudo ---------- */

function FunnelView({
  f,
  data,
  fmt,
  periodSel,
  onBack,
  onSaved,
}: {
  f: Funnel;
  data: EmbudosResponse;
  fmt: Fmt;
  periodSel: React.ReactNode;
  onBack: () => void;
  onSaved: () => void;
}) {
  const t = totals(f);
  const c = t.cur;
  const p = t.prev;
  const [stage, setStage] = useState<number>(t.leadIdx);
  useEffect(() => setStage(t.leadIdx), [f.id, t.leadIdx]);
  const ads = f.kind === 'ads';
  const vals = f.stages.map((s) => s.value);
  const maxLog = Math.log10(Math.max(...vals.map((v) => v || 0), 10));
  const leadLabel = f.stages[t.leadIdx]?.label || '';
  const unit = LEAD_UNIT[leadLabel] || leadLabel.toLowerCase();

  const kpis: [string, string, React.ReactNode][] = ads
    ? [
        ['Inversión', fmt.money(c.spend), <Delta cur={c.spend} prev={p.spend} inverse />],
        [`Costo por ${unit}`, fmt.money(cost(c.spend, c.lead)), <Delta cur={cost(c.spend, c.lead)} prev={cost(p.spend, p.lead)} inverse />],
        ['Costo por pedido', fmt.money(cost(c.spend, c.ord)), <Delta cur={cost(c.spend, c.ord)} prev={cost(p.spend, p.ord)} inverse />],
        ['Costo por entregado', fmt.money(cost(c.spend, c.del)), <Delta cur={cost(c.spend, c.del)} prev={cost(p.spend, p.del)} inverse />],
        ['ROAS sobre entregados', c.spend && c.rev ? `${(c.rev / c.spend).toFixed(2)}x` : '—', <Delta cur={div(c.rev, c.spend)} prev={div(p.rev, p.spend)} />],
        ['Tasa de entrega', fmt.pct(c.del, c.ord), <Delta cur={div(c.del, c.ord)} prev={div(p.del, p.ord)} />],
      ]
    : [
        [leadLabel, fmt.n(c.lead), <Delta cur={c.lead} prev={p.lead} />],
        ['Pedidos', fmt.n(c.ord), <Delta cur={c.ord} prev={p.ord} />],
        ...(f.leadIndex != null
          ? ([['Conversión a pedido', fmt.pct(c.ord, c.lead), <Delta cur={div(c.ord, c.lead)} prev={div(p.ord, p.lead)} />]] as [string, string, React.ReactNode][])
          : []),
        [f.stages[t.last].label, fmt.n(c.del), <Delta cur={c.del} prev={p.del} />],
        ['Ventas entregadas', fmt.money(c.rev), <Delta cur={c.rev} prev={p.rev} />],
        ['Tasa de entrega', fmt.pct(c.del, c.ord), <Delta cur={div(c.del, c.ord)} prev={div(p.del, p.ord)} />],
      ];

  const title = f.leak
    ? `${f.title}: la mayor fuga está entre ${f.leak.fromLabel.toLowerCase()} y ${f.leak.toLabel.toLowerCase()}`
    : `${f.title}: sin fugas que comparar en este periodo`;

  const post = f.post;
  const lossRows: [string, number, boolean][] = [
    ['Sin confirmar', post.sinConfirmar, false],
    ['Por despachar', post.porDespachar || 0, false],
    ['Cancelados', post.cancelados, false],
    ['En camino', post.enCamino, false],
    ['Devoluciones', post.devueltos, false],
    ['Entregados', post.entregados, true],
  ];
  const lmax = Math.max(...lossRows.map((x) => x[1]), 1);

  return (
    <>
      <button className="back" type="button" onClick={onBack}>
        ← Embudos de venta
      </button>
      <div className="top">
        <div>
          <h1>{title}</h1>
          <div className="note">
            {f.leak ? `Se pierde el ${f.leak.lostRate.toFixed(0)} % en ese paso (${fmt.n(f.leak.lost)}) · ` : ''}
            {f.source}
          </div>
        </div>
        {periodSel}
      </div>
      <div className="kpis">
        {kpis.map(([a, b, d]) => (
          <div className="kpi" key={a}>
            <span>{a}</span>
            <strong>{b}</strong>
            {d}
          </div>
        ))}
      </div>
      <div className="two">
        <div className="panel">
          <h2>Embudo completo</h2>
          <div className="note" style={{ marginBottom: 8 }}>
            Toca un paso para ver su evolución diaria. Ancho en escala logarítmica para que se vean todos los pasos.
          </div>
          {f.stages.map((s, k) => {
            const w = s.value == null ? 0 : Math.max(4, (Math.log10(Math.max(s.value, 1)) / maxLog) * 100);
            const prevV = k ? f.stages[k - 1].value : null;
            const isLeak = f.leak && f.leak.toIndex === k;
            return (
              <div
                key={s.key}
                className={`stage ${k === stage ? 'on' : ''} ${k === f.stages.length - 1 ? 'last' : ''}`}
                tabIndex={0}
                role="button"
                onClick={() => setStage(k)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setStage(k);
                  }
                }}
              >
                <span className="nm">{s.label}</span>
                <span className="vl">{s.value == null ? 'Sin dato' : fmt.n(s.value)}</span>
                <div className="track">
                  <i style={{ width: `${w}%` }} />
                </div>
                <div className="smeta">
                  {k === 0 ? (
                    <span>Inicio del embudo</span>
                  ) : (
                    <>
                      <span>{fmt.pct(s.value, prevV)} del paso anterior</span>
                      {prevV != null && s.value != null && prevV >= s.value && (
                        <span className={isLeak ? 'leak' : ''}>
                          −{fmt.n(prevV - s.value)}
                          {isLeak ? ' · mayor fuga' : ''}
                        </span>
                      )}
                    </>
                  )}
                  {ads && k >= t.leadIdx && s.value && c.spend ? <span>{fmt.money(c.spend / s.value)} c/u</span> : null}
                  <Delta cur={s.value} prev={s.prev} />
                </div>
              </div>
            );
          })}
          {f.notes.length > 0 && (
            <ul className="notes">
              {f.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>
        <TrendPanel f={f} stage={stage} fmt={fmt} />
      </div>
      {ads && f.campaigns.length > 0 && <CampaignTable f={f} fmt={fmt} onSaved={onSaved} />}
      <div className="two sec">
        <div className="panel">
          <h2>Qué pasa después del pedido</h2>
          <div className="note" style={{ marginBottom: 10 }}>
            Estado actual de los {fmt.n(post.pedidos)} pedidos del periodo.
          </div>
          <div className="loss">
            {lossRows.map(([lb, v, ok]) => (
              <FragmentRow key={lb} label={lb} value={v} width={(v / lmax) * 100} ok={ok} pctText={fmt.pct(v, post.pedidos, 0)} n={fmt.n(v)} />
            ))}
          </div>
        </div>
        <HeatPanel f={f} fmt={fmt} total={c.lead ?? c.ord} />
      </div>
      <p className="note sec">
        Datos del {fmt.date(data.range.since)} al {fmt.date(data.range.until)} ({data.range.timezone}). Las flechas comparan con los {data.range.days} días anteriores.
      </p>
    </>
  );
}

function FragmentRow({ label, value, width, ok, pctText, n }: { label: string; value: number; width: number; ok: boolean; pctText: string; n: string }) {
  return (
    <>
      <span>{label}</span>
      <span>
        <i className={ok ? 'ok' : ''} style={{ width: `${value ? Math.max(2, width) : 0}%` }} />
      </span>
      <strong>
        {n} · {pctText}
      </strong>
    </>
  );
}

function useSize<T extends Element>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  return { ref, ...size };
}

function TrendPanel({ f, stage, fmt }: { f: Funnel; stage: number; fmt: Fmt }) {
  const { ref, w: W, h: H } = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const ser = f.daily.map((d) => d.values[stage]);
  const sp = f.daily.map((d) => d.spend);
  const ads = f.kind === 'ads';
  const label = f.stages[stage]?.label || '';
  const has = ser.some((v) => v != null);
  const vals = ser.map((v) => v || 0);
  const sum = vals.reduce((a, b) => a + b, 0);
  const half = Math.floor(vals.length / 2);
  const a = half ? vals.slice(0, half).reduce((x, y) => x + y, 0) / half : 0;
  const b = vals.length - half ? vals.slice(half).reduce((x, y) => x + y, 0) / (vals.length - half) : 0;
  const trendTxt = a ? ` · la segunda mitad del periodo va ${b >= a ? '+' : ''}${(((b - a) / a) * 100).toFixed(0)} % frente a la primera` : '';

  const m = { l: 46, r: 12, t: 12, b: 26 };
  const iw = Math.max(1, W - m.l - m.r);
  const ih = Math.max(1, H - m.t - m.b);
  const mx = Math.max(...vals, 0) * 1.1 || 1;
  const smx = Math.max(...sp, 0) * 1.6 || 1;
  const L = vals.length;
  const x = (i: number) => m.l + (L === 1 ? iw / 2 : (i / (L - 1)) * iw);
  const y = (v: number) => m.t + ih - (v / mx) * ih;
  const bw = Math.max(2, (iw / Math.max(L, 1)) * 0.6);
  const every = Math.max(1, Math.ceil(L / (W < 520 ? 4 : 7)));
  const color = stage === f.stages.length - 1 ? 'var(--e-ok)' : 'var(--e-brand)';
  const pts = vals.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const tick = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 1e4 ? 0 : 1)} k` : String(Math.round(v)));

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
      <h2>{label} por día</h2>
      <div className="note">
        {has ? `${fmt.n(sum)} en total${trendTxt}${ads ? ' · barras grises: inversión diaria' : ''}` : 'Este paso no tiene detalle diario.'}
      </div>
      <div className="fig" ref={ref} style={{ flex: 1 }}>
        {W > 0 && H > 0 && has && (
          <svg
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setHover(Math.max(0, Math.min(L - 1, Math.round(((e.clientX - r.left - m.l) / iw) * (L - 1)))));
            }}
            onMouseLeave={() => setHover(null)}
          >
            {ads && sp.map((v, i) => <rect key={`s${i}`} x={x(i) - bw / 2} y={m.t + ih - (v / smx) * ih} width={bw} height={(v / smx) * ih} fill="var(--e-line)" />)}
            {[0, 0.5, 1].map((q) => (
              <g key={q}>
                <line x1={m.l} x2={W - m.r} y1={y(mx * q)} y2={y(mx * q)} stroke="var(--e-line)" />
                <text x={m.l - 6} y={y(mx * q) + 4} textAnchor="end">
                  {tick(mx * q)}
                </text>
              </g>
            ))}
            {f.daily.map((d, i) =>
              i % every === 0 ? (
                <text key={d.date} x={x(i)} y={H - 6} textAnchor="middle">
                  {fmt.date(d.date)}
                </text>
              ) : null,
            )}
            <polygon points={`${m.l},${y(0)} ${pts} ${x(L - 1)},${y(0)}`} fill={color} opacity={0.12} />
            <polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />
            {hover != null && (
              <>
                <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={m.t + ih} stroke="var(--e-mut)" strokeDasharray="3 3" />
                <circle cx={x(hover)} cy={y(vals[hover])} r={5} fill="var(--e-card)" stroke={color} strokeWidth={2.5} />
              </>
            )}
          </svg>
        )}
        {hover != null && f.daily[hover] && (
          <div className="tip" style={{ opacity: 1, left: Math.max(0, Math.min(x(hover) + 10, W - 230)), top: 4 }}>
            {fmt.date(f.daily[hover].date)} · <b>{fmt.n(vals[hover])}</b> {label.toLowerCase()}
            {ads ? ` · inversión ${fmt.money(sp[hover])}` : ''}
          </div>
        )}
      </div>
    </div>
  );
}

type SortKey = 'name' | 'spend' | 'clk' | 'lead' | 'ord' | 'del' | 'cpe';

function CampaignTable({ f, fmt, onSaved }: { f: Funnel; fmt: Fmt; onSaved: () => void }) {
  const [sort, setSort] = useState<{ k: SortKey; dir: number }>({ k: 'spend', dir: -1 });
  const last = f.stages.length - 1;
  const leadIdx = f.leadIndex ?? f.orderIndex;
  const hasOrd = f.campaignStageCount > f.orderIndex;
  const hasDel = f.campaignStageCount > last;
  const rows = f.campaigns.map((c) => {
    const del = hasDel ? c.values[last] : null;
    return {
      c,
      name: c.name,
      spend: c.spend,
      clk: c.values[1],
      lead: c.values[leadIdx],
      ord: hasOrd ? c.values[f.orderIndex] : null,
      del,
      cpe: cost(c.spend, del),
    };
  });
  rows.sort((a, b) => {
    const av = a[sort.k];
    const bv = b[sort.k];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    return (av > bv ? 1 : av < bv ? -1 : 0) * sort.dir;
  });
  const withCpe = rows.filter((r) => r.cpe != null);
  const best = withCpe.length > 1 ? withCpe.reduce((a, b) => ((a.cpe as number) < (b.cpe as number) ? a : b)) : null;
  const H: [SortKey | '', string][] = [
    ['name', 'Campaña'],
    ['spend', 'Inversión'],
    ['clk', 'Clics'],
    ['lead', f.stages[leadIdx].label],
    ['ord', f.stages[f.orderIndex].label],
    ['del', f.stages[last].label],
    ['cpe', `Costo por ${f.stages[last].label.toLowerCase().replace(/s$/, '')}`],
    ['', 'Embudo'],
    ['', 'Va a'],
  ];
  return (
    <div className="panel sec">
      <h2>{best ? `${best.name} entrega más barato: ${fmt.money(best.cpe)} por pedido entregado` : 'Campañas de este embudo'}</h2>
      <div className="note" style={{ marginBottom: 8 }}>
        Cada campaña con su embudo. Toca una columna para ordenar. Si una campaña está en el embudo equivocado, cámbiala en «Va a».
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {H.map(([k, l], i) => (
                <th
                  key={`${l}-${i}`}
                  data-sortable={k ? '1' : undefined}
                  onClick={() => k && setSort((s) => (s.k === k ? { k, dir: -s.dir } : { k, dir: -1 }))}
                >
                  {l}
                  {sort.k === k ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.c.id}>
                <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.name}>
                  {r.name}
                </td>
                <td>{fmt.money(r.spend)}</td>
                <td>{fmt.n(r.clk)}</td>
                <td>{fmt.n(r.lead)}</td>
                <td>{fmt.n(r.ord)}</td>
                <td>{fmt.n(r.del)}</td>
                <td style={best === r ? { color: 'var(--e-ok)', fontWeight: 700 } : undefined}>{fmt.money(r.cpe)}</td>
                <td>
                  <div className="fun" title="Conversión a pedido y a entregado">
                    <i style={{ width: `${r.lead && r.ord != null ? Math.min(100, (r.ord / r.lead) * 100) : 0}%` }} />
                    <i style={{ width: `${r.lead && r.del != null ? Math.min(100, (r.del / r.lead) * 100) : 0}%` }} />
                  </div>
                </td>
                <td>
                  <CampaignFunnelSelect c={r.c} onSaved={onSaved} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function HeatPanel({ f, fmt, total }: { f: Funnel; fmt: Fmt; total: number | null }) {
  const blocks = f.heat.map((row) => Array.from({ length: 12 }, (_, b) => (row[b * 2] || 0) + (row[b * 2 + 1] || 0)));
  const mx = Math.max(...blocks.flat(), 0);
  let bi: [number, number] = [0, 0];
  blocks.forEach((r, d) => r.forEach((v, b) => {
    if (v > blocks[bi[0]][bi[1]]) bi = [d, b];
  }));
  const what = f.heatLabel.startsWith('Compras') ? 'Las compras llegan' : 'Los mensajes llegan';
  return (
    <div className="panel">
      <h2>{mx ? `${what} sobre todo los ${DAYS_ES[bi[0]].toLowerCase()} de ${bi[1] * 2}:00 a ${bi[1] * 2 + 2}:00` : f.heatLabel}</h2>
      <div className="note" style={{ marginBottom: 10 }}>
        {f.heatLabel} ({fmt.n(total)} en el periodo). Refuerza la atención en los bloques oscuros.
      </div>
      <div className="hm">
        <span />
        {Array.from({ length: 12 }, (_, b) => (
          <span key={b}>{b % 2 ? '' : b * 2}</span>
        ))}
        {blocks.map((r, d) => [
          <span key={`d${d}`}>{DAYS_ES[d]}</span>,
          ...r.map((v, b) => (
            <b key={`${d}-${b}`} style={{ opacity: mx ? 0.06 + (v / mx) * 0.94 : 0.06 }} title={`${DAYS_ES[d]} ${b * 2}:00–${b * 2 + 2}:00 · ${v}`} />
          )),
        ])}
      </div>
    </div>
  );
}

/* ---------- Comparar y sumar ---------- */

function CompareView({ fs, fmt, periodSel, dates, onBack }: { fs: Funnel[]; fmt: Fmt; periodSel: React.ReactNode; dates: string[]; onBack: () => void }) {
  const { groups, save } = useGroups();
  const [dlg, setDlg] = useState(false);
  const { ref, w: W, h: H } = useSize<HTMLDivElement>();
  if (fs.length < 2) {
    return (
      <div className="panel">
        Elige al menos dos embudos con datos para comparar.{' '}
        <button className="back" type="button" onClick={onBack}>
          ← Volver al tablero
        </button>
      </div>
    );
  }
  const T = fs.map((f) => ({ f, ...totals(f) }));
  const z = (v: number | null) => v || 0;
  const sum = T.reduce(
    (a, { cur }) => ({ spend: a.spend + cur.spend, lead: a.lead + z(cur.lead), ord: a.ord + z(cur.ord), conf: a.conf + z(cur.conf), del: a.del + z(cur.del), rev: a.rev + cur.rev }),
    { spend: 0, lead: 0, ord: 0, conf: 0, del: 0, rev: 0 },
  );
  const ads = T.filter((x) => x.f.kind === 'ads' && x.cur.del && x.cur.spend);
  const cpe = (x: (typeof T)[number]) => x.cur.spend / z(x.cur.del);
  const cheap = ads.length > 1 ? ads.reduce((a, b) => (cpe(a) < cpe(b) ? a : b)) : null;
  const exp = cheap ? ads.reduce((a, b) => (cpe(a) > cpe(b) ? a : b)) : null;
  const top = T.reduce((a, b) => (z(a.cur.del) > z(b.cur.del) ? a : b));
  const title =
    cheap && exp && cheap !== exp
      ? `${cheap.f.title} entrega más barato: ${fmt.money(cpe(cheap))} por pedido entregado, contra ${fmt.money(cpe(exp))}`
      : `${top.f.title} aporta el ${fmt.pct(top.cur.del, sum.del, 0)} de los pedidos entregados del grupo`;
  const stagesC: [string, number][] = [
    ['Inicio', sum.lead],
    ['Pedidos', sum.ord],
    ['Confirmados', sum.conf],
    ['Entregados', sum.del],
  ];
  const rates: [string, (c: ReturnType<typeof totals>['cur']) => number | null][] = [
    ['Inicio → pedido', (c) => div(c.ord, c.lead)],
    ['Pedido → confirmado', (c) => div(c.conf, c.ord)],
    ['Confirmado → entregado', (c) => div(c.del, c.conf)],
  ];

  // Líneas de entregados por día
  const m = { l: 40, r: W < 520 ? 44 : 160, t: 14, b: 26 };
  const iw = Math.max(1, W - m.l - m.r);
  const ih = Math.max(1, H - m.t - m.b);
  const series = T.map(({ f, last }) => ({ f, v: f.daily.map((d) => d.values[last] || 0) }));
  const L = dates.length;
  const mx = Math.max(...series.flatMap((s) => s.v), 0) * 1.1 || 1;
  const x = (i: number) => m.l + (L <= 1 ? iw / 2 : (i / (L - 1)) * iw);
  const y = (v: number) => m.t + ih - (v / mx) * ih;
  const every = Math.max(1, Math.ceil(L / (W < 520 ? 4 : 7)));
  const ends = series.map((sr) => ({ sr, y: y(sr.v[L - 1] || 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i += 1) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;

  return (
    <>
      <button className="back" type="button" onClick={onBack}>
        ← Embudos de venta
      </button>
      <div className="top">
        <div>
          <h1>{title}</h1>
          <div className="note">
            Comparando {fs.length} embudos: {fs.map((f) => f.title).join(', ')}
          </div>
        </div>
        {periodSel}
      </div>
      <div className="kpis">
        {(
          [
            ['Inversión del grupo', fmt.money(sum.spend)],
            ['Inicios del embudo', fmt.n(sum.lead)],
            ['Pedidos', fmt.n(sum.ord)],
            ['Entregados', fmt.n(sum.del)],
            ['Ventas entregadas', fmt.money(sum.rev)],
            ['Costo por entregado', sum.spend && sum.del ? fmt.money(sum.spend / sum.del) : '—'],
          ] as [string, string][]
        ).map(([a, b]) => (
          <div className="kpi" key={a}>
            <span>{a}</span>
            <strong>{b}</strong>
          </div>
        ))}
      </div>
      <div className="two">
        <div className="panel">
          <h2>Embudo sumado del grupo</h2>
          <div className="note" style={{ marginBottom: 8 }}>
            Inicio = primera conversación, visita o compra de cada embudo.
          </div>
          {stagesC.map(([nm, v], k) => (
            <div key={nm} className={`stage static ${k === 3 ? 'last' : ''}`}>
              <span className="nm">{nm}</span>
              <span className="vl">{fmt.n(v)}</span>
              <div className="track">
                <i style={{ width: `${sum.lead ? Math.max(3, (v / sum.lead) * 100) : 0}%` }} />
              </div>
              <div className="smeta">
                {k > 0 && <span>{fmt.pct(v, stagesC[k - 1][1])} del paso anterior</span>}
                <span>{T.map(({ f, cur }) => `${look(f.id).logo} ${fmt.n([cur.lead, cur.ord, cur.conf, cur.del][k])}`).join(' · ')}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="panel">
          <h2>Conversión de cada paso por embudo</h2>
          <div className="legend" style={{ margin: '6px 0 12px' }}>
            {T.map(({ f }) => (
              <span key={f.id}>
                <i style={{ background: look(f.id).color }} />
                {f.title}
              </span>
            ))}
          </div>
          <div className="dots">
            {rates.map(([lb, fn]) => (
              <div className="dl" key={lb}>
                <span>{lb}</span>
                <div className="dt">
                  {T.map(({ f, cur }) => {
                    const r = fn(cur);
                    if (r == null) return null;
                    return <i key={f.id} style={{ left: `${Math.min(100, r * 100)}%`, background: look(f.id).color }} title={`${f.title}: ${(r * 100).toFixed(1)} %`} />;
                  })}
                </div>
              </div>
            ))}
            <div className="dl">
              <span />
              <div className="note" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>0 %</span>
                <span>50 %</span>
                <span>100 %</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="panel sec">
        <h2>Detalle por embudo</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Embudo</th>
                <th>Inversión</th>
                <th>Inicios</th>
                <th>Pedidos</th>
                <th>Entregados</th>
                <th>Inicio → pedido</th>
                <th>Tasa de entrega</th>
                <th>Costo por entregado</th>
                <th>ROAS</th>
                <th>Entregados vs antes</th>
              </tr>
            </thead>
            <tbody>
              {T.map(({ f, cur, prev }) => {
                const isAds = f.kind === 'ads';
                const d = prev.del ? ((z(cur.del) - prev.del) / prev.del) * 100 : null;
                return (
                  <tr key={f.id}>
                    <td>
                      <span className="legend">
                        <span>
                          <i style={{ background: look(f.id).color }} />
                          {f.title}
                        </span>
                      </span>
                    </td>
                    <td>{isAds ? fmt.money(cur.spend) : '—'}</td>
                    <td>{fmt.n(cur.lead)}</td>
                    <td>{fmt.n(cur.ord)}</td>
                    <td>{fmt.n(cur.del)}</td>
                    <td>{fmt.pct(cur.ord, cur.lead)}</td>
                    <td>{fmt.pct(cur.del, cur.ord)}</td>
                    <td>{isAds ? fmt.money(cost(cur.spend, cur.del)) : '—'}</td>
                    <td>{isAds && cur.spend && cur.rev ? `${(cur.rev / cur.spend).toFixed(2)}x` : '—'}</td>
                    <td>{d == null ? '—' : <em className={d >= 0 ? 'up' : 'down'} style={{ fontStyle: 'normal', fontWeight: 600 }}>{d >= 0 ? '▲' : '▼'} {Math.abs(d).toFixed(0)} %</em>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="panel sec">
        <h2>Pedidos entregados por día</h2>
        <div className="note">Una línea por embudo, con el mismo eje.</div>
        <div className="fig" ref={ref} style={{ minHeight: 280 }}>
          {W > 0 && H > 0 && (
            <svg>
              {[0, 0.5, 1].map((q) => (
                <g key={q}>
                  <line x1={m.l} x2={m.l + iw} y1={y(mx * q)} y2={y(mx * q)} stroke="var(--e-line)" />
                  <text x={m.l - 6} y={y(mx * q) + 4} textAnchor="end">
                    {Math.round(mx * q)}
                  </text>
                </g>
              ))}
              {dates.map((d, i) =>
                i % every === 0 ? (
                  <text key={d} x={x(i)} y={H - 6} textAnchor="middle">
                    {fmt.date(d)}
                  </text>
                ) : null,
              )}
              {series.map((sr) => (
                <polyline key={sr.f.id} points={sr.v.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={look(sr.f.id).color} strokeWidth={2.2} strokeLinejoin="round" />
              ))}
              {ends.map(({ sr, y: yy }) => (
                <text key={sr.f.id} x={m.l + iw + 6} y={yy + 4} style={{ fill: look(sr.f.id).color, fontWeight: 700 }}>
                  {W < 520 ? look(sr.f.id).logo : sr.f.title.length > 22 ? `${sr.f.title.slice(0, 21)}…` : sr.f.title}
                </text>
              ))}
            </svg>
          )}
        </div>
      </div>
      <div className="row sec">
        <button className="btn" type="button" onClick={() => setDlg(true)}>
          Guardar este grupo
        </button>
        <button className="btn" type="button" onClick={onBack}>
          Cambiar embudos
        </button>
      </div>
      <GroupDialog open={dlg} onClose={() => setDlg(false)} onSave={(name) => save([...groups, { name, ids: fs.map((f) => f.id) }])} />
    </>
  );
}

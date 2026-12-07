import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../auth/api';
import { ds } from '../../design-system/ds';
import { sendJson } from '../../fisico/data';
import type { Fmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { Tabs } from '../../whop/WhopDashboardUi';
import { panel, small, toolbarBtn } from '../../whop/whopShared';

/* Embudo de conversación de WhatsApp por etapas (etiquetas de Pancake / Botcake). */

type StageKey = 'inicio' | 'oferta' | 'link_pago' | 'captura_pago' | 'confirmado_ce';
type Stage = { key: StageKey; label: string; tags: string[]; source: 'etiqueta' | 'auto' | 'pos'; pasaron: number; ahora: number };
type RuleKey = 'gateways' | 'offer_words' | 'cod_words' | 'capture_words';
type Rules = Record<RuleKey, string[]>;
type Money = { n: number; total: number };
type EtapasData = {
  connected: boolean;
  configured?: boolean;
  config: Partial<Record<StageKey, string[]>>;
  tags: Array<{ text: string; count: number }>;
  nuevos?: number;
  sinEtapa?: number;
  stages: Stage[];
  rules?: Rules;
  customRules?: Partial<Rules>;
  defaultRules?: Rules;
  analisis?: { analizadas: number; pendientes: number };
  pedidos?: { anticipado: Money; contraEntrega: Money; sinDato: Money };
};
type Mode = 'pasaron' | 'ahora';

const SUGGESTED: Record<StageKey, string> = {
  inicio: 'INICIO',
  oferta: 'OFERTA',
  link_pago: 'LINK-PAGO',
  captura_pago: 'CAPTURA-PAGO',
  confirmado_ce: 'CONFIRMADO',
};

const RULE_LABELS: Record<RuleKey, { label: string; hint: string }> = {
  gateways: { label: 'Pasarelas o links de pago', hint: 'Si la tienda envía un enlace con alguna de estas palabras, cuenta como «link de pago enviado».' },
  offer_words: { label: 'Palabras de oferta', hint: 'Además de cualquier precio ($ o COP/USD), cuentan como oferta los mensajes de la tienda con estas palabras.' },
  capture_words: { label: 'Palabras de pago del cliente', hint: 'El cliente envía una imagen después del link, o escribe alguna de estas frases.' },
  cod_words: { label: 'Palabras de contra entrega', hint: 'Solo se usan si no hay POS conectado: se habla de contra entrega y el cliente responde.' },
};

function sourceHint(s: Stage): string {
  if (s.source === 'etiqueta') return `Etiqueta: ${s.tags.join(', ')}`;
  if (s.source === 'pos') return 'Pedidos confirmados en el POS';
  if (s.key === 'inicio') return 'Automático: el cliente escribió';
  return 'Automático: leído en el chat';
}

function ChipList({ values, onRemove }: { values: string[]; onRemove: (v: string) => void }) {
  return (
    <>
      {values.map((t) => (
        <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 8px', borderRadius: 999, background: ds.brandBg, color: ds.brand, fontSize: 12, fontWeight: 600 }}>
          {t}
          <button type="button" onClick={() => onRemove(t)} aria-label={`Quitar ${t}`} style={{ border: 0, background: 'none', cursor: 'pointer', color: ds.brand, padding: 0, fontSize: 14, lineHeight: 1 }}>
            ×
          </button>
        </span>
      ))}
    </>
  );
}

const pctOf = (v: number, base: number) => (base > 0 ? (v / base) * 100 : 0);

function Row({ label, hint, value, base, max, color, fmt, strong }: { label: string; hint?: string; value: number; base: number; max: number; color: string; fmt: Fmt; strong?: boolean }) {
  const w = max > 0 ? Math.max(value > 0 ? 3 : 0, (value / max) * 100) : 0;
  return (
    <div className="kv-cycle-row" style={{ display: 'grid', gridTemplateColumns: '220px minmax(0,1fr) 90px 70px', alignItems: 'center', gap: 12, padding: '7px 8px', borderRadius: 8 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: strong ? 700 : 600, color: ds.textPrimary }}>{label}</div>
        {hint ? <div style={{ fontSize: 11, color: ds.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{hint}</div> : null}
      </div>
      <div style={{ height: 20, background: ds.bgSubtle, borderRadius: 5, overflow: 'hidden' }}>
        <div className="kv-cycle-band" style={{ width: `${w}%`, height: '100%', background: color, borderRadius: 5, transition: 'width .3s' }} />
      </div>
      <div style={{ textAlign: 'right', fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>{fmt.n(value)}</div>
      <div style={{ textAlign: 'right', fontSize: 12, color: ds.textMuted }}>{base > 0 ? fmt.pct(pctOf(value, base), 0) : '—'}</div>
    </div>
  );
}

function StageConfig({ data, onSaved, onClose }: { data: EtapasData; onSaved: () => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Record<StageKey, string[]>>(() => {
    const d = {} as Record<StageKey, string[]>;
    for (const s of data.stages) d[s.key] = [...(data.config[s.key] || [])];
    return d;
  });
  const [input, setInput] = useState<Record<string, string>>({});
  const [rules, setRules] = useState<Rules>(() => ({ gateways: [], offer_words: [], cod_words: [], capture_words: [], ...(data.rules || {}) }));
  const [rulesTouched, setRulesTouched] = useState(false);
  const addRule = (k: RuleKey) => {
    const w = (input[`r_${k}`] || '').trim().toLowerCase();
    if (!w) return;
    setRules((r) => ({ ...r, [k]: r[k].includes(w) ? r[k] : [...r[k], w] }));
    setRulesTouched(true);
    setInput((i) => ({ ...i, [`r_${k}`]: '' }));
  };
  const removeRule = (k: RuleKey, w: string) => {
    setRules((r) => ({ ...r, [k]: r[k].filter((x) => x !== w) }));
    setRulesTouched(true);
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const add = (k: StageKey, raw: string) => {
    const t = raw.trim();
    if (!t) return;
    setDraft((d) => ({ ...d, [k]: d[k].some((x) => x.toUpperCase() === t.toUpperCase()) ? d[k] : [...d[k], t] }));
    setInput((i) => ({ ...i, [k]: '' }));
  };
  const remove = (k: StageKey, t: string) => setDraft((d) => ({ ...d, [k]: d[k].filter((x) => x !== t) }));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await sendJson('/api/pancake/etapas', 'PUT', rulesTouched ? { stage_tags: draft, stage_rules: rules } : { stage_tags: draft });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const countOf = (t: string) => data.tags.find((x) => x.text.toUpperCase() === t.toUpperCase())?.count;

  return (
    <div style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 14, marginBottom: 14, background: ds.bgSubtle }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginBottom: 4 }}>Detección automática</div>
      <div style={{ ...small, marginBottom: 12 }}>
        KOVO lee los mensajes de WhatsApp y detecta cada etapa solo. Ajusta aquí tus pasarelas y las palabras que usas en tus mensajes.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 18 }}>
        {(Object.keys(RULE_LABELS) as RuleKey[]).map((k) => (
          <div key={k} style={{ display: 'grid', gridTemplateColumns: '190px minmax(0,1fr)', gap: 12, alignItems: 'start' }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>{RULE_LABELS[k].label}</div>
              <div style={{ fontSize: 11, color: ds.textMuted }}>{RULE_LABELS[k].hint}</div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <ChipList values={rules[k] || []} onRemove={(w) => removeRule(k, w)} />
              <input
                value={input[`r_${k}`] || ''}
                placeholder="Agregar…"
                onChange={(e) => setInput((i) => ({ ...i, [`r_${k}`]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addRule(k);
                  }
                }}
                style={{ flex: '0 1 160px', minWidth: 120, padding: '5px 8px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary }}
              />
              <button type="button" style={{ ...toolbarBtn, padding: '4px 10px', fontSize: 12 }} onClick={() => addRule(k)}>
                Agregar
              </button>
            </div>
          </div>
        ))}
        {rulesTouched ? <div style={{ fontSize: 12, color: ds.warningText }}>Al guardar, las conversaciones de los últimos 60 días se vuelven a analizar en la próxima sincronización.</div> : null}
      </div>
      <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginBottom: 4 }}>Etiquetas (opcional)</div>
      <div style={{ ...small, marginBottom: 12 }}>
        Si tu equipo o Botcake ponen etiquetas en Pancake, puedes usarlas en lugar de la detección automática. Una etapa sin etiqueta se detecta sola.
      </div>
      <datalist id="kv-pancake-tags">
        {data.tags.map((t) => (
          <option key={t.text} value={t.text}>{`${t.count} conversaciones`}</option>
        ))}
      </datalist>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {data.stages.map((s) => (
          <div key={s.key} style={{ display: 'grid', gridTemplateColumns: '190px minmax(0,1fr)', gap: 12, alignItems: 'center' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>{s.label}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              {draft[s.key].map((t) => (
                <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 8px', borderRadius: 999, background: ds.brandBg, color: ds.brand, fontSize: 12, fontWeight: 600 }}>
                  {t}
                  {countOf(t) != null ? <span style={{ color: ds.textMuted, fontWeight: 400 }}>{countOf(t)}</span> : null}
                  <button type="button" onClick={() => remove(s.key, t)} aria-label={`Quitar ${t}`} style={{ border: 0, background: 'none', cursor: 'pointer', color: ds.brand, padding: 0, fontSize: 14, lineHeight: 1 }}>
                    ×
                  </button>
                </span>
              ))}
              <input
                list="kv-pancake-tags"
                value={input[s.key] || ''}
                placeholder={`Ej.: ${SUGGESTED[s.key]}`}
                onChange={(e) => setInput((i) => ({ ...i, [s.key]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    add(s.key, input[s.key] || '');
                  }
                }}
                style={{ flex: '0 1 200px', minWidth: 140, padding: '5px 8px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary }}
              />
              <button type="button" style={{ ...toolbarBtn, padding: '4px 10px', fontSize: 12 }} onClick={() => add(s.key, input[s.key] || '')}>
                Agregar
              </button>
            </div>
          </div>
        ))}
      </div>
      {error ? (
        <div style={{ marginTop: 10 }}>
          <Notice tone="bad">{error}</Notice>
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button type="button" style={toolbarBtn} onClick={onClose}>
          Cancelar
        </button>
        <button type="button" style={{ ...toolbarBtn, background: ds.brand, color: ds.textOnBrand, borderColor: ds.brand, fontWeight: 600 }} onClick={() => void save()} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar etapas'}
        </button>
      </div>
    </div>
  );
}

export function EmbudoEtapasPanel({ since, until, reloadKey, fmt }: { since: string; until: string; reloadKey: number; fmt: Fmt }) {
  const [data, setData] = useState<EtapasData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<Mode>('pasaron');
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ since, until, tz: String(new Date().getTimezoneOffset()) });
      const r = await apiFetch(`/api/pancake/etapas?${qs.toString()}`);
      const j = (await r.json().catch(() => ({}))) as EtapasData & { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo leer el embudo de WhatsApp');
      setData(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [since, until]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Embudo de conversación · WhatsApp</span>
      {data?.connected ? <Pill tone="good">Pancake</Pill> : null}
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
        {data?.connected ? (
          <div style={{ marginBottom: -12 }}>
            <Tabs
              value={mode}
              onChange={setMode}
              tabs={[
                { id: 'pasaron', label: 'Pasaron por la etapa' },
                { id: 'ahora', label: 'Están ahora' },
              ]}
            />
          </div>
        ) : null}
        {data?.connected ? (
          <button type="button" style={toolbarBtn} onClick={() => setEditing((v) => !v)}>
            Configurar etapas
          </button>
        ) : null}
      </div>
    </div>
  );

  if (error) {
    return (
      <div style={panel}>
        {header}
        <Notice tone="bad">{error}</Notice>
      </div>
    );
  }
  if (!data) {
    return (
      <div style={panel}>
        {header}
        <div style={small}>{loading ? 'Cargando…' : ''}</div>
      </div>
    );
  }
  if (!data.connected) {
    return (
      <div style={panel}>
        {header}
        <div style={small}>
          Conecta Pancake para ver cuántos números nuevos llegan y en qué etapa de la conversación están.{' '}
          <Link to="/integraciones" style={{ color: ds.brand, fontWeight: 600 }}>
            Conectar Pancake
          </Link>
        </div>
      </div>
    );
  }

  const nuevos = data.nuevos || 0;
  const vals = data.stages.map((s) => (mode === 'pasaron' ? s.pasaron : s.ahora));
  const ped = data.pedidos || { anticipado: { n: 0, total: 0 }, contraEntrega: { n: 0, total: 0 }, sinDato: { n: 0, total: 0 } };
  const max = Math.max(nuevos, ...vals, ped.anticipado.n, 1);
  const noPayment = ped.anticipado.n + ped.contraEntrega.n === 0 && ped.sinDato.n > 0;

  return (
    <div style={panel}>
      {header}
      {editing ? (
        <StageConfig
          data={data}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
        />
      ) : null}
      {data.analisis && data.analisis.pendientes > 0 ? (
        <div style={{ marginBottom: 12 }}>
          <Notice tone="info">
            Analizando conversaciones: faltan {fmt.n(data.analisis.pendientes)} por leer. Se completan solas en las próximas sincronizaciones (cada 30 minutos).
          </Notice>
        </div>
      ) : null}

      <div style={{ overflowX: 'auto' }}>
        <div style={{ minWidth: 560 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(0,1fr) 90px 70px', gap: 12, padding: '0 8px 6px', fontSize: 11, color: ds.textMuted, textTransform: 'uppercase', letterSpacing: '.04em' }}>
            <span>Etapa</span>
            <span />
            <span style={{ textAlign: 'right' }}>Personas</span>
            <span style={{ textAlign: 'right' }}>% nuevos</span>
          </div>
          <Row label="Números nuevos" hint="Primer mensaje en el rango" value={nuevos} base={nuevos} max={max} color={ds.brand} fmt={fmt} strong />
          {data.stages.map((s, i) => (
            <Row key={s.key} label={s.label} hint={sourceHint(s)} value={vals[i]} base={nuevos} max={max} color={s.key === 'confirmado_ce' ? '#2f8a12' : ds.brand} fmt={fmt} />
          ))}
          {mode === 'ahora' && (data.sinEtapa || 0) > 0 ? (
            <Row label="Sin etapa" hint="Nuevos sin ninguna etiqueta de etapa" value={data.sinEtapa || 0} base={nuevos} max={max} color="#94a3b8" fmt={fmt} />
          ) : null}
          <div style={{ height: 1, background: ds.borderRow, margin: '8px 8px' }} />
          <Row label="Compraron anticipado" hint={`Pedidos pagados · ${fmt.money(ped.anticipado.total)}`} value={ped.anticipado.n} base={nuevos} max={max} color="#16a34a" fmt={fmt} strong />
          <Row label="Pedidos contra entrega" hint={`Pedidos del POS · ${fmt.money(ped.contraEntrega.total)}`} value={ped.contraEntrega.n} base={nuevos} max={max} color="#d97706" fmt={fmt} />
        </div>
      </div>
      {noPayment ? (
        <div style={{ ...small, marginTop: 10 }}>
          Hay {fmt.n(ped.sinDato.n)} pedidos sin forma de pago registrada. Se completa al recargar el histórico de Pancake en Integraciones.
        </div>
      ) : null}
    </div>
  );
}

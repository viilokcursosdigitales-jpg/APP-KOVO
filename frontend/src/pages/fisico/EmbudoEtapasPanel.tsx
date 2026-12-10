import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, Eraser, FlaskConical, Gauge, MessageSquareText, Tag, Tags } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { ds } from '../../design-system/ds';
import { sendJson } from '../../fisico/data';
import type { Fmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { panel, small, toolbarBtn } from '../../whop/whopShared';
import { EmbudoStagesEditor, type StageDef } from './EmbudoStagesEditor';
import { TagIcon, TagSelect, tagKey } from './EmbudoTagFilter';
import { CrmAutoFields, CrmDetectFields, fetchCrm, suggestMap, type CrmData } from './EmbudoCrmFields';

/* Embudo de conversación de WhatsApp por etapas (etiquetas de Pancake / Botcake). */

/** Etapas base (inicio, interesado, oferta, datos, link_pago, captura_pago, confirmado_ce) o propias (x_…). */
type StageKey = string;
type Stage = StageDef & { tags: string[]; source: 'etiqueta' | 'auto' | 'pos' | 'sin_etiqueta' | 'crm'; pasaron: number; ahora: number };
type Pair = { from: string; to: string; fromLabel: string; toLabel: string; num: number; den: number; goal: [number, number] | null };
type Segment = 'todos' | 'mayorista' | 'detal';
type RuleKey = 'bank_words' | 'gateways' | 'offer_words' | 'interest_words' | 'data_words' | 'cod_words' | 'capture_words';
type Rules = Record<RuleKey, string[]>;
type Money = { n: number; total: number; confirmados?: number; guias?: number; despachados?: number; entregados?: number; devueltos?: number; totalEntregado?: number };
type TestPhone = { phone: string; label?: string; reset_at?: string | null };

const PHONE_PREFIXES: Array<[string, string]> = [
  ['57', 'Colombia'],
  ['593', 'Ecuador'],
  ['52', 'México'],
  ['51', 'Perú'],
  ['56', 'Chile'],
  ['54', 'Argentina'],
  ['58', 'Venezuela'],
  ['507', 'Panamá'],
  ['506', 'Costa Rica'],
  ['502', 'Guatemala'],
  ['503', 'El Salvador'],
  ['504', 'Honduras'],
  ['505', 'Nicaragua'],
  ['591', 'Bolivia'],
  ['595', 'Paraguay'],
  ['598', 'Uruguay'],
  ['1', 'EE. UU. / Puerto Rico / Rep. Dominicana'],
  ['34', 'España'],
];

/** Número completo (solo dígitos, con indicativo). Con «+» se respeta lo escrito; si no, se usa el indicativo elegido. */
function fullPhone(raw: string, prefix: string): string {
  const t = raw.trim();
  const digits = t.replace(/\D/g, '');
  if (t.startsWith('+')) return digits;
  if (t.startsWith('00')) return digits.slice(2);
  return `${prefix}${digits.replace(/^0+/, '')}`;
}
type AutoTagStatus = { at: string; tagged: number; pending?: number; missing?: string[]; failed?: number; error?: string; pagesWithoutTags?: string[] };
type AutoTag = { enabled: boolean; remove_prev: boolean; enabled_at?: string | null; tags: Partial<Record<StageKey, string>>; status?: AutoTagStatus | null };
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
  autotag?: AutoTag;
  lastSyncAt?: string | null;
  testPhones?: TestPhone[];
  countryCode?: string;
  pedidos?: { anticipado: Money; contraEntrega: Money; sinDato: Money };
  pedidosSinChat?: number;
  datosConPedido?: number;
  nuevosConPedido?: number;
  allStages?: Stage[];
  pairs?: Pair[];
  segmentos?: { mayorista: number; detal: number };
  wholesaleTags?: string[];
  useCod?: boolean;
  kpiGoals?: Partial<KpiGoals>;
  crmOn?: boolean;
  crmBoard?: boolean;
};
type KpiKey = 'pedido' | 'total' | 'guia' | 'confirmado' | 'entrega';
type KpiGoals = Record<KpiKey, [number, number]>;
export type ConfigSection = 'kpis' | 'palabras' | 'etiquetas' | 'autotag' | 'prueba';

const SECTIONS: Array<{ id: ConfigSection; label: string; icon: typeof Tag; intro: string }> = [
  { id: 'kpis', label: 'KPIs control embudo', icon: Gauge, intro: 'Define las etapas de este negocio y la meta de cada paso.' },
  {
    id: 'palabras',
    label: 'Detección automática (palabras clave)',
    icon: MessageSquareText,
    intro: 'KOVO lee los mensajes de WhatsApp y detecta cada etapa solo. Ajusta aquí tus cuentas, pasarelas y las palabras que usas.',
  },
  {
    id: 'etiquetas',
    label: 'Detección automática (etiquetas)',
    icon: Tag,
    intro: 'Si tu equipo o Botcake ponen etiquetas en Pancake, úsalas para contar las etapas. Una etapa base sin etiqueta se detecta sola.',
  },
  {
    id: 'autotag',
    label: 'Etiquetas en Pancake automáticamente',
    icon: Tags,
    intro: 'Cuando KOVO detecte que un chat llegó a una etapa, le pone en Pancake la etiqueta que elijas, en menos de un minuto. Solo a chats con actividad desde que lo actives, y nunca hace retroceder un chat.',
  },
  {
    id: 'prueba',
    label: 'Números de prueba',
    icon: FlaskConical,
    intro: 'Los números con los que pruebas el bot. Con «Limpiar chat» vuelven a empezar como cliente nuevo: se les quitan las etiquetas de etapa y sus datos anteriores salen del embudo y de los pedidos. Los mensajes siguen en el chat.',
  },
];

/** Con el CRM conectado, las dos secciones de etiquetas van por el Estado del Lead. */
const CRM_SECTIONS: Partial<Record<ConfigSection, { label: string; intro: string }>> = {
  etiquetas: {
    label: 'Detección automática (Estado del Lead)',
    intro: 'Cuando tu equipo cambia el Estado del Lead en el CRM, KOVO cuenta esa etapa. Una etapa base sin estado se detecta sola leyendo el chat.',
  },
  autotag: {
    label: 'Estado del Lead automáticamente',
    intro: 'Cuando KOVO detecte que un chat llegó a una etapa, le cambia el Estado del Lead en el CRM. Solo a chats con actividad desde que lo actives, y nunca hace retroceder un lead.',
  },
};

const RULE_LABELS: Record<RuleKey, { label: string; hint: string }> = {
  interest_words: { label: 'Palabras de interés', hint: 'Si el cliente escribe alguna (precio, cuánto, me interesa…), pasa a «Interesado».' },
  data_words: {
    label: 'Palabras de datos de entrega',
    hint: 'El cliente escribe 2 o más de estas palabras, o 1 en un mensaje largo con números (dirección o teléfono): pasa a «Datos enviados». También cuenta un pedido creado en el POS.',
  },
  bank_words: {
    label: 'Cuentas bancarias',
    hint: 'Si la tienda envía un banco o tipo de cuenta junto al número, cuenta como «cuentas o link de pago enviado». Agrega aquí tus bancos.',
  },
  gateways: { label: 'Pasarelas o links de pago', hint: 'Si la tienda envía un enlace con alguna de estas palabras, cuenta como «link de pago enviado».' },
  offer_words: { label: 'Palabras de oferta', hint: 'Además de cualquier precio ($ o COP/USD), cuentan como oferta los mensajes de la tienda con estas palabras.' },
  capture_words: { label: 'Palabras de pago del cliente', hint: 'El cliente envía una imagen después del link, o escribe alguna de estas frases.' },
  cod_words: { label: 'Palabras de contra entrega', hint: 'Solo se usan si no hay POS conectado: se habla de contra entrega y el cliente responde.' },
};

/** Qué listas de palabras alimentan cada etapa base. */
const STAGE_RULES: Record<string, RuleKey[]> = {
  interesado: ['interest_words'],
  oferta: ['offer_words'],
  datos: ['data_words'],
  link_pago: ['bank_words', 'gateways'],
  captura_pago: ['capture_words'],
  confirmado_ce: ['cod_words'],
};

function sourceHint(s: Stage): string {
  if (s.source === 'etiqueta') return `Etiqueta: ${s.tags.join(', ')}`;
  if (s.source === 'crm') return 'Estado del Lead en el CRM';
  if (s.source === 'pos') return 'Pedidos confirmados en el POS';
  if (s.source === 'sin_etiqueta') return 'Etapa propia: asígnale palabras o etiqueta';
  if (s.key === 'inicio') return 'Automático: el cliente escribió';
  if (s.key === 'datos') return 'Automático: chat o pedido en el POS';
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

const DEFAULT_KPI_GOALS: KpiGoals = { pedido: [90, 75], total: [15, 8], guia: [97, 90], confirmado: [90, 80], entrega: [80, 70] };
/** [meta, texto, solo con contra entrega] */
const KPI_ROWS: Array<[KpiKey, string, boolean]> = [
  ['pedido', 'Datos enviados → pedido', false],
  ['total', 'Nuevos → pedido', false],
  ['guia', 'Pedido → guía generada', false],
  ['confirmado', 'Pedido → confirmado (contra entrega)', true],
  ['entrega', 'Entrega (contra entrega)', true],
];

const pctOf = (v: number, base: number) => (base > 0 ? (v / base) * 100 : 0);

function StageConfig({
  data,
  section,
  onSection,
  onSaved,
  onClose,
}: {
  data: EtapasData;
  section: ConfigSection;
  onSection: (s: ConfigSection) => void;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [goals, setGoals] = useState<KpiGoals>(() => ({ ...DEFAULT_KPI_GOALS, ...(data.kpiGoals || {}) }));
  const [savedMsg, setSavedMsg] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const allStages = data.allStages || data.stages;
  const [defs, setDefs] = useState<StageDef[]>(() => allStages.map(({ key, label, branch, segment, hidden, goal, custom, words, by }) => ({ key, label, branch, segment, hidden, goal, custom, words, by })));
  const [wholesaleTag, setWholesaleTag] = useState(() => (data.wholesaleTags || ['MAYORISTA']).join(', '));
  const [useCod, setUseCod] = useState(data.useCod !== false);
  const [draft, setDraft] = useState<Record<StageKey, string[]>>(() => {
    const d = {} as Record<StageKey, string[]>;
    for (const s of allStages) d[s.key] = [...(data.config[s.key] || [])];
    return d;
  });
  const [input, setInput] = useState<Record<string, string>>({});
  const [rules, setRules] = useState<Rules>(() => ({
    bank_words: [],
    gateways: [],
    offer_words: [],
    interest_words: [],
    data_words: [],
    cod_words: [],
    capture_words: [],
    ...(data.rules || {}),
  }));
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
  const patchDef = (key: string, p: Partial<StageDef>) => setDefs((l) => l.map((s) => (s.key === key ? { ...s, ...p } : s)));
  const addStageWord = (s: StageDef) => {
    const w = (input[`w_${s.key}`] || '').trim().toLowerCase();
    if (!w) return;
    if (!(s.words || []).includes(w)) patchDef(s.key, { words: [...(s.words || []), w] });
    setInput((i) => ({ ...i, [`w_${s.key}`]: '' }));
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [auto, setAuto] = useState<AutoTag>(() => ({ enabled: false, remove_prev: true, ...(data.autotag || {}), tags: { ...(data.autotag?.tags || {}) } }));
  const [autoTouched, setAutoTouched] = useState(false);
  const [pancakeTags, setPancakeTags] = useState<string[] | null>(null);
  const [tagsError, setTagsError] = useState('');
  const [colors, setColors] = useState<Record<string, string | null>>({});
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await apiFetch('/api/pancake/etapas/etiquetas');
        const j = (await r.json().catch(() => ({}))) as { tags?: Array<{ text: string; color?: string | null }>; error?: string };
        if (!r.ok) throw new Error(j.error || 'No se pudieron leer las etiquetas de Pancake');
        if (alive) {
          setPancakeTags((j.tags || []).map((t) => t.text));
          setColors(Object.fromEntries((j.tags || []).map((t) => [tagKey(t.text), t.color || null])));
        }
      } catch (e) {
        if (alive) {
          setTagsError((e as Error).message);
          setPancakeTags(data.tags.map((t) => t.text));
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [data.tags]);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const syncNow = async () => {
    setSyncing(true);
    setSyncMsg('');
    try {
      const r = await sendJson<{ autoTagged?: number; analyzed?: number; posError?: string }>('/api/pancake/sync', 'POST');
      const pos = r.posError ? ` Los pedidos del POS no se actualizaron (${r.posError}): revisa la API key del POS en Integraciones → Pancake.` : '';
      setSyncMsg(`Listo: ${r.analyzed ?? 0} chats leídos y ${r.autoTagged ?? 0} etiquetados.${pos}`);
    } catch (e) {
      setSyncMsg((e as Error).message);
    } finally {
      setSyncing(false);
    }
  };
  const [phones, setPhones] = useState<TestPhone[]>(() => [...(data.testPhones || [])]);
  const [prefix, setPrefix] = useState(() => String(data.countryCode || '57').replace(/\D/g, '') || '57');
  const [phonesTouched, setPhonesTouched] = useState(false);
  const [clearing, setClearing] = useState('');
  const [phoneMsg, setPhoneMsg] = useState('');
  const addPhone = () => {
    const raw = (input.test_phone || '').trim();
    const full = fullPhone(raw, prefix);
    if (raw.replace(/\D/g, '').length < 7 || full.length < 10 || full.length > 15) {
      setPhoneMsg('Escribe el número completo, por ejemplo 3001234567, o con indicativo: +57 300 123 4567.');
      return;
    }
    if (!phones.some((p) => p.phone === full)) setPhones((l) => [...l, { phone: full, reset_at: null }]);
    setPhonesTouched(true);
    setPhoneMsg('');
    setInput((i) => ({ ...i, test_phone: '' }));
  };
  const clearChat = async (phone: string) => {
    if (!window.confirm(`¿Limpiar el chat de ${phone}?\n\nSe le quitan las etiquetas de etapa en Pancake y sus datos anteriores salen de las métricas. El próximo mensaje cuenta como un cliente nuevo. Los mensajes no se borran del chat.`)) return;
    setClearing(phone);
    setPhoneMsg('');
    try {
      const r = await sendJson<{ phone: string; conversations: number; tagsRemoved: number; ordersExcluded: number; errors?: string[] }>(
        '/api/pancake/etapas/prueba/limpiar',
        'POST',
        { phone: `+${phone}` },
      );
      const now = new Date().toISOString();
      setPhones((l) => {
        const i = l.findIndex((p) => p.phone === phone || p.phone === r.phone);
        if (i < 0) return [...l, { phone: r.phone, reset_at: now }];
        return l.map((p, j) => (j === i ? { ...p, phone: r.phone, reset_at: now } : p));
      });
      const extra = r.errors && r.errors.length ? ` Avisos: ${r.errors.join(' · ')}` : '';
      setPhoneMsg(
        r.conversations
          ? `Chat limpio: ${r.conversations} conversación(es), ${r.tagsRemoved} etiqueta(s) quitadas en Pancake y ${r.ordersExcluded} pedido(s) fuera de las métricas.${extra}`
          : `No hay conversaciones guardadas con ese número todavía. Cuando escriba, contará como cliente nuevo.${extra}`,
      );
    } catch (e) {
      setPhoneMsg((e as Error).message);
    } finally {
      setClearing('');
    }
  };
  const st = data.autotag?.status;
  const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  const patchAuto = (p: Partial<AutoTag>) => {
    setAuto((a) => ({ ...a, ...p }));
    setAutoTouched(true);
  };
  const setAutoTag = (k: StageKey, v: string) => {
    setAuto((a) => {
      const tags = { ...a.tags };
      if (v) tags[k] = v;
      else delete tags[k];
      return { ...a, tags };
    });
    setAutoTouched(true);
  };

  const add = (k: StageKey, raw: string) => {
    const t = raw.trim();
    if (!t) return;
    setDraft((d) => ({ ...d, [k]: (d[k] || []).some((x) => x.toUpperCase() === t.toUpperCase()) ? d[k] : [...(d[k] || []), t] }));
    setInput((i) => ({ ...i, [k]: '' }));
  };
  const remove = (k: StageKey, t: string) => setDraft((d) => ({ ...d, [k]: (d[k] || []).filter((x) => x !== t) }));

  // Pancake CRM: undefined = cargando, null = sin conectar (se usan etiquetas)
  const [crm, setCrm] = useState<CrmData | null | undefined>(undefined);
  const [crmMap, setCrmMap] = useState<Record<string, string>>({});
  const [crmDetect, setCrmDetect] = useState<Record<string, string[]>>({});
  const [crmAuto, setCrmAuto] = useState(true);
  const [crmTouched, setCrmTouched] = useState(false);
  useEffect(() => {
    let alive = true;
    void fetchCrm()
      .catch(() => null)
      .then((c) => {
        if (!alive) return;
        if (c) {
          const map = Object.keys(c.map).length ? c.map : suggestMap(allStages, c.statuses);
          setCrmMap(map);
          setCrmDetect(Object.keys(c.detect).length ? c.detect : Object.fromEntries(Object.entries(map).map(([k, id]) => [k, [id]])));
          setCrmAuto(c.enabled ? c.toCrm : false);
        }
        setCrm(c);
      });
    return () => {
      alive = false;
    };
    // Se lee una vez al abrir la configuración
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const snapshot = JSON.stringify([defs, wholesaleTag, useCod, goals, draft, rules, auto.enabled, auto.remove_prev, auto.tags, phones.map((p) => p.phone), crmMap, crmDetect, crmAuto]);
  useEffect(() => {
    if (crm !== undefined) setSavedSnapshot((s) => s || snapshot);
  }, [snapshot, crm]);
  const dirty = Boolean(savedSnapshot) && savedSnapshot !== snapshot;
  const close = () => {
    if (!dirty || window.confirm('Tienes cambios sin guardar. ¿Salir sin guardarlos?')) onClose();
  };

  const save = async () => {
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      if (!crm && auto.enabled && !Object.keys(auto.tags).length) throw new Error('Elige al menos una etiqueta para el etiquetado automático, o desactívalo.');
      if (defs.some((s) => !s.label.trim())) throw new Error('Todas las etapas necesitan un nombre.');
      await sendJson('/api/pancake/etapas', 'PUT', {
        stage_tags: Object.fromEntries(defs.map((s) => [s.key, draft[s.key] || []])),
        stage_config: { stages: defs, wholesale_tags: wholesaleTag.split(','), use_cod: useCod, kpi_goals: goals },
        ...(rulesTouched ? { stage_rules: rules } : {}),
        ...(phonesTouched ? { test_phones: phones.map((p) => `+${p.phone}`) } : {}),
        ...(!crm && autoTouched ? { stage_autotag: { enabled: auto.enabled, remove_prev: auto.remove_prev, tags: auto.tags } } : {}),
      });
      // Sin sincronización activa todavía, «Guardar cambios» también la activa
      if (crm && (crmTouched || !crm.enabled)) {
        const keys = new Set(defs.map((s) => s.key));
        const map = Object.fromEntries(Object.entries(crmMap).filter(([k, v]) => v && keys.has(k)));
        const detect = Object.fromEntries(Object.entries(crmDetect).filter(([k, v]) => v.length && keys.has(k)));
        const next = await sendJson<CrmData>('/api/pancake/crm', 'PUT', {
          enabled: Boolean(Object.keys(map).length || Object.keys(detect).length),
          to_crm: crmAuto,
          map,
          detect,
        });
        setCrm(next);
        setCrmTouched(false);
      }
      setRulesTouched(false);
      setPhonesTouched(false);
      setAutoTouched(false);
      setSavedSnapshot(snapshot);
      setSavedMsg('Cambios guardados.');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const ruleRow = (k: RuleKey) => (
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
  );
  const byLead = crm ? true : crm === undefined && Boolean(data.crmOn);
  const sections = SECTIONS.map((x) => (byLead ? { ...x, ...CRM_SECTIONS[x.id] } : x));
  const current = sections.find((x) => x.id === section) || sections[0];
  const crmStages = defs.filter((s) => !s.hidden && (useCod || s.branch !== 'contra_entrega'));
  const crmLoading = <div style={small}>{crm === undefined ? 'Leyendo los estados del CRM…' : ''}</div>;
  const crmError = crm?.error ? <Notice tone="bad">{crm.error}</Notice> : null;
  const setGoal = (k: KpiKey, idx: 0 | 1, raw: string) =>
    setGoals((g) => {
      const next: [number, number] = [g[k][0], g[k][1]];
      next[idx] = Math.max(0, Math.min(100, Math.round(Number(raw) || 0)));
      return { ...g, [k]: next };
    });

  return (
    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <datalist id="kv-pancake-tags">
        {[...new Set([...(pancakeTags || []), ...data.tags.map((t) => t.text)])].map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      <nav aria-label="Configuraciones del embudo" style={{ ...panel, flex: '0 1 290px', minWidth: 240, padding: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <button type="button" onClick={close} style={{ ...toolbarBtn, display: 'inline-flex', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginBottom: 6 }}>
          <ArrowLeft size={14} aria-hidden />
          Volver al embudo
        </button>
        <div style={{ fontSize: 18, fontWeight: 800, color: ds.textPrimary, padding: '2px 8px 8px' }}>Configuraciones</div>
        {sections.map(({ id, label: text, icon: Icon }) => {
          const on = id === current.id;
          return (
            <button
              key={id}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => onSection(id)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', padding: '11px 12px', borderRadius: 8, border: 0, cursor: 'pointer', fontSize: 13.5, fontWeight: on ? 700 : 500, background: on ? ds.brandBg : 'transparent', color: on ? ds.brand : ds.textPrimary }}
            >
              <Icon size={18} aria-hidden style={{ flex: '0 0 auto' }} />
              <span>{text}</span>
            </button>
          );
        })}
      </nav>

      <section style={{ ...panel, flex: '1 1 560px', minWidth: 0 }}>
        <h2 style={{ fontSize: 17, fontWeight: 800, color: ds.textPrimary, margin: '0 0 4px' }}>{current.label}</h2>
        <div style={{ ...small, marginBottom: 16 }}>{current.intro}</div>

        {current.id === 'kpis' ? (
          <>
            <EmbudoStagesEditor stages={defs} onChange={setDefs} />
            <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginBottom: 8 }}>Metas de pedidos y entrega (%)</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 18 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,260px) 70px 70px', gap: 8, fontSize: 11, color: ds.textMuted }}>
                <span>Paso</span>
                <span>Excelente</span>
                <span>Buena</span>
              </div>
              {KPI_ROWS.filter(([, , cod]) => useCod || !cod).map(([k, text]) => (
                <div key={k} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,260px) 70px 70px', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 13, color: ds.textPrimary }}>{text}</span>
                  {([0, 1] as const).map((idx) => (
                    <input
                      key={idx}
                      type="number"
                      min={0}
                      max={100}
                      value={goals[k][idx]}
                      aria-label={`${text}: ${idx === 0 ? 'excelente' : 'buena'}`}
                      onChange={(e) => setGoal(k, idx, e.target.value)}
                      style={{ padding: '5px 8px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary, minWidth: 0 }}
                    />
                  ))}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: ds.textPrimary, fontWeight: 600 }}>
                Etiqueta de mayoristas
                <input
                  value={wholesaleTag}
                  list="kv-pancake-tags"
                  onChange={(e) => setWholesaleTag(e.target.value)}
                  style={{ padding: '5px 8px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary, width: 180 }}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: ds.textPrimary, cursor: 'pointer' }}>
                <input type="checkbox" checked={useCod} onChange={(e) => setUseCod(e.target.checked)} />
                Este negocio vende contra entrega
              </label>
            </div>
          </>
        ) : null}

        {current.id === 'palabras' ? (
          <>
      {defs
              .filter((s) => useCod || s.branch !== 'contra_entrega')
              .map((s, n) => (
                <div key={s.key} style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: '12px 14px', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary }}>{`${n + 1}. ${s.label}`}</span>
                    <span style={{ fontSize: 11.5, color: ds.textMuted }}>
                      {[s.custom ? 'Etapa propia' : '', s.segment === 'mayorista' ? 'Solo mayorista' : s.segment === 'detal' ? 'Solo detal' : '', s.hidden ? 'Oculta' : '', (draft[s.key] || []).length ? 'Se está contando por etiqueta, no por palabras' : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  {s.custom ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: ds.textSecondary }}>
                        Quién escribe estas palabras
                        <select
                          value={s.by || 'tienda'}
                          onChange={(e) => patchDef(s.key, { by: e.target.value as StageDef['by'] })}
                          style={{ padding: '5px 8px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary }}
                        >
                          <option value="tienda">La tienda</option>
                          <option value="cliente">El cliente</option>
                          <option value="cualquiera">Cualquiera de los dos</option>
                        </select>
                      </label>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        <ChipList values={s.words || []} onRemove={(w) => patchDef(s.key, { words: (s.words || []).filter((x) => x !== w) })} />
                        <input
                          value={input[`w_${s.key}`] || ''}
                          placeholder="Agregar palabra o frase…"
                          onChange={(e) => setInput((i) => ({ ...i, [`w_${s.key}`]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addStageWord(s);
                            }
                          }}
                          style={{ flex: '0 1 200px', minWidth: 140, padding: '5px 8px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary }}
                        />
                        <button type="button" style={{ ...toolbarBtn, padding: '4px 10px', fontSize: 12 }} onClick={() => addStageWord(s)}>
                          Agregar
                        </button>
                      </div>
                    </div>
                  ) : STAGE_RULES[s.key] ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{STAGE_RULES[s.key].map(ruleRow)}</div>
                  ) : (
                    <div style={{ fontSize: 12, color: ds.textMuted }}>No necesita palabras: cuenta cuando el cliente escribe por primera vez.</div>
                  )}
                </div>
              ))}
            {rulesTouched ? <div style={{ fontSize: 12, color: ds.warningText }}>Al guardar, las conversaciones de los últimos 60 días se vuelven a analizar en la próxima sincronización.</div> : null}
          </>
        ) : null}

        {current.id === 'etiquetas' && byLead ? (
          crm ? (
            <>
              {crmError}
              <CrmDetectFields
                stages={crmStages}
                statuses={crm.statuses}
                value={crmDetect}
                onChange={(v) => {
                  setCrmDetect(v);
                  setCrmTouched(true);
                }}
              />
            </>
          ) : (
            crmLoading
          )
        ) : null}

        {current.id === 'etiquetas' && !byLead ? (
          <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {defs.map((s) => (
          <div key={s.key} style={{ display: 'grid', gridTemplateColumns: '190px minmax(0,1fr)', gap: 12, alignItems: 'center' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>{s.label}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              {(draft[s.key] || []).map((t) => (
                <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 8px', borderRadius: 999, background: ds.brandBg, color: ds.brand, fontSize: 12, fontWeight: 600 }}>
                  <TagIcon color={colors[tagKey(t)]} />
                  {t}
                  <button type="button" onClick={() => remove(s.key, t)} aria-label={`Quitar ${t}`} style={{ border: 0, background: 'none', cursor: 'pointer', color: ds.brand, padding: 0, fontSize: 14, lineHeight: 1 }}>
                    ×
                  </button>
                </span>
              ))}
              <TagSelect
                tags={(pancakeTags || []).filter((t) => !(draft[s.key] || []).some((x) => tagKey(x) === tagKey(t)))}
                colors={colors}
                value=""
                onChange={(t) => add(s.key, t)}
                emptyLabel="Agregar etiqueta…"
                ariaLabel={`Agregar etiqueta a ${s.label}`}
                disabled={pancakeTags == null}
                style={{ minWidth: 200 }}
              />
            </div>
          </div>
        ))}
      </div>
          </>
        ) : null}

        {current.id === 'autotag' && byLead ? (
          crm ? (
            <>
              {crmError}
              <CrmAutoFields
                stages={crmStages}
                crm={crm}
                enabled={crmAuto}
                onEnabled={(v) => {
                  setCrmAuto(v);
                  setCrmTouched(true);
                }}
                value={crmMap}
                onChange={(v) => {
                  setCrmMap(v);
                  setCrmTouched(true);
                }}
              />
            </>
          ) : (
            crmLoading
          )
        ) : null}

        {current.id === 'autotag' && !byLead ? (
          <>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: ds.textPrimary, cursor: 'pointer', marginBottom: 12 }}>
              <input type="checkbox" checked={auto.enabled} onChange={(e) => patchAuto({ enabled: e.target.checked })} />
              {auto.enabled ? 'Activado' : 'Desactivado'}
            </label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10, opacity: auto.enabled ? 1 : 0.55 }}>
        {defs.filter((s) => !s.hidden && (useCod || s.branch !== 'contra_entrega')).map((s) => (
          <div key={s.key} style={{ display: 'grid', gridTemplateColumns: '190px minmax(0,260px)', gap: 12, alignItems: 'center' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>
              {s.label}
              <div style={{ fontSize: 11, fontWeight: 400, color: ds.textMuted }}>
                {[
                  s.segment === 'mayorista' ? 'Solo mayorista' : s.segment === 'detal' ? 'Solo detal' : '',
                  s.custom && !(s.words || []).length ? 'Agrégale palabras clave para que KOVO la detecte' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <TagSelect
              tags={pancakeTags || []}
              colors={colors}
              value={auto.tags[s.key] || ''}
              onChange={(t) => setAutoTag(s.key, t)}
              emptyLabel={pancakeTags == null ? 'Cargando etiquetas…' : 'No etiquetar'}
              ariaLabel={`Etiqueta de ${s.label}`}
              disabled={!auto.enabled || pancakeTags == null || (s.custom && !(s.words || []).length)}
              style={{ width: '100%', maxWidth: 'none', padding: '5px 10px' }}
            />
            {auto.tags[s.key] && pancakeTags?.length && !pancakeTags.some((t) => tagKey(t) === tagKey(auto.tags[s.key] || '')) ? (
              <span style={{ gridColumn: 2, fontSize: 11, color: ds.warningText }}>Esta etiqueta no está en Pancake</span>
            ) : null}
          </div>
        ))}
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: ds.textSecondary, cursor: auto.enabled ? 'pointer' : 'default', marginTop: 4 }}>
          <input type="checkbox" checked={auto.remove_prev} disabled={!auto.enabled} onChange={(e) => patchAuto({ remove_prev: e.target.checked })} />
          Quitar la etiqueta de la etapa anterior (cada chat queda solo con la etiqueta de su etapa actual)
        </label>
        {tagsError ? <div style={{ fontSize: 12, color: ds.warningText }}>{`${tagsError}. Se muestran las etiquetas vistas en tus chats.`}</div> : null}
      </div>
      {data.autotag?.enabled ? (
        <div style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 8, padding: 10, background: ds.bgCard, fontSize: 12, color: ds.textSecondary, marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div>
            KOVO revisa los chats de WhatsApp cada minuto y pone las etiquetas. Los pedidos del POS se actualizan cada 30 minutos (última sincronización
            completa: <b>{when(data.lastSyncAt)}</b>).
          </div>
          {st ? (
            <div>
              Último etiquetado ({when(st.at)}): <b>{st.tagged}</b> chats etiquetados de {st.pending ?? 0} pendientes
              {st.failed ? ` · ${st.failed} fallos` : ''}.
            </div>
          ) : (
            <div>Todavía no se ha aplicado ninguna etiqueta.</div>
          )}
          {st?.missing?.length ? <div style={{ color: ds.warningText }}>{`Estas etiquetas no existen en la página de WhatsApp del chat: ${st.missing.join(', ')}. Créalas en esa página de Pancake.`}</div> : null}
          {st?.pagesWithoutTags?.length ? <div style={{ color: ds.warningText }}>{`No se pudieron leer las etiquetas de ${st.pagesWithoutTags.length} página(s) de WhatsApp. Revisa su token en Integraciones → Pancake.`}</div> : null}
          {st?.error ? <div style={{ color: ds.warningText }}>{`Error: ${st.error}`}</div> : null}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <button type="button" style={{ ...toolbarBtn, padding: '4px 10px', fontSize: 12 }} onClick={() => void syncNow()} disabled={syncing}>
              {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </button>
            {syncMsg ? <span>{syncMsg}</span> : null}
          </div>
        </div>
      ) : null}
      <div style={{ fontSize: 12, color: ds.textMuted, marginBottom: 18 }}>
        Si usas estas etiquetas para activar flujos de Botcake, pruébalo primero con un chat tuyo.
      </div>
          </>
        ) : null}

        {current.id === 'prueba' ? (
          <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
        {phones.map((p) => (
          <div key={p.phone} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '6px 10px', border: `1px solid ${ds.borderCard}`, borderRadius: 8, background: ds.bgCard }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary, fontVariantNumeric: 'tabular-nums' }}>+{p.phone}</span>
            <span style={{ fontSize: 11.5, color: ds.textMuted }}>{p.reset_at ? `Limpiado el ${when(p.reset_at)}` : 'Sin limpiar'}</span>
            <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => void clearChat(p.phone)}
                disabled={Boolean(clearing)}
                title="Quita sus etiquetas de etapa y sus datos anteriores de las métricas"
                style={{ ...toolbarBtn, padding: '4px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Eraser size={14} aria-hidden />
                {clearing === p.phone ? 'Limpiando…' : 'Limpiar chat'}
              </button>
              <button
                type="button"
                aria-label={`Quitar ${p.phone} de los números de prueba`}
                title="Quitar de la lista (no borra nada)"
                onClick={() => {
                  setPhones((l) => l.filter((x) => x.phone !== p.phone));
                  setPhonesTouched(true);
                }}
                style={{ ...toolbarBtn, padding: '4px 8px', fontSize: 12 }}
              >
                ×
              </button>
            </span>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            aria-label="Indicativo del país"
            style={{ padding: '5px 6px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary }}
          >
            {(PHONE_PREFIXES.some(([c]) => c === prefix) ? PHONE_PREFIXES : [[prefix, ''] as [string, string], ...PHONE_PREFIXES]).map(([code, name]) => (
              <option key={code} value={code}>{`+${code} ${name}`}</option>
            ))}
          </select>
          <input
            value={input.test_phone || ''}
            placeholder="Número de WhatsApp, ej.: 3001234567"
            inputMode="tel"
            onChange={(e) => setInput((i) => ({ ...i, test_phone: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addPhone();
              }
            }}
            style={{ flex: '0 1 240px', minWidth: 160, padding: '5px 8px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12, background: ds.bgCard, color: ds.textPrimary }}
          />
          <button type="button" style={{ ...toolbarBtn, padding: '4px 10px', fontSize: 12 }} onClick={addPhone}>
            Agregar número
          </button>
        </div>
        {phonesTouched ? <div style={{ fontSize: 12, color: ds.warningText }}>Pulsa «Guardar cambios» para guardar la lista.</div> : null}
        {phoneMsg ? <div style={{ fontSize: 12, color: ds.textSecondary }}>{phoneMsg}</div> : null}
      </div>
          </>
        ) : null}

        {error ? (
          <div style={{ marginTop: 10 }}>
            <Notice tone="bad">{error}</Notice>
          </div>
        ) : null}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'center', marginTop: 18, paddingTop: 12, borderTop: `1px solid ${ds.borderCard}` }}>
          <span role="status" style={{ fontSize: 12, color: dirty ? ds.warningText : ds.successText }}>{dirty ? 'Tienes cambios sin guardar.' : savedMsg}</span>
          <button type="button" style={{ ...toolbarBtn, background: ds.brand, color: ds.textOnBrand, borderColor: ds.brand, fontWeight: 600 }} onClick={() => void save()} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </section>
    </div>
  );
}

/* ---------- Gráficos ---------- */

const STAGE_SHADES: Record<string, string> = {
  inicio: '#dbe7fd',
  interesado: '#b9d0fa',
  oferta: '#8cb1f3',
  datos: '#5a8ce8',
  link_pago: '#1d5bd8',
  captura_pago: '#0f3fa8',
  confirmado_ce: '#d97706',
};
const PAY_COLORS = { anticipado: '#1d5bd8', contraEntrega: '#d97706', sinDato: '#94a3b8' };

const box: CSSProperties = { border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: '12px 14px', minWidth: 0 };
const boxTitle: CSSProperties = { fontSize: 13, fontWeight: 700, color: ds.textPrimary, marginBottom: 10 };

/** Columnas de la tabla de etapas: etapa, barra, [Ahora], cantidad, % entre etapas y % del total. */
const stageColumns = (withNow: boolean) => `170px minmax(40px,1fr)${withNow ? ' 48px' : ''} 56px 62px 62px`;

function FunnelRow({
  label,
  hint,
  value,
  base,
  max,
  color,
  fmt,
  strong,
  baseLabel = 'de los nuevos',
  now,
  step,
}: {
  /** Tabla de etapas: cantidad de la etapa anterior; null deja los porcentajes en blanco. */
  step?: number | null;
  /** Columna «Ahora» (embudo contado sobre el CRM): null deja el hueco. */
  now?: number | null;
  label: string;
  hint?: string;
  value: number;
  base: number;
  max: number;
  color: string;
  fmt: Fmt;
  strong?: boolean;
  baseLabel?: string;
}) {
  const w = max > 0 ? Math.max(value > 0 ? 2 : 0, (value / max) * 100) : 0;
  return (
    <div
      className="kv-cycle-row"
      title={`${label}: ${fmt.n(value)}${step ? ` · ${fmt.pct(pctOf(value, step), 0)} de la etapa anterior` : ''}${base > 0 && step !== null ? ` · ${fmt.pct(pctOf(value, base), 0)} ${baseLabel}` : ''}`}
      style={{ display: 'grid', gridTemplateColumns: step !== undefined ? stageColumns(now !== undefined) : now === undefined ? '170px minmax(0,1fr) 48px 42px' : '170px minmax(0,1fr) 52px 48px 42px', alignItems: 'center', gap: 10, padding: '4px 6px', borderRadius: 6 }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: strong ? 700 : 600, color: ds.textPrimary, lineHeight: 1.25 }}>{label}</div>
        {hint ? <div style={{ fontSize: 10.5, color: ds.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{hint}</div> : null}
      </div>
      <div style={{ height: 14, background: ds.bgSubtle, borderRadius: 4 }}>
        <div className="kv-cycle-band" style={{ width: `${w}%`, height: '100%', background: color, borderRadius: '0 4px 4px 0', transition: 'width .3s' }} />
      </div>
      {now === undefined ? null : <div style={{ textAlign: 'right', fontSize: 14, fontWeight: 800, color: ds.brand }}>{now === null ? '' : fmt.n(now)}</div>}
      <div style={{ textAlign: 'right', fontSize: 14, fontWeight: 700, color: ds.textPrimary }}>{fmt.n(value)}</div>
      {step === undefined ? (
        <div style={{ textAlign: 'right', fontSize: 11.5, color: ds.textMuted }}>{base > 0 ? fmt.pct(pctOf(value, base), 0) : '—'}</div>
      ) : (
        <>
          <div style={{ textAlign: 'right', fontSize: 13, fontWeight: 700, color: ds.textPrimary }}>{step === null ? '' : step > 0 ? fmt.pct(pctOf(value, step), 0) : '—'}</div>
          <div style={{ textAlign: 'right', fontSize: 12, color: ds.textMuted }}>{step === null ? '' : base > 0 ? fmt.pct(pctOf(value, base), 0) : '—'}</div>
        </>
      )}
    </div>
  );
}

type Seg = { label: string; value: number; color: string; extra?: string };

function Donut({ segs, center, sub, fmt }: { segs: Seg[]; center: string; sub: string; fmt: Fmt }) {
  const total = segs.reduce((a, s) => a + s.value, 0);
  const R = 46;
  const C = 2 * Math.PI * R;
  const gap = total > 0 && segs.filter((s) => s.value > 0).length > 1 ? 2.5 : 0;
  let acc = 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      <svg width={116} height={116} viewBox="0 0 116 116" role="img" aria-label={segs.map((s) => `${s.label}: ${s.value}`).join(', ')} style={{ flex: '0 0 auto' }}>
        <circle cx={58} cy={58} r={R} fill="none" stroke={ds.bgSubtle} strokeWidth={14} />
        {total > 0
          ? segs.map((s) => {
              if (s.value <= 0) return null;
              const len = (s.value / total) * C;
              const dash = Math.max(0.5, len - gap);
              const el = (
                <circle key={s.label} cx={58} cy={58} r={R} fill="none" stroke={s.color} strokeWidth={14} strokeDasharray={`${dash} ${C - dash}`} strokeDashoffset={-acc} transform="rotate(-90 58 58)">
                  <title>{`${s.label}: ${fmt.n(s.value)} · ${fmt.pct((s.value / total) * 100, 0)}`}</title>
                </circle>
              );
              acc += len;
              return el;
            })
          : null}
        <text x={58} y={56} textAnchor="middle" style={{ fontSize: 20, fontWeight: 800, fill: 'var(--color-text-primary)' }}>
          {center}
        </text>
        <text x={58} y={73} textAnchor="middle" style={{ fontSize: 10, fill: 'var(--color-text-muted)' }}>
          {sub}
        </text>
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: '1 1 140px', minWidth: 0 }}>
        {segs.map((s) => (
          <div key={s.label} style={{ display: 'grid', gridTemplateColumns: '10px minmax(0,1fr) auto', gap: 7, alignItems: 'center', fontSize: 12 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color }} />
            <span style={{ color: ds.textSecondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={s.extra ? `${s.label} · ${s.extra}` : s.label}>
              {s.label}
            </span>
            <span style={{ color: ds.textPrimary, fontWeight: 700 }}>
              {fmt.n(s.value)} <span style={{ color: ds.textMuted, fontWeight: 400 }}>{total > 0 ? fmt.pct((s.value / total) * 100, 0) : ''}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Semáforo de las tasas: [desde cuánto es excelente, desde cuánto es buena]. Todas las metas las define cada negocio
   en «Configurar etapas»; estas son las de partida para pedidos y entrega. */
/** Con menos casos que esto, el porcentaje todavía cambia mucho con cada persona. */
const MIN_SAMPLE = 20;
const LEVELS = {
  excelente: { label: 'Excelente', color: '#16a34a' },
  buena: { label: 'Buena', color: '#d97706' },
  mala: { label: 'Mala', color: '#dc2626' },
};

function RateRing({ label, num, den, range, fmt }: { label: string; num: number; den: number; range?: [number, number] | null; fmt: Fmt }) {
  const pct = den > 0 ? Math.min(100, (num / den) * 100) : 0;
  const [top, ok] = range || [0, 0];
  const level = range && den > 0 ? LEVELS[Math.round(pct) >= top ? 'excelente' : Math.round(pct) >= ok ? 'buena' : 'mala'] : null;
  const few = den > 0 && den < MIN_SAMPLE;
  const color = level?.color || ds.brand;
  const R = 22;
  const C = 2 * Math.PI * R;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }} title={`${label}: ${fmt.n(num)} de ${fmt.n(den)}${range ? `\nExcelente: ${top} % o más · Buena: desde ${ok} % · Mala: menos de ${ok} %` : '\nSin meta definida'}`}>
      <svg width={56} height={56} viewBox="0 0 56 56" style={{ flex: '0 0 auto' }} aria-hidden>
        <circle cx={28} cy={28} r={R} fill="none" stroke={ds.bgSubtle} strokeWidth={6} />
        {pct > 0 ? (
          <circle cx={28} cy={28} r={R} fill="none" stroke={color} strokeWidth={6} strokeLinecap="round" strokeDasharray={`${(pct / 100) * C} ${C}`} transform="rotate(-90 28 28)" />
        ) : null}
        <text x={28} y={32} textAnchor="middle" style={{ fontSize: 11.5, fontWeight: 800, fill: 'var(--color-text-primary)' }}>
          {den > 0 ? `${Math.round(pct)}%` : '—'}
        </text>
      </svg>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: ds.textPrimary, lineHeight: 1.25 }}>{label}</div>
        <div style={{ fontSize: 11, color: ds.textMuted }}>
          {fmt.n(num)} de {fmt.n(den)}
        </div>
        {level ? (
          <div style={{ fontSize: 11, fontWeight: 700, color }}>
            {level.label}
            {few ? <span style={{ fontWeight: 400, color: ds.textMuted }}> · pocos datos</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function EmbudoEtapasPanel({
  since,
  until,
  reloadKey,
  fmt,
  config,
  onConfig,
}: {
  since: string;
  until: string;
  reloadKey: number;
  fmt: Fmt;
  /** Sección de configuración abierta; null = se ven las métricas. */
  config: ConfigSection | null;
  onConfig: (s: ConfigSection | null) => void;
}) {
  const [data, setData] = useState<EtapasData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [segment, setSegment] = useState<Segment>('todos');
  const [tagFilter, setTagFilter] = useState('');
  const [channel, setChannel] = useState('');
  // Embudo del CRM: '' = todo el tablero, 'rango' = solo los creados en las fechas elegidas
  const [period, setPeriod] = useState('');
  // Colores de las etiquetas en Pancake
  const [tagColors, setTagColors] = useState<Record<string, string | null>>({});
  const connected = Boolean(data?.connected);
  useEffect(() => {
    if (!connected) return undefined;
    let alive = true;
    void (async () => {
      try {
        const r = await apiFetch('/api/pancake/etapas/etiquetas');
        const j = (await r.json()) as { tags?: Array<{ text: string; color?: string | null }> };
        if (r.ok && alive) setTagColors(Object.fromEntries((j.tags || []).map((t) => [tagKey(t.text), t.color || null])));
      } catch {
        /* sin colores: las etiquetas salen en gris */
      }
    })();
    return () => {
      alive = false;
    };
  }, [connected, reloadKey]);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      clearApiGetCache('/api/pancake/etapas');
      const qs = new URLSearchParams({ since, until, tz: String(new Date().getTimezoneOffset()), segment, ...(tagFilter ? { tag: tagFilter } : {}), ...(channel ? { channel } : {}), ...(period ? { period } : {}) });
      const r = await apiFetch(`/api/pancake/etapas?${qs.toString()}`);
      const j = (await r.json().catch(() => ({}))) as EtapasData & { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo leer el embudo de WhatsApp');
      setData(j);
    } catch (e) {
      if (!silent) setError((e as Error).message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [since, until, segment, tagFilter, channel, period]);

  // Con el CRM conectado el embudo se refresca solo mientras está a la vista
  const live = Boolean(data?.crmOn) && !config;
  useEffect(() => {
    if (!live) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [live, load]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Embudo de conversación · {data?.crmBoard ? 'CRM' : 'WhatsApp'}</span>
      {data?.connected ? <Pill tone="good">Pancake</Pill> : null}
      {data?.connected ? (
        <div role="group" aria-label="Tipo de cliente" style={{ display: 'inline-flex', gap: 4, marginLeft: 8 }}>
          {([
            ['todos', 'Todos'],
            ['detal', 'Detal'],
            ['mayorista', 'Mayorista'],
          ] as Array<[Segment, string]>).map(([id, text]) => (
            <button
              key={id}
              type="button"
              aria-pressed={segment === id}
              onClick={() => setSegment(id)}
              title={id === 'todos' ? 'Todos los chats' : `Números nuevos: ${data.segmentos?.[id] ?? 0} (etiqueta ${(data.wholesaleTags || []).join(', ')})`}
              style={{ ...toolbarBtn, padding: '4px 12px', fontSize: 12, ...(segment === id ? { background: ds.brand, color: ds.textOnBrand, borderColor: ds.brand, fontWeight: 600 } : {}) }}
            >
              {text}
            </button>
          ))}
        </div>
      ) : null}
      {data?.connected ? (
        <>
        {data.crmBoard ? (
          <select
            value={period}
            aria-label="Qué prospectos contar"
            onChange={(e) => setPeriod(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${ds.borderCard}`, fontSize: 12.5, background: ds.bgCard, color: ds.textPrimary }}
          >
            <option value="">Todo el tablero</option>
            <option value="rango">Creados en el rango</option>
          </select>
        ) : null}
        {data.crmBoard ? (
          <select
            value={channel}
            aria-label="Filtrar por canal"
            onChange={(e) => setChannel(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${ds.borderCard}`, fontSize: 12.5, background: ds.bgCard, color: ds.textPrimary }}
          >
            <option value="">Todos los canales</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="tiktok">TikTok</option>
          </select>
        ) : null}
        <TagSelect
          tags={(data.tags || []).map((t) => t.text)}
          colors={tagColors}
          value={tagFilter}
          onChange={setTagFilter}
          emptyLabel="Todas las etiquetas"
          ariaLabel="Filtrar por etiqueta"
          title="Solo los chats que tienen esa etiqueta en Pancake"
          highlight
        />
        </>
      ) : null}
      {data?.connected && loading ? <span style={{ fontSize: 12, color: ds.textMuted }}>Cargando…</span> : null}
      {data?.connected ? (
        <button type="button" style={{ ...toolbarBtn, marginLeft: 'auto' }} onClick={() => onConfig('kpis')}>
          Configurar etapas
        </button>
      ) : null}
    </div>
  );

  if (error || !data || !data.connected) {
    return (
      <div style={panel}>
        {header}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        {!error && !data ? <div style={small}>{loading ? 'Cargando…' : ''}</div> : null}
        {data && !data.connected ? (
          <div style={small}>
            Conecta Pancake para ver cuántos números nuevos llegan y en qué etapa de la conversación están.{' '}
            <Link to="/integraciones" style={{ color: ds.brand, fontWeight: 600 }}>
              Conectar Pancake
            </Link>
          </div>
        ) : null}
      </div>
    );
  }

  if (config) {
    return <StageConfig data={data} section={config} onSection={onConfig} onSaved={() => void load()} onClose={() => onConfig(null)} />;
  }

  const nuevos = data.nuevos || 0;
  const goals: KpiGoals = { ...DEFAULT_KPI_GOALS, ...(data.kpiGoals || {}) };
  const st = data.stages;
  const val = (k: StageKey) => st.find((s) => s.key === k)?.pasaron || 0;
  const stage = (k: StageKey) => st.find((s) => s.key === k);
  const empty: Money = { n: 0, total: 0, confirmados: 0, guias: 0, despachados: 0, entregados: 0, devueltos: 0, totalEntregado: 0 };
  const ped = { anticipado: { ...empty, ...(data.pedidos?.anticipado || {}) }, contraEntrega: { ...empty, ...(data.pedidos?.contraEntrega || {}) }, sinDato: { ...empty, ...(data.pedidos?.sinDato || {}) } };
  const ant = ped.anticipado;
  const ce = ped.contraEntrega;
  const n0 = (v?: number) => v || 0;
  const noPayment = ant.n + ce.n === 0 && ped.sinDato.n > 0;
  const pedidosTot = ant.n + ce.n + ped.sinDato.n;
  const comun = st.filter((s) => s.branch === 'comun');
  const pago = st.filter((s) => s.branch === 'anticipado');
  const useCod = data.useCod !== false;
  const pairs = data.pairs || [];
  const tabla = [...comun, ...pago];
  const maxComun = Math.max(nuevos, ...tabla.map((s) => s.pasaron), 1);
  const antMax = Math.max(ant.n, 1);
  const pagoBase = pago[0]?.pasaron || 0;
  const ceMax = Math.max(ce.n, 1);
  const cobrado = n0(ant.totalEntregado) + n0(ce.totalEntregado);

  const ahoraSegs: Seg[] = st.map((s) => ({ label: s.label, value: s.ahora, color: STAGE_SHADES[s.key] || '#7c8db5' }));
  if ((data.sinEtapa || 0) > 0) ahoraSegs.push({ label: 'Sin etapa', value: data.sinEtapa || 0, color: '#94a3b8' });
  const ahoraTot = ahoraSegs.reduce((a, s) => a + s.value, 0);

  const paySegs: Seg[] = [
    { label: 'Transferencia / anticipado', value: ant.n, color: PAY_COLORS.anticipado, extra: fmt.money(ant.total) },
    { label: 'Contra entrega', value: ce.n, color: PAY_COLORS.contraEntrega, extra: fmt.money(ce.total) },
    ...(ped.sinDato.n ? [{ label: 'Sin forma de pago', value: ped.sinDato.n, color: PAY_COLORS.sinDato }] : []),
  ];

  const losses = [
    ...pairs.map((p) => {
      const lost = Math.max(0, p.den - p.num);
      return { key: `${p.from}-${p.to}`, label: `${p.fromLabel} → ${p.toLabel}`, lost, pct: p.den > 0 ? (lost / p.den) * 100 : 0 };
    }),
    ...(useCod
      ? [{ key: 'ce-devueltos', label: 'Contra entrega: en reparto → devolución', lost: n0(ce.devueltos), pct: n0(ce.despachados) > 0 ? (n0(ce.devueltos) / n0(ce.despachados)) * 100 : 0 }]
      : []),
  ].sort((x, y) => y.pct - x.pct);

  const branchTitle = (text: string, color: string, extra?: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
      <span style={{ width: 10, height: 10, borderRadius: 3, background: color, display: 'inline-block', alignSelf: 'center' }} />
      <span style={{ ...boxTitle, marginBottom: 0 }}>{text}</span>
      {extra ? <span style={{ fontSize: 11, color: ds.textMuted, marginLeft: 'auto' }}>{extra}</span> : null}
    </div>
  );

  return (
    <div style={panel}>
      {header}
      {data.analisis && data.analisis.pendientes > 0 ? (
        <div style={{ marginBottom: 12 }}>
          <Notice tone="info">
            Analizando conversaciones: faltan {fmt.n(data.analisis.pendientes)} por leer. Se completan solas en las próximas sincronizaciones.
          </Notice>
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'stretch' }}>
        {/* Etapas: una tabla con todo el recorrido */}
        <div style={{ ...box, flex: '1.6 1 520px', overflowX: 'auto' }}>
          {branchTitle('Conversación', ds.brand, data.crmBoard ? (period ? 'Prospectos creados en el rango' : 'Todos los prospectos del tablero') : 'personas del rango')}
          <div style={{ display: 'grid', gridTemplateColumns: stageColumns(Boolean(data.crmBoard)), alignItems: 'end', gap: 10, padding: '0 6px', fontSize: 10.5, color: ds.textMuted, textAlign: 'right', lineHeight: 1.2 }}>
            <span />
            <span />
            {data.crmBoard ? <span style={{ color: ds.brand, fontWeight: 700 }}>Ahora</span> : null}
            <span>Pasaron</span>
            <span style={{ color: ds.textPrimary, fontWeight: 700 }}>% entre etapas</span>
            <span>% del total</span>
          </div>
          <FunnelRow
            label={data.crmBoard ? (period ? 'Prospectos nuevos' : 'Prospectos') : 'Números nuevos'}
            hint={data.crmBoard ? (period ? 'Creados en el rango' : 'En el CRM, de cualquier fecha') : 'Primer mensaje en el rango'}
            value={nuevos}
            base={nuevos}
            max={maxComun}
            color={ds.brand}
            fmt={fmt}
            strong
            step={null}
            now={data.crmBoard ? null : undefined}
          />
          {tabla.map((s, i) => (
            <FunnelRow
              key={s.key}
              label={s.label}
              hint={sourceHint(s)}
              value={s.pasaron}
              base={nuevos}
              max={maxComun}
              color={ds.brand}
              fmt={fmt}
              step={s.key === 'inicio' ? null : i > 0 ? tabla[i - 1].pasaron : nuevos}
              now={data.crmBoard ? s.ahora : undefined}
            />
          ))}
        </div>

        {/* Tasas */}
        <div style={{ ...box, flex: '1 1 300px', display: 'flex', flexDirection: 'column' }}>
          <div style={boxTitle}>Tasa de paso</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 14, alignContent: 'start' }}>
            {pairs.map((p) => (
              <RateRing key={`${p.from}-${p.to}`} label={`${p.fromLabel} → ${p.toLabel}`} num={p.num} den={p.den} range={p.goal} fmt={fmt} />
            ))}
            {stage('datos') ? <RateRing label={`${stage('datos')?.label} → pedido`} num={n0(data.datosConPedido)} den={val('datos')} range={goals.pedido} fmt={fmt} /> : null}
            <RateRing label="Nuevos → pedido" num={n0(data.nuevosConPedido)} den={nuevos} range={goals.total} fmt={fmt} />
            <RateRing label="Pedido pagado → guía" num={n0(ant.guias)} den={ant.n} range={goals.guia} fmt={fmt} />
            {useCod ? (
              <>
                <RateRing label="Pagan anticipado" num={ant.n} den={ant.n + ce.n} fmt={fmt} />
                <RateRing label="Pedido → confirmado" num={n0(ce.confirmados)} den={ce.n} range={goals.confirmado} fmt={fmt} />
                <RateRing label="Confirmado → guía" num={n0(ce.guias)} den={n0(ce.confirmados)} range={goals.guia} fmt={fmt} />
                <RateRing label="Entrega contra entrega" num={n0(ce.entregados)} den={n0(ce.entregados) + n0(ce.devueltos)} range={goals.entrega} fmt={fmt} />
              </>
            ) : null}
          </div>
        </div>
      </div>

      {/* Dos ramas */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'stretch', marginTop: 12 }}>
        <div style={{ ...box, flex: '1 1 340px' }}>
          {branchTitle('Transferencia / pago anticipado', PAY_COLORS.anticipado, '% de los pedidos')}
          <FunnelRow label="Pedidos pagados" hint={`POS · ${fmt.money(ant.total)}`} value={ant.n} base={pagoBase} max={antMax} color={PAY_COLORS.anticipado} fmt={fmt} baseLabel="de los links" strong />
          <FunnelRow label="Guía generada" hint="POS: impreso, esperando recogida o con guía" value={n0(ant.guias)} base={ant.n} max={antMax} color={PAY_COLORS.anticipado} fmt={fmt} baseLabel="de los pedidos" />
          <FunnelRow label="En reparto" hint="POS: enviado a la transportadora" value={n0(ant.despachados)} base={ant.n} max={antMax} color={PAY_COLORS.anticipado} fmt={fmt} baseLabel="de los pedidos" />
          <FunnelRow label="Entregado" hint={`POS · ${fmt.money(n0(ant.totalEntregado))}`} value={n0(ant.entregados)} base={ant.n} max={antMax} color={PAY_COLORS.anticipado} fmt={fmt} baseLabel="de los pedidos" strong />
          <FunnelRow label="Devolución" hint="POS: devolviendo o devuelto" value={n0(ant.devueltos)} base={ant.n} max={antMax} color="#dc2626" fmt={fmt} baseLabel="de los pedidos" />
        </div>
        {useCod ? (
        <div style={{ ...box, flex: '1 1 340px' }}>
          {branchTitle('Contra entrega', PAY_COLORS.contraEntrega, '% de los pedidos')}
          <FunnelRow label="Pedidos contra entrega" hint={`POS · ${fmt.money(ce.total)}`} value={ce.n} base={ce.n} max={ceMax} color={PAY_COLORS.contraEntrega} fmt={fmt} baseLabel="de los pedidos" strong />
          <FunnelRow label="Confirmado" hint="POS" value={n0(ce.confirmados)} base={ce.n} max={ceMax} color={PAY_COLORS.contraEntrega} fmt={fmt} baseLabel="de los pedidos" />
          <FunnelRow label="Guía generada" hint="POS: impreso, esperando recogida o con guía" value={n0(ce.guias)} base={ce.n} max={ceMax} color={PAY_COLORS.contraEntrega} fmt={fmt} baseLabel="de los pedidos" />
          <FunnelRow label="En reparto" hint="POS: enviado a la transportadora" value={n0(ce.despachados)} base={ce.n} max={ceMax} color={PAY_COLORS.contraEntrega} fmt={fmt} baseLabel="de los pedidos" />
          <FunnelRow label="Entregado" hint={`POS · cobrado ${fmt.money(n0(ce.totalEntregado))}`} value={n0(ce.entregados)} base={ce.n} max={ceMax} color={PAY_COLORS.contraEntrega} fmt={fmt} baseLabel="de los pedidos" strong />
          <FunnelRow label="Devolución" hint="POS: devolviendo o devuelto" value={n0(ce.devueltos)} base={ce.n} max={ceMax} color="#dc2626" fmt={fmt} baseLabel="de los pedidos" />
        </div>
        ) : null}
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'stretch', marginTop: 12 }}>
        <div style={{ ...box, flex: '1 1 280px' }}>
          <div style={boxTitle}>Dónde están ahora</div>
          <Donut segs={ahoraSegs} center={fmt.n(ahoraTot)} sub={data.crmBoard ? 'prospectos' : 'chats'} fmt={fmt} />
        </div>
        <div style={{ ...box, flex: '1 1 280px' }}>
          <div style={boxTitle}>Forma de pago de los pedidos</div>
          <Donut segs={paySegs} center={fmt.n(pedidosTot)} sub="pedidos" fmt={fmt} />
          <div style={{ fontSize: 12, color: ds.textSecondary, marginTop: 8 }}>
            Cobrado (entregados): <b style={{ color: ds.textPrimary }}>{fmt.money(cobrado)}</b>
          </div>
          {noPayment ? <div style={{ fontSize: 11, color: ds.textMuted, marginTop: 6 }}>Sin forma de pago aún: recarga el histórico de Pancake en Integraciones.</div> : null}
          <div style={{ fontSize: 11, color: ds.textMuted, marginTop: 6 }}>
            Pedidos del POS del rango que vienen de un chat de WhatsApp.
            {data.pedidosSinChat ? ` Otros ${fmt.n(data.pedidosSinChat)} sin chat previo no se cuentan aquí.` : ''}
          </div>
        </div>
        <div style={{ ...box, flex: '1 1 280px' }}>
          <div style={boxTitle}>Dónde se pierden más</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {losses.map((l) => (
              <div key={l.key} title={`${l.label}: ${fmt.n(l.lost)} no siguieron`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, marginBottom: 4 }}>
                  <span style={{ color: ds.textSecondary, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.label}</span>
                  <span style={{ color: ds.textPrimary, fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {fmt.pct(l.pct, 0)} <span style={{ color: ds.textMuted, fontWeight: 400 }}>· {fmt.n(l.lost)}</span>
                  </span>
                </div>
                <div style={{ height: 8, background: ds.bgSubtle, borderRadius: 4 }}>
                  <div style={{ width: `${l.pct}%`, height: '100%', background: '#dc2626', borderRadius: '0 4px 4px 0', opacity: 0.85 }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

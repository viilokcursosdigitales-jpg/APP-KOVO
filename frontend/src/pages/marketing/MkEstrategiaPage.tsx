import { useEffect, useState } from 'react';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { loadStrategy, saveStep, type StrategyStep } from '../../marketing/api';
import { countdown } from '../../marketing/calc';
import { useCanEdit } from '../../marketing/useCanEdit';
import { Field, Header, Loading } from '../../marketing/ui';
import { area, input, toneOf } from '../../marketing/shared';
import { Card, Page } from '../../control/ui';

type FieldDef = { key: string; label: string; kind: 'text' | 'area' | 'number'; hint?: string };
const STEP_DEFS: { step: string; title: string; help: string; fields: FieldDef[] }[] = [
  {
    step: 'investigacion',
    title: 'Investigación del cliente',
    help: 'Habla con clientes reales y apunta con sus palabras qué les duele.',
    fields: [
      { key: 'entrevistas', label: 'Entrevistas hechas', kind: 'number' },
      { key: 'frases', label: 'Frases clave de tus clientes', kind: 'area', hint: 'Una por línea, tal como las dijeron.' },
    ],
  },
  {
    step: 'segmento',
    title: 'Segmento',
    help: 'A quién le hablas: un solo tipo de negocio o de persona.',
    fields: [
      { key: 'quien', label: 'Quién es', kind: 'text', hint: 'Por ejemplo: clínicas dentales con más de 2 años.' },
      { key: 'dolor', label: 'Qué les duele', kind: 'area' },
    ],
  },
  {
    step: 'oferta',
    title: 'Oferta',
    help: 'Qué vendes, a qué precio y con qué garantía.',
    fields: [
      { key: 'oferta', label: 'Qué ofreces', kind: 'text' },
      { key: 'precio', label: 'Precio', kind: 'text' },
      { key: 'garantia', label: 'Garantía', kind: 'text' },
    ],
  },
  {
    step: 'mecanismo',
    title: 'Mecanismo único',
    help: 'Cómo consigues el resultado y por qué es distinto.',
    fields: [
      { key: 'nombre', label: 'Nombre del método', kind: 'text' },
      { key: 'explicacion', label: 'Explicación en pocas líneas', kind: 'area' },
    ],
  },
  {
    step: 'mensaje',
    title: 'Mensaje',
    help: 'Ganchos y ángulos con los que vas a comunicar.',
    fields: [
      { key: 'ganchos', label: 'Ganchos', kind: 'area', hint: 'Uno por línea.' },
      { key: 'angulos', label: 'Ángulos', kind: 'area', hint: 'Por ejemplo: dolor, prueba, error, oferta.' },
    ],
  },
  {
    step: 'meta',
    title: 'Meta y presupuesto',
    help: 'Cuántos clientes quieres y con qué presupuesto de anuncios. Los leads necesarios se calculan solos.',
    fields: [
      { key: 'clientes', label: 'Clientes que quieres este mes', kind: 'number' },
      { key: 'cierre', label: '% de leads que terminan comprando', kind: 'number', hint: 'Si no lo sabes, empieza con 10.' },
      { key: 'presupuesto', label: 'Presupuesto de anuncios del mes', kind: 'number' },
    ],
  },
];

const STATUS: [StrategyStep['status'], string][] = [
  ['pendiente', 'Pendiente'],
  ['en_curso', 'En curso'],
  ['listo', 'Listo'],
];
const summary = (def: (typeof STEP_DEFS)[number], s: StrategyStep) => {
  const v = s.data[def.fields[0].key];
  const t = Array.isArray(v) ? v.join(', ') : String(v ?? '');
  return t.length > 90 ? `${t.slice(0, 90)}…` : t;
};

function StepEditor({ def, step, onSaved }: { def: (typeof STEP_DEFS)[number]; step: StrategyStep; onSaved: (s: StrategyStep) => void }) {
  const canEdit = useCanEdit();
  const fmt = useFmt();
  const [status, setStatus] = useState(step.status);
  const [data, setData] = useState<Record<string, string>>(() => Object.fromEntries(def.fields.map((f) => [f.key, String(step.data[f.key] ?? '')])));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const num = (k: string) => Number(data[k]) || 0;
  const cd = def.step === 'meta' ? countdown(num('clientes'), num('cierre'), num('presupuesto')) : null;

  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      const out: Record<string, string | number> = {};
      for (const f of def.fields) out[f.key] = f.kind === 'number' ? Number(data[f.key]) || 0 : data[f.key];
      if (def.step === 'meta') {
        const c = countdown(Number(out.clientes), Number(out.cierre), Number(out.presupuesto));
        out.leads_needed = c ? c.leads : 0;
        out.max_cpl = c && c.maxCostPerLead ? Math.round(c.maxCostPerLead * 100) / 100 : 0;
      }
      await saveStep(def.step, status, out);
      onSaved({ ...step, status, data: out });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10 }}>
      <p style={{ margin: 0, fontSize: 12, color: ds.textSecondary }}>{def.help}</p>
      {def.fields.map((f) => (
        <Field key={f.key} label={f.label} hint={f.hint}>
          {f.kind === 'area' ? (
            <textarea style={area} value={data[f.key]} disabled={!canEdit} onChange={(e) => setData({ ...data, [f.key]: e.target.value })} />
          ) : (
            <input style={input} type={f.kind === 'number' ? 'number' : 'text'} min={0} value={data[f.key]} disabled={!canEdit} onChange={(e) => setData({ ...data, [f.key]: e.target.value })} />
          )}
        </Field>
      ))}
      {def.step === 'meta' ? (
        <Notice>
          {cd ? (
            <>
              Para {num('clientes')} clientes necesitas <b>{cd.leads} leads</b>
              {cd.maxCostPerLead ? (
                <>
                  {' '}
                  y puedes pagar como máximo <b>{fmt.money(cd.maxCostPerLead)}</b> por lead.
                </>
              ) : (
                '. Escribe tu presupuesto para ver cuánto puedes pagar por lead.'
              )}
            </>
          ) : (
            'Escribe los clientes que quieres y el porcentaje de cierre para calcular los leads que necesitas.'
          )}
        </Notice>
      ) : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {canEdit ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select style={{ ...input, width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value as StrategyStep['status'])} aria-label="Estado">
            {STATUS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <button type="button" style={buttonSt()} disabled={busy} onClick={() => void save()}>
            Guardar
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function MkEstrategiaPage() {
  const [steps, setSteps] = useState<StrategyStep[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const fmt = useFmt();
  useEffect(() => {
    let off = false;
    loadStrategy()
      .then((s) => !off && setSteps(s))
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, []);
  const meta = steps?.find((s) => s.step === 'meta');
  const leads = meta ? Number(meta.data.leads_needed) || 0 : 0;
  const maxCpl = meta ? Number(meta.data.max_cpl) || 0 : 0;

  return (
    <Page>
      <Header title="Estrategia" sub="Tu plan de marketing, paso a paso. Se guarda y se revisa cada mes." />
      <Loading error={error} ready={steps !== null}>
        <Card>
          {STEP_DEFS.map((def, i) => {
            const s = (steps || []).find((x) => x.step === def.step) || { step: def.step, status: 'pendiente' as const, data: {}, updated_at: null };
            const isOpen = open === def.step;
            return (
              <div key={def.step} style={{ borderBottom: i < STEP_DEFS.length - 1 ? `1px solid ${ds.borderRow}` : 'none', padding: '10px 0' }}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : def.step)}
                  style={{ all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}
                  aria-expanded={isOpen}
                >
                  <span style={{ fontWeight: 600, color: ds.textPrimary, fontSize: 14 }}>
                    {i + 1}. {def.title}
                  </span>
                  <span style={{ fontSize: 12, color: ds.textSecondary, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary(def, s)}</span>
                  <Pill tone={toneOf(s.status)}>{STATUS.find(([v]) => v === s.status)![1]}</Pill>
                </button>
                {isOpen ? (
                  <StepEditor
                    def={def}
                    step={s}
                    onSaved={(n) => setSteps((cur) => (cur || []).map((x) => (x.step === n.step ? n : x)))}
                  />
                ) : null}
              </div>
            );
          })}
        </Card>
        {leads > 0 ? (
          <Card title="Cuenta hacia atrás">
            <span style={{ fontSize: 13, color: ds.textPrimary }}>
              Necesitas <b>{leads} leads</b> este mes
              {maxCpl > 0 ? (
                <>
                  {' '}
                  y no deberías pagar más de <b>{fmt.money(maxCpl)}</b> por cada uno.
                </>
              ) : (
                '.'
              )}
            </span>
          </Card>
        ) : null}
      </Loading>
    </Page>
  );
}

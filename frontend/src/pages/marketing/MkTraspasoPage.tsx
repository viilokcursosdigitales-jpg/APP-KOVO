import { useEffect, useState } from 'react';
import { Card, Page, Table } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { importLeads, loadStrategy, saveStep, TYPE_LABEL, useRows, type Lead, type MkType, type Piece } from '../../marketing/api';
import { useCanEdit } from '../../marketing/useCanEdit';
import { Field, Header, Loading } from '../../marketing/ui';
import { area, input, toneOf } from '../../marketing/shared';

const STATUS = { nuevo: 'Nuevo', calificado: 'Calificado', no_encaja: 'No encaja' } as const;
const TYPES = Object.keys(TYPE_LABEL) as MkType[];
const empty = { name: '', contact: '', mk_type: 'pago', piece_id: '', service: '', responded_min: '' };

/** Cada línea: nombre, contacto, tipo (opcional), fecha AAAA-MM-DD (opcional). Separado por coma, punto y coma o tabulación. */
function parsePaste(text: string) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name, contact, type, date] = l.split(/[\t;,]/).map((x) => x.trim());
      const t = (type || '').toLowerCase();
      return { name, contact, mk_type: TYPES.includes(t as MkType) ? t : 'pago', created_on: date };
    });
}

export default function MkTraspasoPage() {
  const leads = useRows<Lead>('leads');
  const pieces = useRows<Piece>('pieces');
  const canEdit = useCanEdit();
  const fmt = useFmt();
  const [form, setForm] = useState(empty);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [paste, setPaste] = useState('');
  const [rules, setRules] = useState({ criterios: '', responsable: '', max_min: '' });
  const [rulesReady, setRulesReady] = useState(false);

  useEffect(() => {
    let off = false;
    loadStrategy()
      .then((s) => {
        const d = s.find((x) => x.step === 'traspaso')?.data || {};
        if (!off) {
          setRules({ criterios: String(d.criterios ?? ''), responsable: String(d.responsable ?? ''), max_min: String(d.max_min ?? '') });
          setRulesReady(true);
        }
      })
      .catch(() => !off && setRulesReady(true));
    return () => {
      off = true;
    };
  }, []);

  const guard = async (fn: () => Promise<void>) => {
    setErr('');
    setMsg('');
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const waiting = (leads.rows || []).filter((l) => l.status === 'nuevo' && l.responded_min == null);
  const pieceName = (id: number | null) => (id ? (pieces.rows || []).find((p) => p.id === id)?.title || '—' : '—');

  return (
    <Page>
      <Header title="Traspaso a Venta" sub="Marketing termina cuando la persona escribe. Desde la primera respuesta, es Venta." />
      {waiting.length ? <Notice tone="bad">{waiting.length} {waiting.length === 1 ? 'lead espera' : 'leads esperan'} su primera respuesta.</Notice> : null}
      <Card title="Cuándo un lead es calificado">
        <Loading error="" ready={rulesReady}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            <Field label="Criterios" hint="Uno por línea: es del segmento, tiene el problema, puede pagar…">
              <textarea style={area} value={rules.criterios} disabled={!canEdit} onChange={(e) => setRules({ ...rules, criterios: e.target.value })} />
            </Field>
            <Field label="Quién responde">
              <input style={input} value={rules.responsable} disabled={!canEdit} onChange={(e) => setRules({ ...rules, responsable: e.target.value })} />
            </Field>
            <Field label="Meta de respuesta (minutos)">
              <input style={input} type="number" min={0} value={rules.max_min} disabled={!canEdit} onChange={(e) => setRules({ ...rules, max_min: e.target.value })} />
            </Field>
          </div>
          {canEdit ? (
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                style={buttonSt()}
                onClick={() =>
                  void guard(async () => {
                    await saveStep('traspaso', 'listo', { criterios: rules.criterios, responsable: rules.responsable, max_min: Number(rules.max_min) || 0 });
                    setMsg('Guardado.');
                  })
                }
              >
                Guardar
              </button>
            </div>
          ) : null}
        </Loading>
      </Card>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice>{msg}</Notice> : null}
      {canEdit ? (
        <Card title="Registrar un lead">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
            <Field label="Nombre">
              <input style={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Contacto">
              <input style={input} value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
            </Field>
            <Field label="De dónde llegó">
              <select style={input} value={form.mk_type} onChange={(e) => setForm({ ...form, mk_type: e.target.value })}>
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Pieza que lo trajo">
              <select style={input} value={form.piece_id} onChange={(e) => setForm({ ...form, piece_id: e.target.value })}>
                <option value="">Ninguna</option>
                {(pieces.rows || []).filter((p) => p.stage === 'publicada').map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Servicio de interés">
              <input style={input} value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} />
            </Field>
            <Field label="Minutos hasta responderle" hint="Vacío si aún no le respondes.">
              <input style={input} type="number" min={0} value={form.responded_min} onChange={(e) => setForm({ ...form, responded_min: e.target.value })} />
            </Field>
          </div>
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              style={buttonSt()}
              onClick={() =>
                void guard(async () => {
                  await leads.add({ ...form, piece_id: form.piece_id ? Number(form.piece_id) : null, responded_min: form.responded_min === '' ? null : Number(form.responded_min) });
                  setForm(empty);
                })
              }
            >
              Guardar
            </button>
          </div>
        </Card>
      ) : null}
      {canEdit ? (
        <Card title="Importar varios leads">
          <Field label="Pega una línea por lead" hint="nombre, contacto, tipo (pago, hibrido, organico o referido) y fecha AAAA-MM-DD. Los dos últimos son opcionales. Máximo 2000.">
            <textarea style={{ ...area, minHeight: 100 }} value={paste} onChange={(e) => setPaste(e.target.value)} />
          </Field>
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              style={buttonSt()}
              onClick={() =>
                void guard(async () => {
                  const r = await importLeads(parsePaste(paste));
                  await leads.reload();
                  setPaste('');
                  setMsg(`Se importaron ${r.added} leads${r.skipped ? ` y se omitieron ${r.skipped} sin nombre` : ''}.`);
                })
              }
            >
              Importar
            </button>
          </div>
        </Card>
      ) : null}
      <Loading error={leads.error} ready={leads.rows !== null}>
        <Card title="Leads">
          <Table
            head={['Fecha', 'Nombre', 'Origen', 'Pieza', 'Respuesta', 'Estado']}
            rows={(leads.rows || []).slice(0, 200).map((l) => [
              fmt.date(l.created_on),
              <span key="n">
                {l.name}
                {l.contact ? <span style={{ color: ds.textMuted }}> · {l.contact}</span> : null}
              </span>,
              TYPE_LABEL[l.mk_type],
              pieceName(l.piece_id),
              l.responded_min == null ? <Pill key="r" tone="bad">Sin responder</Pill> : `${l.responded_min} min`,
              canEdit ? (
                <select key="s" style={{ ...input, width: 'auto', padding: '4px 8px' }} value={l.status} aria-label="Estado del lead" onChange={(e) => void guard(async () => void (await leads.change(l.id, { status: e.target.value })))}>
                  {Object.entries(STATUS).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              ) : (
                <Pill key="s" tone={toneOf(l.status)}>
                  {STATUS[l.status]}
                </Pill>
              ),
            ])}
            empty="Aún no hay leads registrados."
          />
        </Card>
      </Loading>
    </Page>
  );
}

import { useState } from 'react';
import { Card, Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { ANGLES, addRow, useRows, type Intel, type Piece } from '../../marketing/api';
import { useCanEdit } from '../../marketing/useCanEdit';
import { Field, Header, Loading } from '../../marketing/ui';
import { area, input, toneOf } from '../../marketing/shared';

const STATUS_LABEL = { ganador: 'Ganador', prueba: 'En prueba', descartado: 'Descartado' } as const;
const empty = { competitor: '', title: '', url: '', days_active: '', angle: '', status: 'prueba', offer: '', stepsText: '', notes: '' };

export default function MkInteligenciaPage() {
  const intel = useRows<Intel>('intel');
  const canEdit = useCanEdit();
  const [tab, setTab] = useState<'anuncio' | 'embudo'>('anuncio');
  const [form, setForm] = useState<typeof empty | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const rows = (intel.rows || []).filter((r) => r.kind === tab);
  const guard = async (fn: () => Promise<void>) => {
    setErr('');
    setMsg('');
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const save = () =>
    guard(async () => {
      if (!form) return;
      await intel.add({
        kind: tab,
        competitor: form.competitor,
        title: form.title,
        url: form.url,
        days_active: Number(form.days_active) || 0,
        angle: form.angle,
        status: form.status,
        offer: form.offer,
        notes: form.notes,
        steps: form.stepsText.split('\n').map((s) => s.trim()).filter(Boolean).map((name) => ({ name, note: '' })),
      });
      setForm(null);
    });
  const toIdea = (r: Intel) =>
    guard(async () => {
      await addRow<Piece>('pieces', {
        title: `Idea de ${r.competitor}${r.title ? `: ${r.title}` : ''}`,
        angle: r.angle,
        mk_type: 'organico',
        notes: `Inspirada en ${r.competitor}.${r.offer ? ` Oferta: ${r.offer}.` : ''}${r.url ? ` ${r.url}` : ''}`,
      });
      setMsg('Idea creada. Está en la columna «Idea» de Producción creativa.');
    });

  return (
    <Page>
      <Header
        title="Inteligencia de mercado"
        sub="Lo que ya funciona en tu nicho. Guardas, analizas y conviertes en ideas."
        right={
          canEdit ? (
            <button type="button" style={buttonSt()} onClick={() => setForm({ ...empty })}>
              {tab === 'anuncio' ? 'Guardar anuncio' : 'Guardar embudo'}
            </button>
          ) : null
        }
      />
      <Notice>Esta sección es de carga manual: Meta no permite leer su Biblioteca de anuncios desde KOVO. Copia aquí lo que encuentres allí.</Notice>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={buttonSt(tab === 'anuncio')} onClick={() => setTab('anuncio')}>
          Anuncios ganadores
        </button>
        <button type="button" style={buttonSt(tab === 'embudo')} onClick={() => setTab('embudo')}>
          Embudos y páginas
        </button>
      </div>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice>{msg}</Notice> : null}
      {form ? (
        <Card title={tab === 'anuncio' ? 'Nuevo anuncio guardado' : 'Nuevo embudo guardado'}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <Field label="Competidor o marca">
              <input style={input} value={form.competitor} onChange={(e) => setForm({ ...form, competitor: e.target.value })} />
            </Field>
            <Field label="Título o gancho">
              <input style={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label="Enlace">
              <input style={input} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
            </Field>
            {tab === 'anuncio' ? (
              <Field label="Días activo" hint="Un anuncio que lleva meses activo suele estar ganando.">
                <input style={input} type="number" min={0} value={form.days_active} onChange={(e) => setForm({ ...form, days_active: e.target.value })} />
              </Field>
            ) : null}
            <Field label="Ángulo">
              <input style={input} list="mk-angles-i" value={form.angle} onChange={(e) => setForm({ ...form, angle: e.target.value })} />
              <datalist id="mk-angles-i">
                {ANGLES.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </Field>
            <Field label="Estado">
              <select style={input} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {Object.entries(STATUS_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10, marginTop: 10 }}>
            <Field label="Oferta">
              <input style={input} value={form.offer} onChange={(e) => setForm({ ...form, offer: e.target.value })} />
            </Field>
            {tab === 'embudo' ? (
              <Field label="Pasos del embudo" hint="Uno por línea: anuncio, página, WhatsApp…">
                <textarea style={area} value={form.stepsText} onChange={(e) => setForm({ ...form, stepsText: e.target.value })} />
              </Field>
            ) : null}
            <Field label="Notas">
              <textarea style={area} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" style={buttonSt()} onClick={() => void save()}>
              Guardar
            </button>
            <button type="button" style={buttonSt(false)} onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </Card>
      ) : null}
      <Loading error={intel.error} ready={intel.rows !== null}>
        {rows.length === 0 ? (
          <Card>
            <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Aún no hay nada guardado aquí.</p>
          </Card>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {rows.map((r) => (
              <Card key={r.id}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontWeight: 700, color: ds.textPrimary }}>{r.competitor}</div>
                  {r.title ? <div style={{ fontSize: 13, color: ds.textPrimary }}>{r.title}</div> : null}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Pill tone={toneOf(r.status)}>{STATUS_LABEL[r.status]}</Pill>
                    {r.kind === 'anuncio' && r.days_active ? <Pill>{r.days_active} días activo</Pill> : null}
                    {r.angle ? <Pill tone="info">{r.angle}</Pill> : null}
                  </div>
                  {r.offer ? <div style={{ fontSize: 12, color: ds.textSecondary }}>Oferta: {r.offer}</div> : null}
                  {r.steps.length ? (
                    <div style={{ fontSize: 12, color: ds.textSecondary }}>{r.steps.map((s) => s.name).join(' → ')}</div>
                  ) : null}
                  {r.notes ? <div style={{ fontSize: 12, color: ds.textSecondary }}>{r.notes}</div> : null}
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: ds.brand }}>
                      Abrir enlace
                    </a>
                  ) : null}
                  {canEdit ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" style={buttonSt()} onClick={() => void toIdea(r)}>
                        Convertir en idea
                      </button>
                      <button
                        type="button"
                        style={buttonSt(false)}
                        onClick={() => {
                          if (window.confirm('¿Borrar este registro?')) void guard(() => intel.remove(r.id));
                        }}
                      >
                        Borrar
                      </button>
                    </div>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        )}
      </Loading>
    </Page>
  );
}

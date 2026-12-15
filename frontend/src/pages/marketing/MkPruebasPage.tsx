import { useState } from 'react';
import { Card, Page, Table } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { useRows, type TestRow } from '../../marketing/api';
import { useCanEdit } from '../../marketing/useCanEdit';
import { Field, Header, Loading } from '../../marketing/ui';
import { input, toneOf } from '../../marketing/shared';

const DECISION = { seguir: 'Seguir probando', adoptar: 'Adoptar', descartar: 'Descartar' } as const;
const empty = { change_text: '', expected: '', result: '', decision: 'seguir', tested_on: '' };

export default function MkPruebasPage() {
  const tests = useRows<TestRow>('tests');
  const canEdit = useCanEdit();
  const fmt = useFmt();
  const [form, setForm] = useState(empty);
  const [err, setErr] = useState('');
  const learned = (tests.rows || []).filter((t) => t.decision === 'adoptar' && t.result);

  const add = async () => {
    setErr('');
    try {
      await tests.add({ ...form, tested_on: form.tested_on || undefined });
      setForm(empty);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <Page>
      <Header title="Pruebas y aprendizajes" sub="Una sola cosa por prueba. Lo que aprendes vuelve a la Estrategia." />
      {canEdit ? (
        <Card title="Nueva prueba">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            <Field label="Qué cambiaste">
              <input style={input} value={form.change_text} onChange={(e) => setForm({ ...form, change_text: e.target.value })} />
            </Field>
            <Field label="Qué esperabas">
              <input style={input} value={form.expected} onChange={(e) => setForm({ ...form, expected: e.target.value })} />
            </Field>
            <Field label="Resultado">
              <input style={input} value={form.result} onChange={(e) => setForm({ ...form, result: e.target.value })} />
            </Field>
            <Field label="Decisión">
              <select style={input} value={form.decision} onChange={(e) => setForm({ ...form, decision: e.target.value })}>
                {Object.entries(DECISION).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fecha" hint="Si la dejas vacía, es hoy.">
              <input style={input} type="date" value={form.tested_on} onChange={(e) => setForm({ ...form, tested_on: e.target.value })} />
            </Field>
          </div>
          {err ? <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div> : null}
          <div style={{ marginTop: 12 }}>
            <button type="button" style={buttonSt()} onClick={() => void add()}>
              Guardar
            </button>
          </div>
        </Card>
      ) : null}
      <Loading error={tests.error} ready={tests.rows !== null}>
        <Card title="Pruebas">
          <Table
            head={['Fecha', 'Qué cambiaste', 'Esperabas', 'Resultado', 'Decisión', '']}
            rows={(tests.rows || []).map((t) => [
              fmt.date(t.tested_on),
              t.change_text,
              t.expected || '—',
              t.result || '—',
              <Pill key="d" tone={toneOf(t.decision)}>
                {DECISION[t.decision]}
              </Pill>,
              canEdit ? (
                <button key="x" type="button" style={buttonSt(false)} onClick={() => void tests.remove(t.id)}>
                  Borrar
                </button>
              ) : (
                ''
              ),
            ])}
            empty="Aún no has registrado pruebas."
          />
        </Card>
        <Card title="Aprendizajes">
          {learned.length ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: ds.textPrimary, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {learned.map((t) => (
                <li key={t.id}>
                  {t.change_text}: {t.result}
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Cuando adoptes una prueba con resultado, aparecerá aquí como aprendizaje.</p>
          )}
        </Card>
      </Loading>
    </Page>
  );
}

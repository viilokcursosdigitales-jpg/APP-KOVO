import { useEffect, useState } from 'react';
import { Card, Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { area, input } from '../../marketing/shared';
import { Field, Header, Loading } from '../../marketing/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { loadSettings, saveSettings, useVenta, type Objection } from '../../venta/api';

function Row({ o, onChange, onDelete }: { o: Objection; onChange: (b: Partial<Objection>) => Promise<void>; onDelete: () => Promise<void> }) {
  const canEdit = useCanEdit();
  const fmt = useFmt();
  const [answer, setAnswer] = useState(o.answer);
  const [err, setErr] = useState('');
  const guard = async (fn: () => Promise<void>) => {
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div style={{ borderBottom: `1px solid ${ds.borderRow}`, padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 14, color: ds.textPrimary }}>«{o.text}»</strong>
        <span style={{ fontSize: 12, color: ds.textSecondary }}>
          Salió {o.times} {o.times === 1 ? 'vez' : 'veces'} · se ganó {o.times > 0 ? fmt.pct((o.won / o.times) * 100, 0) : '—'}
        </span>
        {canEdit ? (
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <button type="button" style={buttonSt(false)} onClick={() => void guard(() => onChange({ times: o.times + 1 }))}>
              Salió otra vez
            </button>
            <button type="button" style={buttonSt(false)} disabled={o.won >= o.times} onClick={() => void guard(() => onChange({ won: o.won + 1 }))}>
              La superé
            </button>
          </span>
        ) : null}
      </div>
      <textarea style={{ ...area, minHeight: 60 }} placeholder="Tu mejor respuesta" value={answer} disabled={!canEdit} onChange={(e) => setAnswer(e.target.value)} />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {canEdit ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" style={buttonSt()} disabled={answer === o.answer} onClick={() => void guard(() => onChange({ answer }))}>
            Guardar
          </button>
          <button
            type="button"
            style={buttonSt(false)}
            onClick={() => {
              if (window.confirm('¿Borrar esta objeción?')) void guard(onDelete);
            }}
          >
            Borrar
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function VtObjecionesPage() {
  const objs = useVenta<Objection>('objections');
  const canEdit = useCanEdit();
  const [text, setText] = useState('');
  const [script, setScript] = useState('');
  const [scriptReady, setScriptReady] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let off = false;
    loadSettings()
      .then((s) => {
        if (off) return;
        setScript(s.script);
        setScriptReady(true);
      })
      .catch(() => !off && setScriptReady(true));
    return () => {
      off = true;
    };
  }, []);

  const saveScript = async () => {
    setErr('');
    setMsg('');
    try {
      const cur = await loadSettings();
      await saveSettings({ cadence: cur.cadence, script });
      setMsg('Guion guardado.');
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <Page>
      <Header title="Objeciones y guion" sub="Tu guion de venta y las respuestas que mejor funcionan, con cuántas veces salió cada objeción." />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice>{msg}</Notice> : null}
      <Card title="Guion de venta">
        <Field label="Cómo conduces la conversación" hint="Saludo, preguntas de diagnóstico, presentación de la oferta y cierre.">
          <textarea style={{ ...area, minHeight: 150 }} value={script} disabled={!canEdit || !scriptReady} onChange={(e) => setScript(e.target.value)} />
        </Field>
        {canEdit ? (
          <div style={{ marginTop: 10 }}>
            <button type="button" style={buttonSt()} onClick={() => void saveScript()}>
              Guardar
            </button>
          </div>
        ) : null}
      </Card>
      <Card title="Objeciones">
        {canEdit ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
            <input style={{ ...input, maxWidth: 360 }} placeholder="Nueva objeción, por ejemplo: es caro" value={text} onChange={(e) => setText(e.target.value)} />
            <button
              type="button"
              style={buttonSt()}
              onClick={() =>
                void (async () => {
                  setErr('');
                  try {
                    await objs.add({ text, times: 1 });
                    setText('');
                  } catch (e) {
                    setErr((e as Error).message);
                  }
                })()
              }
            >
              Agregar
            </button>
          </div>
        ) : null}
        <Loading error={objs.error} ready={objs.rows !== null}>
          {(objs.rows || []).length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Aún no has registrado objeciones.</p>
          ) : (
            (objs.rows || []).map((o) => <Row key={`${o.id}-${o.times}-${o.won}`} o={o} onChange={async (b) => void (await objs.change(o.id, b))} onDelete={() => objs.remove(o.id)} />)
          )}
        </Loading>
      </Card>
    </Page>
  );
}

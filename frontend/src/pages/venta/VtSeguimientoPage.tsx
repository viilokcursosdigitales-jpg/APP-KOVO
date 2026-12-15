import { useEffect, useState } from 'react';
import { Card, Page, Table } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { input } from '../../marketing/shared';
import { Field, Header, Loading } from '../../marketing/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { ymd } from '../../fisico/data';
import { loadSettings, saveSettings, useVenta, type CadenceStep, type Deal, type Task } from '../../venta/api';

function Cadence() {
  const canEdit = useCanEdit();
  const [steps, setSteps] = useState<CadenceStep[] | null>(null);
  const [script, setScript] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let off = false;
    loadSettings()
      .then((s) => {
        if (off) return;
        setSteps(s.cadence);
        setScript(s.script);
      })
      .catch((e: Error) => !off && setErr(e.message));
    return () => {
      off = true;
    };
  }, []);
  const set = (i: number, patch: Partial<CadenceStep>) => setSteps((cur) => (cur || []).map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const save = async () => {
    setErr('');
    setMsg('');
    try {
      const s = await saveSettings({ cadence: steps || [], script });
      setSteps(s.cadence);
      setMsg('Cadencia guardada. Se aplicará a las propuestas que envíes desde ahora.');
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Card title="Cadencia después de enviar una propuesta">
      <p style={{ margin: '0 0 10px', fontSize: 12, color: ds.textSecondary }}>Cuando una oportunidad pasa a «Propuesta», se crea una tarea por cada paso, contando los días desde ese momento.</p>
      {steps === null ? (
        <p style={{ fontSize: 13, color: ds.textSecondary }}>{err || 'Cargando…'}</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {steps.map((s, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '70px 2fr 1fr auto', gap: 8 }}>
              <input style={input} type="number" min={0} value={s.day} disabled={!canEdit} aria-label="Día" onChange={(e) => set(i, { day: Number(e.target.value) })} />
              <input style={input} value={s.action} disabled={!canEdit} aria-label="Acción" onChange={(e) => set(i, { action: e.target.value })} />
              <input style={input} value={s.channel} disabled={!canEdit} aria-label="Canal" onChange={(e) => set(i, { channel: e.target.value })} />
              {canEdit ? (
                <button type="button" style={buttonSt(false)} onClick={() => setSteps(steps.filter((_, k) => k !== i))}>
                  Quitar
                </button>
              ) : null}
            </div>
          ))}
          {canEdit ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={buttonSt(false)} onClick={() => setSteps([...steps, { day: 0, action: '', channel: 'WhatsApp' }])}>
                Agregar paso
              </button>
              <button type="button" style={buttonSt()} onClick={() => void save()}>
                Guardar
              </button>
            </div>
          ) : null}
        </div>
      )}
      {err && steps !== null ? <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div> : null}
      {msg ? <div style={{ marginTop: 10 }}><Notice>{msg}</Notice></div> : null}
    </Card>
  );
}

export default function VtSeguimientoPage() {
  const tasks = useVenta<Task>('tasks');
  const deals = useVenta<Deal>('deals');
  const canEdit = useCanEdit();
  const fmt = useFmt();
  const today = ymd(new Date());
  const [text, setText] = useState('');
  const [dealId, setDealId] = useState('');
  const [due, setDue] = useState('');
  const [err, setErr] = useState('');

  const dealName = (id: number | null) => (id ? (deals.rows || []).find((d) => d.id === id)?.name || '—' : '—');
  const all = tasks.rows || [];
  const pending = all.filter((t) => !t.done);
  const now = pending.filter((t) => t.due_on <= today);
  const later = pending.filter((t) => t.due_on > today);
  const done = all.filter((t) => t.done).slice(0, 10);

  const guard = async (fn: () => Promise<unknown>) => {
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const row = (t: Task) => [
    canEdit ? (
      <input key="c" type="checkbox" checked={t.done} aria-label="Hecha" onChange={() => void guard(() => tasks.change(t.id, { done: !t.done }))} />
    ) : (
      ''
    ),
    <span key="x" style={{ textDecoration: t.done ? 'line-through' : 'none' }}>
      {t.text}
    </span>,
    dealName(t.deal_id),
    t.channel || '—',
    t.due_on < today && !t.done ? <Pill key="d" tone="bad">{fmt.date(t.due_on)} · atrasada</Pill> : fmt.date(t.due_on),
  ];
  const head = ['', 'Tarea', 'Oportunidad', 'Canal', 'Fecha'];

  return (
    <Page>
      <Header title="Seguimiento" sub="Nadie se queda sin respuesta. Los recordatorios salen de la cadencia que defines." />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {canEdit ? (
        <Card title="Nueva tarea">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            <Field label="Qué hay que hacer">
              <input style={input} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <Field label="Oportunidad">
              <select style={input} value={dealId} onChange={(e) => setDealId(e.target.value)}>
                <option value="">Ninguna</option>
                {(deals.rows || []).filter((d) => d.stage !== 'ganada' && d.stage !== 'perdida').map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fecha" hint="Vacía = hoy.">
              <input style={input} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
          </div>
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              style={buttonSt()}
              onClick={() =>
                void guard(async () => {
                  await tasks.add({ text, deal_id: dealId ? Number(dealId) : null, due_on: due || undefined });
                  setText('');
                  setDue('');
                })
              }
            >
              Guardar
            </button>
          </div>
        </Card>
      ) : null}
      <Loading error={tasks.error} ready={tasks.rows !== null}>
        <Card title={`Hoy y atrasadas · ${now.length}`}>
          <Table head={head} rows={now.map(row)} empty="Nada pendiente para hoy." />
        </Card>
        <Card title={`Próximas · ${later.length}`}>
          <Table head={head} rows={later.map(row)} empty="No hay tareas futuras." />
        </Card>
        {done.length ? (
          <Card title="Hechas recientemente">
            <Table head={head} rows={done.map(row)} />
          </Card>
        ) : null}
      </Loading>
      <Cadence />
    </Page>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Card, Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt, td, th, useFmt } from '../../fisico/format';
import { Grid, Notice, Pill, Stat } from '../../fisico/ui';
import { area, input } from '../../marketing/shared';
import { DateInput, Field, Header } from '../../marketing/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import {
  createProject,
  deleteProject,
  loadProjects,
  loadWonDeals,
  saveProject,
  type PjProject,
  type WonDeal,
} from '../../proyectos/api';
import { STAGES, cobroState, deadline, hoursUsed, isActive, matchCobro, stageLabel, stageTasks, totals, type CobroState } from '../../proyectos/calc';
import { buildProjects, enrichPayments, type PayRules } from '../../whop/whopModels';
import { panel, small, useDisplayCurrency, useWhopData } from '../../whop/whopShared';
import { getOrgCurrency } from '../../utils/orgCurrency';
import { loadPayRules } from './payRules';

const today = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const TONE: Record<string, 'good' | 'warn' | 'bad' | 'neutral'> = { bad: 'bad', warn: 'warn', neutral: 'neutral', good: 'good' };
const COBRO: Record<CobroState, [string, 'good' | 'warn' | 'bad' | 'neutral']> = {
  pagado: ['Pagado', 'good'],
  esperando: ['Falta pago final', 'warn'],
  fallido: ['Pago fallido', 'bad'],
  sin_cobros: ['Sin cobros', 'neutral'],
  sin_conexion: ['—', 'neutral'],
};
const num = (v: string) => (v === '' ? 0 : Number(v));

type Cobro = { state: CobroState; paid: number };

function NewProject({ onCreate, onCancel }: { onCreate: (b: Partial<PjProject>) => Promise<void>; onCancel: () => void }) {
  const [deals, setDeals] = useState<WonDeal[]>([]);
  const [f, setF] = useState({ deal_id: '', name: '', service: '', contact: '', amount: '', due_on: '', hours_est: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    loadWonDeals().then(setDeals).catch(() => undefined);
  }, []);
  const set = (k: keyof typeof f, v: string) => setF((c) => ({ ...c, [k]: v }));
  const pickDeal = (id: string) => {
    const d = deals.find((x) => String(x.id) === id);
    setF((c) => (d ? { ...c, deal_id: id, name: d.company || d.name, service: d.service, contact: d.contact, amount: String(d.amount) } : { ...c, deal_id: '' }));
  };
  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await onCreate({
        ...(f.deal_id ? { deal_id: Number(f.deal_id) } : {}),
        name: f.name,
        service: f.service,
        contact: f.contact,
        amount: num(f.amount),
        due_on: f.due_on || null,
        hours_est: num(f.hours_est),
      });
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Card title="Nuevo proyecto">
      {deals.length ? (
        <div style={{ marginBottom: 10, maxWidth: 420 }}>
          <Field label="Desde una venta ganada" hint="Trae el cliente, el servicio y el valor.">
            <select style={input} value={f.deal_id} onChange={(e) => pickDeal(e.target.value)}>
              <option value="">— Crear desde cero —</option>
              {deals.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.company || d.name} · {d.service || 'sin servicio'}
                </option>
              ))}
            </select>
          </Field>
        </div>
      ) : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
        <Field label="Cliente o proyecto">
          <input style={input} value={f.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Servicio">
          <input style={input} value={f.service} onChange={(e) => set('service', e.target.value)} />
        </Field>
        <Field label="Correo del cliente" hint="Sirve para enlazar sus cobros de Whop.">
          <input style={input} value={f.contact} onChange={(e) => set('contact', e.target.value)} />
        </Field>
        <Field label="Valor del proyecto">
          <input style={input} type="number" min={0} value={f.amount} onChange={(e) => set('amount', e.target.value)} />
        </Field>
        <Field label="Fecha de entrega">
          <DateInput style={input} value={f.due_on} onChange={(v) => set('due_on', v)} />
        </Field>
        <Field label="Horas estimadas">
          <input style={input} type="number" min={0} value={f.hours_est} onChange={(e) => set('hours_est', e.target.value)} />
        </Field>
      </div>
      {err ? <p style={{ color: ds.dangerText, fontSize: 13, margin: '8px 0 0' }}>{err}</p> : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" style={buttonSt(true)} disabled={busy} onClick={() => void save()}>
          Guardar
        </button>
        <button type="button" style={buttonSt(false)} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </Card>
  );
}

function Detail({ p, cobro, onSave, onDelete, onClose, fmtMoney }: { p: PjProject; cobro: Cobro; onSave: (b: Partial<PjProject>) => Promise<void>; onDelete: () => Promise<void>; onClose: () => void; fmtMoney: (n: number) => string }) {
  const canEdit = useCanEdit();
  const [f, setF] = useState({ name: p.name, service: p.service, contact: p.contact, owner: p.owner, amount: String(p.amount), due_on: p.due_on || '', hours_est: String(p.hours_est), notes: p.notes });
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newTask, setNewTask] = useState('');
  const [hrs, setHrs] = useState({ on: today(), h: '', note: '' });
  const set = (k: keyof typeof f, v: string) => setF((c) => ({ ...c, [k]: v }));
  const run = async (fn: () => Promise<void>) => {
    setErr('');
    setSaved(false);
    try {
      await fn();
      return true;
    } catch (e) {
      setErr((e as Error).message || 'No se pudo guardar');
      return false;
    }
  };
  const saveFields = async () => {
    setBusy(true);
    const ok = await run(() => onSave({ name: f.name, service: f.service, contact: f.contact, owner: f.owner, amount: num(f.amount), due_on: f.due_on || null, hours_est: num(f.hours_est), notes: f.notes }));
    setBusy(false);
    setSaved(ok);
  };
  const [cl, tone] = COBRO[cobro.state];
  const used = hoursUsed(p);
  return (
    <Card title={p.name}>
      <p style={{ ...small, margin: '0 0 10px' }}>
        {p.service || 'Sin servicio'} · {stageLabel(p.stage)}
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        <Field label="Etapa">
          <select style={input} value={p.stage} disabled={!canEdit} onChange={(e) => void run(() => onSave({ stage: Number(e.target.value) }))}>
            {STAGES.map((s, i) => (
              <option key={s} value={i + 1}>
                {stageLabel(i + 1)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Fecha de entrega">
          <DateInput style={input} disabled={!canEdit} value={f.due_on} onChange={(v) => set('due_on', v)} />
        </Field>
        <Field label="Cliente o proyecto">
          <input style={input} disabled={!canEdit} value={f.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Servicio">
          <input style={input} disabled={!canEdit} value={f.service} onChange={(e) => set('service', e.target.value)} />
        </Field>
        <Field label="Correo del cliente">
          <input style={input} disabled={!canEdit} value={f.contact} onChange={(e) => set('contact', e.target.value)} />
        </Field>
        <Field label="Responsable">
          <input style={input} disabled={!canEdit} value={f.owner} onChange={(e) => set('owner', e.target.value)} />
        </Field>
        <Field label="Valor del proyecto">
          <input style={input} type="number" min={0} disabled={!canEdit} value={f.amount} onChange={(e) => set('amount', e.target.value)} />
        </Field>
        <Field label="Horas estimadas">
          <input style={input} type="number" min={0} disabled={!canEdit} value={f.hours_est} onChange={(e) => set('hours_est', e.target.value)} />
        </Field>
      </div>
      <div style={{ marginTop: 8 }}>
        <Field label="Notas">
          <textarea style={area} disabled={!canEdit} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </Field>
      </div>
      {canEdit ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button type="button" style={buttonSt(true)} disabled={busy} onClick={() => void saveFields()}>
            Guardar
          </button>
          <button type="button" style={buttonSt(false)} onClick={onClose}>
            Cerrar
          </button>
          {err ? <span role="alert" style={{ alignSelf: 'center', color: ds.dangerText, fontSize: 13 }}>{err}</span> : null}
          {saved && !err ? <span role="status" style={{ alignSelf: 'center', color: ds.successText, fontSize: 13, fontWeight: 600 }}>✓ Guardado</span> : null}
        </div>
      ) : (
        <div style={{ marginTop: 10 }}>
          <button type="button" style={buttonSt(false)} onClick={onClose}>
            Cerrar
          </button>
        </div>
      )}

      <h4 style={{ margin: '18px 0 6px', fontSize: 14, color: ds.textPrimary }}>Etapas y tareas</h4>
      {STAGES.map((s, i) => {
        const n = i + 1;
        const list = p.tasks.map((t, idx) => ({ t, idx })).filter((x) => x.t.stage === n);
        return (
          <div key={s} style={{ margin: '8px 0', opacity: n < p.stage ? 0.65 : 1 }}>
            <div style={{ fontSize: 13, fontWeight: n === p.stage ? 800 : 600, color: n === p.stage ? ds.brand : ds.textPrimary }}>
              {n < p.stage ? '✓ ' : ''}
              {stageLabel(n)}
              {n === p.stage ? ' · etapa actual' : ''}
            </div>
            {list.map(({ t, idx }) => (
              <label key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '3px 0 3px 14px', color: ds.textPrimary }}>
                <input
                  type="checkbox"
                  checked={t.done}
                  disabled={!canEdit}
                  onChange={() => void run(() => onSave({ tasks: p.tasks.map((x, j) => (j === idx ? { ...x, done: !x.done } : x)) }))}
                />
                <span style={{ flex: 1, textDecoration: t.done ? 'line-through' : 'none' }}>{t.text}</span>
                {canEdit ? (
                  <button type="button" aria-label="Quitar tarea" style={{ border: 0, background: 'none', cursor: 'pointer', color: ds.textMuted }} onClick={() => void run(() => onSave({ tasks: p.tasks.filter((_, j) => j !== idx) }))}>
                    ✕
                  </button>
                ) : null}
              </label>
            ))}
          </div>
        );
      })}
      {canEdit ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <input style={input} placeholder={`Nueva tarea para ${stageLabel(p.stage)}`} value={newTask} onChange={(e) => setNewTask(e.target.value)} />
          <button
            type="button"
            style={buttonSt(false)}
            disabled={!newTask.trim()}
            onClick={() => void run(async () => { await onSave({ tasks: [...p.tasks, { text: newTask.trim(), stage: p.stage, done: false }] }); setNewTask(''); })}
          >
            Agregar
          </button>
        </div>
      ) : null}

      <h4 style={{ margin: '18px 0 6px', fontSize: 14, color: ds.textPrimary }}>
        Horas: {used} de {p.hours_est} estimadas
      </h4>
      {p.hours.slice(-6).reverse().map((h, i) => (
        <div key={i} style={{ fontSize: 13, color: ds.textPrimary, margin: '2px 0' }}>
          {h.on} · <b>{h.h} h</b> {h.note ? `· ${h.note}` : ''}
        </div>
      ))}
      {canEdit ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
          <DateInput style={{ ...input, width: 140 }} value={hrs.on} onChange={(v) => setHrs({ ...hrs, on: v })} />
          <input style={{ ...input, width: 80 }} type="number" min={0} step="0.5" placeholder="Horas" value={hrs.h} onChange={(e) => setHrs({ ...hrs, h: e.target.value })} />
          <input style={{ ...input, flex: 1, minWidth: 120 }} placeholder="Nota" value={hrs.note} onChange={(e) => setHrs({ ...hrs, note: e.target.value })} />
          <button
            type="button"
            style={buttonSt(false)}
            disabled={!(Number(hrs.h) > 0)}
            onClick={() => void run(async () => { await onSave({ hours: [...p.hours, { on: hrs.on, h: Number(hrs.h), note: hrs.note }] }); setHrs({ on: today(), h: '', note: '' }); })}
          >
            Anotar horas
          </button>
        </div>
      ) : null}

      <h4 style={{ margin: '18px 0 6px', fontSize: 14, color: ds.textPrimary }}>Cobros</h4>
      <p style={{ ...small, margin: 0 }}>
        <Pill tone={tone}>{cl}</Pill>
        {cobro.state === 'sin_conexion' ? ' Conecta Whop para ver los cobros de este proyecto.' : cobro.paid > 0 ? ` Cobrado hasta ahora: ${fmtMoney(cobro.paid)}.` : ''}
      </p>
      <p style={{ ...small, margin: '4px 0 0', fontSize: 12 }}>Se leen de «Cobros de proyectos» por el correo del cliente, o por el nombre y el servicio.</p>

      {canEdit ? (
        <div style={{ marginTop: 18 }}>
          <button
            type="button"
            style={{ ...buttonSt(false), color: ds.dangerText }}
            onClick={() => {
              if (window.confirm(`¿Borrar el proyecto «${p.name}»? No se puede deshacer.`)) void run(onDelete);
            }}
          >
            Borrar proyecto
          </button>
        </div>
      ) : null}
    </Card>
  );
}

export default function ProyectosPage() {
  const canEdit = useCanEdit();
  const fmt = useFmt();
  const [projects, setProjects] = useState<PjProject[] | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'lista' | 'tablero'>('lista');
  const [stageFilter, setStageFilter] = useState('activos');
  const [selId, setSelId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [dragId, setDragId] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<number | null>(null);
  const [rules, setRules] = useState<PayRules>({});
  const { conn, data } = useWhopData();
  const fx = useDisplayCurrency(data?.summary.currency || 'USD');

  useEffect(() => {
    loadProjects().then(setProjects).catch((e: Error) => setError(e.message));
    loadPayRules().then(setRules).catch(() => undefined);
  }, []);

  const connected = Boolean(conn?.connected && conn.status !== 'reauth' && data);
  const whopProjects = useMemo(() => (connected && data ? buildProjects(enrichPayments(data.payments, data.memberships), rules) : []), [connected, data, rules]);
  const list = useMemo(() => projects || [], [projects]);
  const day = today();
  const cobroOf = useCallback(
    (p: PjProject): Cobro => {
      const w = matchCobro(p, whopProjects);
      const paid = w && fx.shownCur === getOrgCurrency() ? w.paid * fx.k : 0;
      return { state: cobroState(w, connected), paid };
    },
    [whopProjects, connected, fx.shownCur, fx.k],
  );

  const t = totals(list, day);
  const pending = useMemo(() => {
    if (!connected || fx.shownCur !== getOrgCurrency()) return null;
    const open = list.filter((p) => p.amount > 0 && cobroOf(p).state !== 'pagado');
    return { sum: open.reduce((s, p) => s + Math.max(0, p.amount - cobroOf(p).paid), 0), n: open.length };
  }, [list, connected, fx.shownCur, cobroOf]);

  const shown = list.filter((p) => (stageFilter === 'activos' ? isActive(p) : stageFilter === 'todos' ? true : p.stage === Number(stageFilter)));
  const sel = list.find((p) => p.id === selId) || null;

  const update = async (p: PjProject, body: Partial<PjProject>) => {
    const next = await saveProject(p.id, body);
    setProjects((cur) => (cur || []).map((x) => (x.id === p.id ? next : x)));
  };
  const move = useCallback(
    async (id: number, stage: number) => {
      const p = (projects || []).find((x) => x.id === id);
      if (!p || p.stage === stage || !canEdit) return;
      const before = projects;
      setProjects((cur) => (cur || []).map((x) => (x.id === id ? { ...x, stage } : x)));
      try {
        const next = await saveProject(id, { stage });
        setProjects((cur) => (cur || []).map((x) => (x.id === id ? next : x)));
      } catch (e) {
        setProjects(before);
        setError((e as Error).message);
      }
    },
    [projects, canEdit],
  );

  // Arrastre con el dedo: se mantiene pulsada la tarjeta y se suelta sobre otra columna.
  const board = useRef<HTMLDivElement>(null);
  const moveRef = useRef(move);
  useEffect(() => {
    moveRef.current = move;
  }, [move]);
  useEffect(() => {
    const el = board.current;
    if (!el || view !== 'tablero' || !canEdit) return undefined;
    let timer: number | undefined;
    let active: number | null = null;
    let col: number | null = null;
    let sx = 0;
    let sy = 0;
    const reset = () => {
      window.clearTimeout(timer);
      active = null;
      col = null;
      setDragId(null);
      setOverCol(null);
    };
    const start = (e: TouchEvent) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-card]');
      if (!card) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      timer = window.setTimeout(() => {
        active = Number(card.dataset.card);
        setDragId(active);
      }, 350);
    };
    const mv = (e: TouchEvent) => {
      const t0 = e.touches[0];
      if (active == null) {
        if (Math.abs(t0.clientX - sx) > 8 || Math.abs(t0.clientY - sy) > 8) window.clearTimeout(timer);
        return;
      }
      e.preventDefault();
      const c = document.elementFromPoint(t0.clientX, t0.clientY)?.closest<HTMLElement>('[data-col]');
      col = c ? Number(c.dataset.col) : null;
      setOverCol(col);
    };
    const end = () => {
      if (active != null && col != null) void moveRef.current(active, col);
      reset();
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', mv, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', reset);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', mv);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', reset);
    };
  }, [view, canEdit]);

  const onDrop = (e: DragEvent, stage: number) => {
    e.preventDefault();
    const id = Number(e.dataTransfer.getData('text/plain')) || dragId;
    setOverCol(null);
    setDragId(null);
    if (id) void move(id, stage);
  };

  const head = (
    <Header
      title="Proyectos en curso"
      sub="Lo que ya vendiste y estás entregando."
      right={
        canEdit ? (
          <button type="button" style={buttonSt(true)} onClick={() => setCreating(true)}>
            Nuevo proyecto
          </button>
        ) : undefined
      }
    />
  );

  return (
    <Page>
      {head}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!projects && !error ? <p style={small}>Cargando…</p> : null}
      {projects ? (
        <>
          <Grid min={190}>
            <Stat label="Proyectos activos" value={fmt.n(t.active)} hint={`${t.notStarted} por empezar`} />
            <Stat label="Entregan esta semana" value={fmt.n(t.dueWeek)} hint={t.overdue ? `${t.overdue} ${t.overdue === 1 ? 'está atrasado' : 'están atrasados'}` : 'Ninguno atrasado'} tone={t.overdue ? 'bad' : undefined} />
            <Stat label="Horas este mes" value={`${fmt.n(t.hoursMonth)} h`} hint={`de ${fmt.n(t.hoursEstActive)} h estimadas en activos`} />
            <Stat label="Por cobrar" value={pending ? fmt.money(pending.sum) : '—'} hint={pending ? `${pending.n} ${pending.n === 1 ? 'proyecto' : 'proyectos'} sin cobro completo` : connected ? 'Muestra las cifras en tu moneda' : 'Conecta Whop para verlo'} />
          </Grid>

          {creating ? (
            <NewProject
              onCancel={() => setCreating(false)}
              onCreate={async (b) => {
                const p = await createProject(b);
                setProjects((cur) => [p, ...(cur || [])]);
                setCreating(false);
                setSelId(p.id);
              }}
            />
          ) : null}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" style={buttonSt(view === 'lista')} onClick={() => setView('lista')}>
              Lista
            </button>
            <button type="button" style={buttonSt(view === 'tablero')} onClick={() => setView('tablero')}>
              Tablero
            </button>
            {view === 'lista' ? (
              <select aria-label="Filtrar por etapa" style={{ ...input, width: 'auto' }} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
                <option value="activos">Etapa: activos</option>
                <option value="todos">Etapa: todas</option>
                {STAGES.map((s, i) => (
                  <option key={s} value={i + 1}>
                    {stageLabel(i + 1)}
                  </option>
                ))}
              </select>
            ) : (
              <span style={{ fontSize: 12, color: ds.textMuted }}>{canEdit ? 'Arrastra una tarjeta a otra columna para cambiarla de etapa.' : 'Solo el dueño y los administradores mueven las tarjetas.'}</span>
            )}
          </div>

          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={{ flex: '1 1 560px', minWidth: 0 }}>
              {view === 'lista' ? (
                <div style={{ ...panel, overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr>
                        <th style={th}>Proyecto</th>
                        <th style={th}>Etapa</th>
                        <th style={th}>Entrega</th>
                        <th style={th}>Avance</th>
                        <th style={th}>Horas</th>
                        <th style={th}>Cobro</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((p) => {
                        const dl = deadline(p, day);
                        const [cl, ct] = COBRO[cobroOf(p).state];
                        const tk = stageTasks(p);
                        return (
                          <tr key={p.id} onClick={() => setSelId(p.id)} style={{ cursor: 'pointer', background: p.id === selId ? ds.bgSubtle : undefined }}>
                            <td style={td}>
                              <div style={{ fontWeight: 600, color: ds.textPrimary }}>{p.name}</div>
                              <div style={{ fontSize: 12, color: ds.textMuted }}>{p.service || '—'}</div>
                            </td>
                            <td style={td} onClick={(e) => e.stopPropagation()}>
                              <select aria-label={`Etapa de ${p.name}`} style={{ ...input, width: 'auto', padding: '5px 8px' }} value={p.stage} disabled={!canEdit} onChange={(e) => void move(p.id, Number(e.target.value))}>
                                {STAGES.map((s, i) => (
                                  <option key={s} value={i + 1}>
                                    {stageLabel(i + 1)}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td style={{ ...td, whiteSpace: 'nowrap' }}>
                              <div>{p.due_on || '—'}</div>
                              <Pill tone={TONE[dl.tone]}>{dl.label}</Pill>
                            </td>
                            <td style={{ ...td, whiteSpace: 'nowrap' }}>
                              <div style={{ width: 90, height: 7, borderRadius: 5, background: ds.bgSubtle, display: 'inline-block', verticalAlign: 'middle' }}>
                                <div style={{ width: `${(p.stage / 6) * 100}%`, height: '100%', borderRadius: 5, background: ds.brand }} />
                              </div>{' '}
                              {p.stage} de 6{tk ? <div style={{ fontSize: 12, color: ds.textMuted }}>{tk.done}/{tk.total} tareas</div> : null}
                            </td>
                            <td style={{ ...td, whiteSpace: 'nowrap', color: hoursUsed(p) > p.hours_est && p.hours_est > 0 ? ds.dangerText : ds.textPrimary }}>
                              {hoursUsed(p)} / {p.hours_est} h
                            </td>
                            <td style={td}>
                              <Pill tone={ct}>{cl}</Pill>
                            </td>
                          </tr>
                        );
                      })}
                      {!shown.length ? (
                        <tr>
                          <td style={{ ...td, textAlign: 'center', color: ds.textMuted, padding: '28px 10px' }} colSpan={6}>
                            {list.length ? 'No hay proyectos con este filtro.' : 'Aún no hay proyectos. Crea el primero con «Nuevo proyecto», o desde una venta ganada.'}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div ref={board} style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(170px, 1fr))', gap: 8, overflowX: 'auto', paddingBottom: 6 }}>
                  {STAGES.map((s, i) => {
                    const n = i + 1;
                    const cards = list.filter((p) => p.stage === n);
                    return (
                      <div
                        key={s}
                        data-col={n}
                        onDragOver={(e) => {
                          if (canEdit) {
                            e.preventDefault();
                            setOverCol(n);
                          }
                        }}
                        onDragLeave={() => setOverCol((c) => (c === n ? null : c))}
                        onDrop={(e) => onDrop(e, n)}
                        style={{ background: overCol === n ? '#e3ecfd' : ds.bgSubtle, outline: overCol === n ? `2px dashed ${ds.brand}` : 'none', borderRadius: 10, padding: 8, minHeight: 140 }}
                      >
                        <div style={{ fontSize: 11, fontWeight: 700, color: ds.textSecondary, textTransform: 'uppercase', marginBottom: 6 }}>
                          {stageLabel(n)} · {cards.length}
                        </div>
                        {cards.map((p) => {
                          const dl = deadline(p, day);
                          return (
                            <div
                              key={p.id}
                              className="kv-drag-card"
                              data-card={p.id}
                              draggable={canEdit}
                              onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', String(p.id));
                                e.dataTransfer.effectAllowed = 'move';
                                setDragId(p.id);
                              }}
                              onDragEnd={() => {
                                setDragId(null);
                                setOverCol(null);
                              }}
                              onClick={() => setSelId(p.id)}
                              style={{ background: ds.bgCard, border: `1px solid ${p.id === selId ? ds.brand : ds.borderCard}`, borderRadius: 8, padding: '8px 10px', marginBottom: 6, fontSize: 12.5, cursor: canEdit ? 'grab' : 'pointer', opacity: dragId === p.id ? 0.4 : 1, userSelect: 'none' }}
                            >
                              <div style={{ fontWeight: 700, color: ds.textPrimary }}>{p.name}</div>
                              <div style={{ color: ds.textMuted }}>{p.service || '—'}</div>
                              <div style={{ marginTop: 4 }}>
                                <Pill tone={TONE[dl.tone]}>{dl.label}</Pill>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {sel ? (
              <div style={{ flex: '1 1 340px', maxWidth: 480, minWidth: 0 }}>
                <Detail key={sel.id} p={sel} cobro={cobroOf(sel)} fmtMoney={fmt.money} onSave={(b) => update(sel, b)} onClose={() => setSelId(null)} onDelete={async () => { await deleteProject(sel.id); setProjects((cur) => (cur || []).filter((x) => x.id !== sel.id)); setSelId(null); }} />
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </Page>
  );
}

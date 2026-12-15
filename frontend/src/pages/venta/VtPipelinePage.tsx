import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { loadList, TYPE_LABEL, type Lead, type Piece } from '../../marketing/api';
import { area, input } from '../../marketing/shared';
import { Field, Header, Loading } from '../../marketing/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { STAGE_LABEL, STAGES, useVenta, type Deal, type DealStage } from '../../venta/api';

function DealEditor({ deal, origin, onSave, onDelete, onClose }: { deal: Deal; origin: string; onSave: (d: Partial<Deal>) => Promise<void>; onDelete: () => Promise<void>; onClose: () => void }) {
  const canEdit = useCanEdit();
  const [f, setF] = useState<Deal>(deal);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Deal>(k: K, v: Deal[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={`Oportunidad: ${deal.name}`}>
      <p style={{ margin: '0 0 10px', fontSize: 12, color: ds.textSecondary }}>
        Viene de: <b>{origin || 'sin pieza'}</b> · {TYPE_LABEL[deal.mk_type]}
        {deal.angle ? ` · ángulo ${deal.angle}` : ''}
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
        <Field label="Nombre">
          <input style={input} value={f.name} disabled={!canEdit} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Empresa">
          <input style={input} value={f.company} disabled={!canEdit} onChange={(e) => set('company', e.target.value)} />
        </Field>
        <Field label="Contacto">
          <input style={input} value={f.contact} disabled={!canEdit} onChange={(e) => set('contact', e.target.value)} />
        </Field>
        <Field label="Servicio">
          <input style={input} value={f.service} disabled={!canEdit} onChange={(e) => set('service', e.target.value)} />
        </Field>
        <Field label="Importe">
          <input style={input} type="number" min={0} value={f.amount} disabled={!canEdit} onChange={(e) => set('amount', Number(e.target.value))} />
        </Field>
        <Field label="Quién responde">
          <input style={input} value={f.owner} disabled={!canEdit} onChange={(e) => set('owner', e.target.value)} />
        </Field>
        <Field label="Etapa">
          <select style={input} value={f.stage} disabled={!canEdit} onChange={(e) => set('stage', e.target.value as DealStage)}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        {f.stage === 'perdida' ? (
          <Field label="Motivo de la pérdida">
            <input style={input} value={f.lost_reason} disabled={!canEdit} onChange={(e) => set('lost_reason', e.target.value)} />
          </Field>
        ) : null}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10, marginTop: 10 }}>
        <Field label="Próximo paso">
          <input style={input} value={f.next_step} disabled={!canEdit} onChange={(e) => set('next_step', e.target.value)} />
        </Field>
        <Field label="Notas">
          <textarea style={area} value={f.notes} disabled={!canEdit} onChange={(e) => set('notes', e.target.value)} />
        </Field>
      </div>
      {f.stage === 'ganada' && deal.stage === 'ganada' ? (
        <div style={{ marginTop: 10 }}>
          <Notice>
            Venta ganada. Registra el cobro en <Link to="/cobros-proyectos">Cobros de proyectos</Link> y pide el testimonio cuando termines.
          </Notice>
        </div>
      ) : null}
      {err ? <div style={{ marginTop: 10 }}><Notice tone="bad">{err}</Notice></div> : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        {canEdit ? (
          <>
            <button type="button" style={buttonSt()} disabled={busy} onClick={() => void run(async () => { await onSave(f); onClose(); })}>
              Guardar
            </button>
            <button
              type="button"
              style={buttonSt(false)}
              disabled={busy}
              onClick={() => {
                if (window.confirm('¿Borrar esta oportunidad y sus tareas? No se puede deshacer.')) void run(async () => { await onDelete(); onClose(); });
              }}
            >
              Borrar
            </button>
          </>
        ) : null}
        <button type="button" style={buttonSt(false)} onClick={onClose}>
          Cerrar
        </button>
      </div>
    </Card>
  );
}

export default function VtPipelinePage() {
  const deals = useVenta<Deal>('deals');
  const canEdit = useCanEdit();
  const fmt = useFmt();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [leadId, setLeadId] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    let off = false;
    Promise.all([loadList<Lead>('leads'), loadList<Piece>('pieces')])
      .then(([l, p]) => {
        if (off) return;
        setLeads(l);
        setPieces(p);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, []);

  const taken = useMemo(() => new Set((deals.rows || []).map((d) => d.lead_id).filter(Boolean)), [deals.rows]);
  const free = leads.filter((l) => !taken.has(l.id) && l.status !== 'no_encaja');
  const pieceName = (id: number | null) => (id ? pieces.find((p) => p.id === id)?.title || '' : '');
  const opened = (deals.rows || []).find((d) => d.id === openId) || null;

  const create = async () => {
    setErr('');
    try {
      const d = await deals.add(leadId ? { lead_id: Number(leadId) } : { name });
      setLeadId('');
      setName('');
      setOpenId(d.id);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const move = async (d: Deal, dir: 1 | -1) => {
    const order = STAGES.slice(0, 5);
    const next = order[order.indexOf(d.stage) + dir];
    if (!next) return;
    setErr('');
    try {
      await deals.change(d.id, { stage: next });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <Page>
      <Header title="Pipeline" sub="Cada lead calificado pasa por etapas hasta ganar o perder." />
      <Loading error={deals.error} ready={deals.rows !== null}>
        {canEdit ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select style={{ ...input, width: 'auto', maxWidth: 260 }} value={leadId} onChange={(e) => setLeadId(e.target.value)} aria-label="Lead de Marketing">
              <option value="">Desde un lead de Marketing…</option>
              {free.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            {!leadId ? <input style={{ ...input, maxWidth: 240 }} placeholder="o escribe un nombre" value={name} onChange={(e) => setName(e.target.value)} /> : null}
            <button type="button" style={buttonSt()} onClick={() => void create()}>
              Crear oportunidad
            </button>
          </div>
        ) : null}
        {err ? <Notice tone="bad">{err}</Notice> : null}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, alignItems: 'start' }}>
          {STAGES.map((st) => {
            const col = (deals.rows || []).filter((d) => d.stage === st);
            return (
              <div key={st} style={{ background: ds.bgSubtle, borderRadius: 12, padding: 10, minHeight: 100 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: ds.textSecondary }}>
                  {STAGE_LABEL[st].toUpperCase()} · {col.length}
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: st === 'ganada' ? ds.successText : st === 'perdida' ? ds.dangerText : ds.brand, margin: '2px 0 8px' }}>
                  {fmt.money(col.reduce((s, d) => s + d.amount, 0))}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {col.map((d) => (
                    <div key={d.id} style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <button type="button" onClick={() => setOpenId(d.id)} style={{ all: 'unset', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>
                        {d.name}
                      </button>
                      <div style={{ fontSize: 12, color: ds.textSecondary }}>{fmt.money(d.amount)}</div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {d.angle ? <Pill tone="info">{d.angle}</Pill> : null}
                        {st === 'perdida' && d.lost_reason ? <Pill tone="bad">{d.lost_reason}</Pill> : null}
                        {!d.next_step && st !== 'ganada' && st !== 'perdida' ? <Pill tone="warn">Sin próximo paso</Pill> : null}
                      </div>
                      {canEdit && st !== 'perdida' ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" style={{ ...buttonSt(false), padding: '3px 9px' }} disabled={st === 'conversacion'} onClick={() => void move(d, -1)} aria-label="Mover a la etapa anterior">
                            ←
                          </button>
                          <button type="button" style={{ ...buttonSt(false), padding: '3px 9px' }} disabled={st === 'ganada'} onClick={() => void move(d, 1)} aria-label="Mover a la etapa siguiente">
                            →
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {opened ? (
          <DealEditor
            key={opened.id}
            deal={opened}
            origin={pieceName(opened.piece_id)}
            onSave={async (d) => void (await deals.change(opened.id, d))}
            onDelete={() => deals.remove(opened.id)}
            onClose={() => setOpenId(null)}
          />
        ) : null}
      </Loading>
    </Page>
  );
}

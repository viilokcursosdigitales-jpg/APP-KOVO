import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Page, Table } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { input } from '../../marketing/shared';
import { Field, Header, Loading } from '../../marketing/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { OPEN_STAGES, useVenta, type Deal } from '../../venta/api';
import { proposalText, proposalTotal } from '../../venta/calc';

type Item = { name: string; price: number };

function Builder({ deal, onSave }: { deal: Deal; onSave: (patch: Partial<Deal>) => Promise<void> }) {
  const canEdit = useCanEdit();
  const fmt = useFmt();
  const [items, setItems] = useState<Item[]>(deal.items.length ? deal.items : [{ name: deal.service || 'Servicio principal', price: deal.amount }]);
  const [valid, setValid] = useState(deal.valid_until || '');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const total = proposalTotal(items.filter((i) => i.name.trim()));
  const set = (i: number, patch: Partial<Item>) => setItems((cur) => cur.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const save = async (extra: Partial<Deal> = {}) => {
    setErr('');
    setMsg('');
    try {
      await onSave({ items: items.filter((i) => i.name.trim()), amount: total, valid_until: valid || null, ...extra });
      setMsg('Guardado.');
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const copy = async () => {
    setErr('');
    try {
      await navigator.clipboard.writeText(proposalText({ ...deal, items }, fmt.money, valid || null));
      setMsg('Texto copiado. Pégalo en WhatsApp.');
    } catch {
      setErr('No se pudo copiar. Selecciona el texto de la vista previa y cópialo.');
    }
  };

  return (
    <Card title={`Propuesta · ${deal.name}`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {items.map((it, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: 8 }}>
            <input style={input} placeholder="Servicio" value={it.name} disabled={!canEdit} onChange={(e) => set(i, { name: e.target.value })} />
            <input style={input} type="number" min={0} placeholder="Precio" value={it.price} disabled={!canEdit} onChange={(e) => set(i, { price: Number(e.target.value) })} />
            {canEdit ? (
              <button type="button" style={buttonSt(false)} onClick={() => setItems(items.filter((_, k) => k !== i))}>
                Quitar
              </button>
            ) : null}
          </div>
        ))}
        {canEdit && items.length < 20 ? (
          <div>
            <button type="button" style={buttonSt(false)} onClick={() => setItems([...items, { name: '', price: 0 }])}>
              Agregar servicio
            </button>
          </div>
        ) : null}
      </div>
      <div style={{ margin: '12px 0', fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Total: {fmt.money(total)}</div>
      <div style={{ maxWidth: 240 }}>
        <Field label="Válida hasta">
          <input style={input} type="date" value={valid} disabled={!canEdit} onChange={(e) => setValid(e.target.value)} />
        </Field>
      </div>
      <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 13, background: ds.bgSubtle, borderRadius: 10, padding: 12, margin: '12px 0', color: ds.textPrimary }}>
        {proposalText({ ...deal, items }, fmt.money, valid || null)}
      </pre>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice>{msg}</Notice> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={buttonSt()} onClick={() => void copy()}>
          Copiar para WhatsApp
        </button>
        {canEdit ? (
          <>
            <button type="button" style={buttonSt(false)} onClick={() => void save()}>
              Guardar
            </button>
            {deal.stage === 'conversacion' || deal.stage === 'diagnostico' ? (
              <button type="button" style={buttonSt(false)} onClick={() => void save({ stage: 'propuesta' })}>
                Marcar como enviada
              </button>
            ) : null}
            <button type="button" style={buttonSt(false)} onClick={() => void save({ stage: 'ganada' })}>
              Marcar como ganada
            </button>
          </>
        ) : null}
      </div>
    </Card>
  );
}

export default function VtPropuestasPage() {
  const deals = useVenta<Deal>('deals');
  const fmt = useFmt();
  const [openId, setOpenId] = useState<number | null>(null);
  const open = (deals.rows || []).filter((d) => OPEN_STAGES.includes(d.stage));
  const won = (deals.rows || []).filter((d) => d.stage === 'ganada');
  const opened = open.find((d) => d.id === openId) || null;

  return (
    <Page>
      <Header title="Propuestas y cierre" sub="Arma la propuesta desde tus servicios, envíala y registra el cierre." />
      <Notice>El PDF de la propuesta no está en esta versión. Por ahora copias el texto y lo envías por WhatsApp.</Notice>
      <Loading error={deals.error} ready={deals.rows !== null}>
        <Card title="Oportunidades abiertas">
          <Table
            head={['Nombre', 'Etapa', 'Importe', 'Vigencia', '']}
            rows={open.map((d) => [
              d.name,
              <Pill key="s" tone={d.stage === 'propuesta' ? 'warn' : 'neutral'}>{d.stage === 'propuesta' ? 'Propuesta enviada' : d.stage === 'negociacion' ? 'Negociación' : d.stage === 'diagnostico' ? 'Diagnóstico' : 'Conversación'}</Pill>,
              fmt.money(d.amount),
              d.valid_until ? fmt.date(d.valid_until) : '—',
              <button key="b" type="button" style={buttonSt(false)} onClick={() => setOpenId(d.id)}>
                Armar propuesta
              </button>,
            ])}
            empty="No hay oportunidades abiertas. Créalas en Pipeline."
          />
        </Card>
        {opened ? <Builder key={opened.id} deal={opened} onSave={async (p) => void (await deals.change(opened.id, p))} /> : null}
        <Card title="Al ganar una venta">
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: ds.textPrimary, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <li>
              Registra el cobro en <Link to="/cobros-proyectos">Cobros de proyectos</Link>.
            </li>
            <li>Confirma la fecha de entrega con la persona.</li>
            <li>Pide el testimonio al terminar.</li>
          </ol>
          {won.length ? <p style={{ margin: '10px 0 0', fontSize: 12, color: ds.textSecondary }}>Ganadas: {won.map((d) => `${d.name} (${fmt.money(d.amount)})`).join(' · ')}</p> : null}
        </Card>
      </Loading>
    </Page>
  );
}

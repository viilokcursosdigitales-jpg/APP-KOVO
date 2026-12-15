import { useEffect, useState } from 'react';
import { Card, Page, Table } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { buttonSt, useFmt } from '../../fisico/format';
import { Grid, Notice, Stat } from '../../fisico/ui';
import { smallInput } from '../../control/styles';
import { loadResults, TYPE_LABEL, useRows, type MkType, type Results, type Spend } from '../../marketing/api';
import { useCanEdit } from '../../marketing/useCanEdit';
import { Header } from '../../marketing/ui';
import { input, monthNow } from '../../marketing/shared';

const cpl = (spend: number, leads: number) => (leads > 0 && spend > 0 ? spend / leads : null);
const share = (q: number, n: number) => (n > 0 ? (q / n) * 100 : null);

export default function MkResultadosPage() {
  const fmt = useFmt();
  const canEdit = useCanEdit();
  const [month, setMonth] = useState(monthNow());
  const [res, setRes] = useState<{ month: string; data: Results | null; error: string } | null>(null);
  const spend = useRows<Spend>('spend');
  const [form, setForm] = useState<{ mk_type: MkType; amount: string; note: string }>({ mk_type: 'hibrido', amount: '', note: '' });
  const [err, setErr] = useState('');

  useEffect(() => {
    let off = false;
    loadResults(month)
      .then((data) => !off && setRes({ month, data, error: '' }))
      .catch((e: Error) => !off && setRes({ month, data: null, error: e.message }));
    return () => {
      off = true;
    };
  }, [month, spend.rows]);

  const r = res && res.month === month ? res : null;
  const data = r?.data || null;
  const monthSpend = (spend.rows || []).filter((s) => s.month === month);

  const addSpend = async () => {
    setErr('');
    try {
      await spend.add({ month, mk_type: form.mk_type, amount: Number(form.amount), note: form.note });
      setForm({ ...form, amount: '', note: '' });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <Page>
      <Header
        title="Resultados"
        sub="Qué tipo de marketing y qué ángulo traen leads."
        right={<input style={smallInput} type="month" value={month} aria-label="Mes" onChange={(e) => e.target.value && setMonth(e.target.value)} />}
      />
      {r?.error ? <Notice tone="bad">{r.error}</Notice> : null}
      {!r && !res?.error ? <p style={{ fontSize: 13, color: ds.textSecondary }}>Calculando…</p> : null}
      {data ? (
        <>
          {!data.meta.connected ? <Notice>Meta Ads no está conectado: el gasto de anuncios solo incluye lo que anotes a mano abajo.</Notice> : null}
          {data.meta.error ? <Notice tone="warn">{data.meta.error}</Notice> : null}
          <Grid min={170}>
            <Stat label="Inversión" value={fmt.money(data.totals.spend)} cur={data.totals.spend} prev={data.previous.spend} inverse />
            <Stat label="Leads" value={fmt.n(data.totals.leads)} cur={data.totals.leads} prev={data.previous.leads} />
            <Stat label="Costo por lead" value={fmt.money(cpl(data.totals.spend, data.totals.leads))} cur={cpl(data.totals.spend, data.totals.leads)} prev={cpl(data.previous.spend, data.previous.leads)} inverse />
            <Stat label="Calificados" value={fmt.pct(share(data.totals.qualified, data.totals.leads), 0)} hint={`${data.totals.qualified} de ${data.totals.leads}`} />
          </Grid>
          <Card title="Por tipo de marketing">
            <Table
              head={['Tipo', 'Invertido', 'Leads', 'Costo por lead', 'Calificados']}
              rows={data.by_type.map((t) => [<b key="t">{TYPE_LABEL[t.type]}</b>, fmt.money(t.spend), fmt.n(t.leads), fmt.money(cpl(t.spend, t.leads)), fmt.pct(share(t.qualified, t.leads), 0)])}
            />
          </Card>
          <Card title="Por ángulo">
            <Table
              head={['Ángulo', 'Leads', 'Calificados']}
              rows={data.by_angle.map((a) => [a.angle, fmt.n(a.leads), fmt.pct(share(a.qualified, a.leads), 0)])}
              empty="Aún no hay leads este mes. Para que aparezca el ángulo, el lead debe estar ligado a una pieza."
            />
          </Card>
        </>
      ) : null}
      <Card title="Gasto anotado a mano">
        <p style={{ margin: '0 0 10px', fontSize: 12, color: ds.textSecondary }}>
          Lo que inviertes fuera de Meta o en impulsar contenido. El gasto de Meta se suma solo, en «Pago».
        </p>
        {canEdit ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <select style={{ ...input, width: 'auto' }} value={form.mk_type} onChange={(e) => setForm({ ...form, mk_type: e.target.value as MkType })} aria-label="Tipo">
              {(Object.keys(TYPE_LABEL) as MkType[]).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <input style={{ ...input, width: 150 }} type="number" min={0} placeholder="Importe" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            <input style={{ ...input, width: 220 }} placeholder="Nota (opcional)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            <button type="button" style={buttonSt()} onClick={() => void addSpend()}>
              Agregar
            </button>
          </div>
        ) : null}
        {err ? <Notice tone="bad">{err}</Notice> : null}
        <Table
          head={['Tipo', 'Importe', 'Nota', '']}
          rows={monthSpend.map((s) => [
            TYPE_LABEL[s.mk_type],
            fmt.money(s.amount),
            s.note || '—',
            canEdit ? (
              <button key="x" type="button" style={buttonSt(false)} onClick={() => void spend.remove(s.id)}>
                Quitar
              </button>
            ) : (
              ''
            ),
          ])}
          empty="Sin gastos anotados este mes."
        />
      </Card>
    </Page>
  );
}

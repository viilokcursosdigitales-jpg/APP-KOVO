import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { loadManualEntries, parseAmount, sendJson, ymd, type ManualEntry } from '../../fisico/data';
import { buttonSt, card, inputSt, td, th, useFmt } from '../../fisico/format';
import { Grid, LinkButton, Notice, Stat } from '../../fisico/ui';

type Draft = {
  entry_date: string;
  carrier: string;
  despachados: string;
  entregados: string;
  devueltos: string;
  flete_total: string;
  recaudo_total: string;
  notes: string;
};

const emptyDraft = (): Draft => ({
  entry_date: ymd(new Date()),
  carrier: '',
  despachados: '',
  entregados: '',
  devueltos: '',
  flete_total: '',
  recaudo_total: '',
  notes: '',
});

/** Logística manual: para la transportadora o la mensajería que no está conectada. */
export default function LogisticaManualPage() {
  const { roleTier } = useAuth();
  const canDelete = roleTier === 'owner' || roleTier === 'admin';
  const fmt = useFmt();
  const [list, setList] = useState<ManualEntry[] | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);

  const reload = useCallback(() => {
    loadManualEntries()
      .then((l) => {
        setList(l);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const carriers = [...new Set((list || []).map((e) => e.carrier).filter(Boolean) as string[])];
  const tot = (list || []).reduce(
    (a, e) => ({
      despachados: a.despachados + e.despachados,
      entregados: a.entregados + e.entregados,
      devueltos: a.devueltos + e.devueltos,
      flete: a.flete + e.flete_total,
      recaudo: a.recaudo + e.recaudo_total,
    }),
    { despachados: 0, entregados: 0, devueltos: 0, flete: 0, recaudo: 0 },
  );
  const closed = tot.entregados + tot.devueltos;
  const rate = closed > 0 ? (tot.entregados / closed) * 100 : null;

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    setError('');
    try {
      const int = (v: string) => (v.trim() ? Math.round(parseAmount(v)) : 0);
      const money = (v: string) => (v.trim() ? parseAmount(v) : 0);
      await sendJson('/api/fisico/logistica/manual', 'POST', {
        entry_date: draft.entry_date,
        carrier: draft.carrier,
        despachados: int(draft.despachados),
        entregados: int(draft.entregados),
        devueltos: int(draft.devueltos),
        flete_total: money(draft.flete_total),
        recaudo_total: money(draft.recaudo_total),
        notes: draft.notes,
      });
      setDraft((d) => ({ ...emptyDraft(), entry_date: d.entry_date, carrier: d.carrier }));
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (e: ManualEntry) => {
    if (!window.confirm(`¿Borrar el registro del ${fmt.date(e.entry_date)}?`)) return;
    try {
      await sendJson(`/api/fisico/logistica/manual/${e.id}`, 'DELETE');
      reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const label = { fontSize: 12, color: ds.textSecondary, display: 'block', marginBottom: 4 } as const;
  const field = (k: keyof Draft, text: string, placeholder: string) => (
    <label>
      <span style={label}>{text}</span>
      <input style={inputSt} inputMode="decimal" value={draft[k]} onChange={(e) => set(k, e.target.value)} placeholder={placeholder} />
    </label>
  );

  return (
    <div>
      <PageHeader
        title="Logística manual"
        subtitle="Anota tus envíos cuando la transportadora no está conectada. Se suman al Tablero de logística y al Panel de resumen."
        right={<LinkButton to="/logistica/tablero">← Tablero de logística</LinkButton>}
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}

      <form onSubmit={submit} style={card}>
        <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: ds.textPrimary }}>Nuevo registro</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
          <label>
            <span style={label}>Fecha</span>
            <input style={inputSt} type="date" value={draft.entry_date} onChange={(e) => set('entry_date', e.target.value)} required />
          </label>
          <label>
            <span style={label}>Transportadora</span>
            <input style={inputSt} list="lm-carriers" value={draft.carrier} onChange={(e) => set('carrier', e.target.value)} placeholder="Servientrega" />
            <datalist id="lm-carriers">
              {carriers.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          {field('despachados', 'Despachados', '0')}
          {field('entregados', 'Entregados', '0')}
          {field('devueltos', 'Devueltos', '0')}
          {field('flete_total', `Flete total (${fmt.currency})`, '0')}
          {field('recaudo_total', `Recaudo (${fmt.currency})`, '0')}
          <label style={{ gridColumn: 'span 2' }}>
            <span style={label}>Notas</span>
            <input style={inputSt} value={draft.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Opcional" />
          </label>
        </div>
        <button type="submit" style={{ ...buttonSt(true), marginTop: 14 }} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar registro'}
        </button>
      </form>

      {list && list.length ? (
        <div style={{ marginTop: 16 }}>
          <Grid min={160}>
            <Stat label="Despachados" value={fmt.n(tot.despachados)} />
            <Stat label="Entregados" value={fmt.n(tot.entregados)} />
            <Stat label="Tasa de entrega" value={fmt.pct(rate, 0)} tone={rate == null ? null : rate >= 70 ? 'good' : 'bad'} hint="Entregados ÷ (entregados + devueltos)" />
            <Stat label="Flete" value={fmt.money(tot.flete)} />
            <Stat label="Recaudo" value={fmt.money(tot.recaudo)} />
          </Grid>
        </div>
      ) : null}

      <section style={{ ...card, padding: 0, marginTop: 16, overflowX: 'auto' }}>
        {!list ? (
          <p style={{ padding: 18, margin: 0, color: ds.textSecondary, fontSize: 14 }}>Cargando…</p>
        ) : list.length === 0 ? (
          <p style={{ padding: 18, margin: 0, color: ds.textSecondary, fontSize: 14 }}>Aún no hay registros. Anota tu primer día de envíos arriba.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
            <thead>
              <tr>
                <th style={th}>Fecha</th>
                <th style={th}>Transportadora</th>
                <th style={{ ...th, textAlign: 'right' }}>Despachados</th>
                <th style={{ ...th, textAlign: 'right' }}>Entregados</th>
                <th style={{ ...th, textAlign: 'right' }}>Devueltos</th>
                <th style={{ ...th, textAlign: 'right' }}>Flete</th>
                <th style={{ ...th, textAlign: 'right' }}>Recaudo</th>
                <th style={th}>Notas</th>
                {canDelete ? <th style={th} /> : null}
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id}>
                  <td style={td}>{fmt.date(e.entry_date)}</td>
                  <td style={td}>{e.carrier || '—'}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{fmt.n(e.despachados)}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{fmt.n(e.entregados)}</td>
                  <td style={{ ...td, textAlign: 'right', color: e.devueltos ? ds.dangerText : ds.textPrimary }}>{fmt.n(e.devueltos)}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{fmt.money(e.flete_total)}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{fmt.money(e.recaudo_total)}</td>
                  <td style={{ ...td, color: ds.textSecondary }}>{e.notes || ''}</td>
                  {canDelete ? (
                    <td style={{ ...td, textAlign: 'right' }}>
                      <button type="button" style={{ ...buttonSt(false), padding: '5px 10px', color: ds.dangerText }} onClick={() => void remove(e)}>
                        Borrar
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

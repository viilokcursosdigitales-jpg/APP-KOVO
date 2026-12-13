import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { loadSettings, saveSettings } from '../../control/api';
import { smallInput } from '../../control/styles';
import { Bar, Card, Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { loadFinanceConfig, parseAmount, sendJson, type FinanceSettings } from '../../fisico/data';
import { buttonSt } from '../../fisico/format';
import { Grid, Notice } from '../../fisico/ui';

type RuleKey = 'share_ant_pct' | 'reemb_ant_pct' | 'dev_cod_pct' | 'min_margin_pct' | 'min_orders';
type FeeKey = 'gateway_pct' | 'cod_collection_pct' | 'return_freight_pct';

const RULES: [RuleKey, string, string][] = [
  ['share_ant_pct', 'Pedidos con pago anticipado (%)', 'De cada 100 pedidos, cuántos pagan antes.'],
  ['reemb_ant_pct', 'Reembolsos y garantías en anticipado (%)', 'Para un producto sin historial.'],
  ['dev_cod_pct', 'Devolución en contra entrega (%)', 'Para un producto sin historial.'],
  ['min_margin_pct', 'Margen mínimo por producto (%)', 'Fija el tope de publicidad por pedido.'],
  ['min_orders', 'Pedidos mínimos para decidir', 'Con menos, todavía no se escala ni se apaga.'],
];
const FEES: [FeeKey, string, string][] = [
  ['gateway_pct', 'Comisión de la pasarela (%)', 'Sobre las ventas con pago anticipado.'],
  ['cod_collection_pct', 'Comisión de recaudo (%)', 'Lo que cobra la transportadora por recaudar.'],
  ['return_freight_pct', 'Flete de vuelta (% del flete de ida)', 'Normalmente 100 %.'],
];

export default function ReglasPage() {
  const { roleTier } = useAuth();
  const canEdit = roleTier === 'owner' || roleTier === 'admin';
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [finance, setFinance] = useState<FinanceSettings | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([loadSettings(), loadFinanceConfig()])
      .then(([s, f]) => {
        const next: Record<string, string> = {};
        for (const [k] of RULES) next[k] = String(s.rules[k]).replace('.', ',');
        for (const [k] of FEES) next[k] = String(f.settings[k] ?? 0).replace('.', ',');
        setForm(next);
        setFinance(f.settings);
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  const save = async () => {
    if (!form || !finance) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const num = (k: string, label: string) => {
        const v = parseAmount(form[k] || '0');
        if (!Number.isFinite(v)) throw new Error(`Revisa «${label}»`);
        return v;
      };
      const rules = Object.fromEntries(RULES.map(([k, label]) => [k, num(k, label)])) as Record<RuleKey, number>;
      const fees = Object.fromEntries(FEES.map(([k, label]) => [k, num(k, label)])) as Record<FeeKey, number>;
      await saveSettings({ rules });
      // Las comisiones son las mismas que usan las demás pantallas de finanzas; el resto se conserva.
      await sendJson('/api/fisico/finanzas/config', 'PUT', { ...finance, ...fees });
      setMsg('Reglas guardadas.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const block = (title: string, fields: [string, string, string][]) => (
    <Card title={title}>
      <Grid min={260}>
        {fields.map(([k, label, hint]) => (
          <label key={k} style={{ fontSize: 13 }}>
            <span style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>{label}</span>
            <input style={{ ...smallInput, width: '100%' }} inputMode="decimal" disabled={!canEdit} value={form?.[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
            <span style={{ display: 'block', marginTop: 4, fontSize: 12, color: ds.textMuted }}>{hint}</span>
          </label>
        ))}
      </Grid>
    </Card>
  );

  return (
    <Page>
      <Bar
        right={
          canEdit ? (
            <button type="button" style={buttonSt(true)} disabled={busy || !form} onClick={() => void save()}>
              {busy ? 'Guardando…' : 'Guardar cambios'}
            </button>
          ) : null
        }
      />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {msg ? <Notice tone="info">{msg}</Notice> : null}
      {!form ? (
        <p>Cargando…</p>
      ) : (
        <>
          {block('Porcentajes y mínimos', RULES)}
          {block('Comisiones y fletes', FEES)}
        </>
      )}
    </Page>
  );
}

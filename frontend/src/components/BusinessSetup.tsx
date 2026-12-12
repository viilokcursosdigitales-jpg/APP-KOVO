import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { isBusinessModelChoiceComplete, type BusinessModelChoice } from '../businessModels';
import { ds } from '../design-system/ds';
import { PageHeader } from '../design-system/PageHeader';
import { inputStyle, labelStyle, primaryButton } from '../pages/authStyles';
import { BusinessModelPicker } from './BusinessModelPicker';

/** Se muestra una sola vez, al entrar por primera vez: nombre de la empresa y qué vende. */
export function BusinessSetup() {
  const [name, setName] = useState('');
  const [choice, setChoice] = useState<BusinessModelChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { refreshUser } = useAuth();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Escribe el nombre de tu tienda.');
      return;
    }
    if (!isBusinessModelChoiceComplete(choice)) {
      setError(choice?.model === 'fisico' ? 'Elige si trabajas con dropshipping o con producto propio.' : 'Elige qué vende tu empresa.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/organization/setup', {
        method: 'PUT',
        body: JSON.stringify({ name: name.trim(), business_model: choice?.model, physical_variant: choice?.variant ?? null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar');
      clearApiGetCache();
      await refreshUser();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 640 }}>
      <PageHeader title="Configura tu tienda" subtitle="Solo dos datos y entras a Kovo." />
      <form onSubmit={submit} style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: '18px 20px' }}>
        <label style={labelStyle}>
          Nombre de tu tienda
          <input type="text" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} style={{ ...inputStyle, marginTop: 8 }} />
        </label>
        <div style={{ margin: '16px 0 8px', fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>¿Qué vende tu empresa?</div>
        <BusinessModelPicker
          value={choice}
          onChange={(c) => {
            setChoice(c);
            setError('');
          }}
          disabled={busy}
          minColumnWidth={180}
        />
        {error ? <p role="alert" style={{ margin: '12px 0 0', fontSize: 13, color: ds.dangerText }}>{error}</p> : null}
        <button type="submit" disabled={busy} style={{ ...primaryButton, marginTop: 20, cursor: busy ? 'wait' : 'pointer' }}>
          {busy ? 'Guardando…' : 'Entrar a Kovo'}
        </button>
      </form>
    </div>
  );
}

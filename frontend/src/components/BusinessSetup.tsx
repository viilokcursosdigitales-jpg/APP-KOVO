import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { isBusinessModelChoiceComplete, normalizeBusinessModel, normalizePhysicalVariant, type BusinessModelChoice } from '../businessModels';
import { ds } from '../design-system/ds';
import { inputStyle, labelStyle, primaryButton } from '../pages/authStyles';
import { BusinessModelPicker } from './BusinessModelPicker';

/** Id de la empresa que se está creando: al volver del pago se muestra la felicitación. */
export const NEW_COMPANY_KEY = 'kovo_empresa_nueva';

/**
 * Paso 2 del registro, una sola vez: qué vende la empresa y su nombre.
 * El pago es el paso siguiente (ActivateCompany).
 */
export function BusinessSetup() {
  const { organization, refreshUser } = useAuth();
  // Quien eligió el tipo de negocio al registrarse solo escribe el nombre.
  const chosen = Boolean(organization?.model_chosen);
  const [choice, setChoice] = useState<BusinessModelChoice | null>(() =>
    chosen
      ? {
          model: normalizeBusinessModel(organization?.business_model),
          variant: organization?.business_model === 'fisico' ? normalizePhysicalVariant(organization?.physical_variant) : null,
        }
      : null,
  );
  const [step, setStep] = useState<'model' | 'data'>(chosen ? 'data' : 'model');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Escribe el nombre de la empresa.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/organization/setup', {
        method: 'PUT',
        body: JSON.stringify({
          name: name.trim(),
          business_model: choice?.model,
          physical_variant: choice?.variant ?? null,
        }),
      });
      // 409: ya se guardó en un intento anterior; solo falta el pago.
      if (!res.ok && res.status !== 409) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'No se pudo guardar');
      }
      clearApiGetCache();
      if (organization) localStorage.setItem(NEW_COMPANY_KEY, String(organization.id));
      await refreshUser();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const card = { background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: '20px 22px' } as const;
  const title = { margin: '0 0 14px', fontSize: 20, color: ds.textPrimary } as const;
  const linkButton = { border: 'none', background: 'none', padding: 0, color: ds.brand, cursor: 'pointer', font: 'inherit', fontSize: 13 } as const;
  const alert = error ? (
    <p role="alert" style={{ margin: '12px 0 0', fontSize: 13, color: ds.dangerText }}>
      {error}
    </p>
  ) : null;

  if (step === 'model') {
    return (
      <div style={{ maxWidth: 640, width: '100%', margin: '0 auto' }}>
        <div style={card}>
          <h1 style={title}>¿Qué vende tu empresa?</h1>
          <BusinessModelPicker
            value={choice}
            onChange={(c) => {
              setChoice(c);
              setError('');
              if (isBusinessModelChoiceComplete(c)) setStep('data');
            }}
            minColumnWidth={180}
          />
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 440, width: '100%', margin: '0 auto' }}>
      <form onSubmit={submit} style={card}>
        {chosen ? null : (
          <button type="button" style={{ ...linkButton, marginBottom: 14 }} disabled={busy} onClick={() => setStep('model')}>
            ← Volver
          </button>
        )}
        <label style={labelStyle}>
          Nombre de la empresa
          <input type="text" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} style={{ ...inputStyle, marginTop: 8 }} />
        </label>

        {alert}
        <button type="submit" disabled={busy} style={{ ...primaryButton, marginTop: 14, cursor: busy ? 'wait' : 'pointer' }}>
          {busy ? 'Guardando…' : 'Continuar'}
        </button>
      </form>
    </div>
  );
}

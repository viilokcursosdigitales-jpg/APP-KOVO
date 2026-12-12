import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { isBusinessModelChoiceComplete, normalizeBusinessModel, normalizePhysicalVariant, type BusinessModelChoice } from '../businessModels';
import { ds } from '../design-system/ds';
import { inputStyle, labelStyle, primaryButton } from '../pages/authStyles';
import { resizeLogoFile } from '../utils/orgBranding';
import { BusinessModelPicker } from './BusinessModelPicker';
import { CountryCurrencyFields } from './OrgCountryFields';
import { FullScreen, fullCard } from './FullScreen';

/** Id de la empresa que se está creando: al volver del pago se muestra la felicitación. */
export const NEW_COMPANY_KEY = 'kovo_empresa_nueva';

/**
 * Paso 3 del registro, después de pagar: logo (opcional), nombre, país, moneda y modelo de negocio.
 */
export function BusinessSetup({ paid }: { paid: boolean }) {
  const { organization, refreshUser } = useAuth();
  // Lo elegido en el registro sale marcado y se puede cambiar.
  const [choice, setChoice] = useState<BusinessModelChoice | null>(() =>
    organization?.model_chosen
      ? {
          model: normalizeBusinessModel(organization.business_model),
          variant: organization.business_model === 'fisico' ? normalizePhysicalVariant(organization.physical_variant) : null,
        }
      : null,
  );
  const [name, setName] = useState('');
  const [place, setPlace] = useState({ country: '', currency: '' });
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function pickLogo(file: File | undefined) {
    if (!file) return;
    try {
      setLogo(await resizeLogoFile(file));
      setError('');
    } catch {
      setError('No se pudo leer la imagen. Prueba con un PNG o JPG.');
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Escribe el nombre de la empresa.');
      return;
    }
    if (!place.country) {
      setError('Elige el país de la empresa.');
      return;
    }
    if (!isBusinessModelChoiceComplete(choice)) {
      setError(choice?.model === 'fisico' ? 'Elige dropshipping o producto propio.' : 'Elige el modelo de negocio.');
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
          logo_data_url: logo,
          country_code: place.country,
          currency_code: place.currency,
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

  return (
    <FullScreen title={paid ? 'Pago confirmado' : 'Crea tu empresa'} subtitle={paid ? 'Ahora crea tu empresa' : undefined}>
      <form onSubmit={submit} style={fullCard}>
        <label
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 56, marginBottom: 14, border: `1px dashed ${ds.borderCard}`, borderRadius: 12, fontSize: 14, color: ds.textMuted, cursor: 'pointer' }}
        >
          {logo ? <img src={logo} alt="" style={{ width: 40, height: 40, objectFit: 'contain' }} /> : null}
          {logo ? 'Cambiar logo' : '+ Subir logo (opcional)'}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pickLogo(e.target.files?.[0])} />
        </label>
        <label style={labelStyle}>
          Nombre de la empresa
          <input type="text" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} style={{ ...inputStyle, marginTop: 8 }} />
        </label>
        <div style={{ margin: '14px 0 8px', fontSize: 13, fontWeight: 600 }}>País y moneda</div>
        <CountryCurrencyFields
          country={place.country}
          currency={place.currency}
          onChange={(country, currency) => {
            setPlace({ country, currency });
            setError('');
          }}
          disabled={busy}
        />
        <div style={{ margin: '14px 0 8px', fontSize: 13, fontWeight: 600 }}>Modelo de negocio</div>
        <BusinessModelPicker
          value={choice}
          onChange={(c) => {
            setChoice(c);
            setError('');
          }}
          disabled={busy}
          minColumnWidth={180}
          compact
        />
        {error ? (
          <p role="alert" style={{ margin: '12px 0 0', fontSize: 13, color: ds.dangerText }}>
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy} style={{ ...primaryButton, width: '100%', marginTop: 16, borderRadius: 999, cursor: busy ? 'wait' : 'pointer' }}>
          {busy ? 'Guardando…' : 'Crear empresa'}
        </button>
      </form>
    </FullScreen>
  );
}

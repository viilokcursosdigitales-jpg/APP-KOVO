import { useRef, useState, type FormEvent } from 'react';
import { IconCreditCard, IconPhoto } from '@tabler/icons-react';
import { useAuth } from '../auth/AuthContext';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { isBusinessModelChoiceComplete, type BusinessModelChoice } from '../businessModels';
import { ds } from '../design-system/ds';
import { inputStyle, labelStyle, primaryButton } from '../pages/authStyles';
import { startCheckout } from '../utils/billing';
import { resizeLogoFile } from '../utils/orgBranding';
import { BusinessModelPicker } from './BusinessModelPicker';

/** Id de la empresa que se está creando: al volver del pago se muestra la felicitación. */
export const NEW_COMPANY_KEY = 'kovo_empresa_nueva';

/**
 * Se muestra una sola vez, al entrar por primera vez:
 * 1) qué vende la empresa; 2) nombre, logo y pago (3 días gratis).
 */
export function BusinessSetup() {
  const [choice, setChoice] = useState<BusinessModelChoice | null>(null);
  const [step, setStep] = useState<'model' | 'data'>('model');
  const [name, setName] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const { organization } = useAuth();

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) {
      setError('Usa una imagen PNG, JPG, WebP o SVG.');
      return;
    }
    try {
      setLogo(await resizeLogoFile(file));
      setError('');
    } catch {
      setError('No se pudo leer la imagen.');
    }
  }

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
          logo_data_url: logo,
        }),
      });
      // 409: ya se guardó en un intento anterior; solo falta el pago.
      if (!res.ok && res.status !== 409) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'No se pudo guardar');
      }
      clearApiGetCache();
      if (organization) localStorage.setItem(NEW_COMPANY_KEY, String(organization.id));
      const payError = await startCheckout('monthly');
      if (payError) throw new Error(payError);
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
        <button type="button" style={{ ...linkButton, marginBottom: 14 }} disabled={busy} onClick={() => setStep('model')}>
          ← Volver
        </button>
        <label style={labelStyle}>
          Nombre de la empresa
          <input type="text" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} style={{ ...inputStyle, marginTop: 8 }} />
        </label>

        <div style={{ margin: '16px 0 8px', fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>Logo (opcional)</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 12,
              border: `1px dashed ${ds.borderCard}`,
              display: 'grid',
              placeItems: 'center',
              overflow: 'hidden',
              color: ds.textMuted,
            }}
          >
            {logo ? <img src={logo} alt="Logo de la empresa" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <IconPhoto size={22} />}
          </div>
          <button type="button" style={linkButton} disabled={busy} onClick={() => fileRef.current?.click()}>
            {logo ? 'Cambiar logo' : 'Subir logo'}
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
        </div>

        <div style={{ margin: '16px 0 8px', fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>Método de pago</div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: '10px 12px' }}>
          <IconCreditCard size={22} />
          <div style={{ fontSize: 13, lineHeight: 1.4, color: ds.textPrimary }}>
            Tarjeta
            <div style={{ color: ds.textSecondary }}>La escribes en el pago seguro de Whop</div>
          </div>
        </div>

        <p style={{ margin: '14px 0 0', fontSize: 13, color: ds.textSecondary }}>
          3 días gratis. Después se cobran 20 USD al mes. Cancelas cuando quieras.
        </p>
        {alert}
        <button type="submit" disabled={busy} style={{ ...primaryButton, marginTop: 14, cursor: busy ? 'wait' : 'pointer' }}>
          {busy ? 'Abriendo el pago…' : 'Crear empresa'}
        </button>
      </form>
    </div>
  );
}

import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { IconCopy, IconDownload, IconShieldCheck, IconShieldLock } from '@tabler/icons-react';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';
import { inputStyle, labelStyle, primaryButton } from '../pages/authStyles';

type Status = { enabled: boolean; enabled_at: string | null; recovery_codes_left: number };
type Setup = { secret: string; otpauth_url: string; qr_data_url: string };
type Mode = 'idle' | 'setup' | 'codes' | 'disable' | 'regenerate';

const card: CSSProperties = {
  background: ds.bgCard,
  borderRadius: 14,
  padding: '18px 20px',
  border: `1px solid ${ds.borderCard}`,
  marginTop: 20,
};

const secondaryButton: CSSProperties = {
  padding: '8px 16px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontWeight: 600,
  cursor: 'pointer',
  fontSize: 13,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

const codeInput: CSSProperties = {
  ...inputStyle,
  marginTop: 8,
  maxWidth: 220,
  textAlign: 'center',
  fontSize: 20,
  fontWeight: 700,
  letterSpacing: '0.35em',
};

function formatDate(iso: string | null) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('es-ES', { dateStyle: 'long' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** Verificación en dos pasos: vincular Google Authenticator, Microsoft Authenticator, Authy… */
export function TwoFactorSection({ email }: { email: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [mode, setMode] = useState<Mode>('idle');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    let alive = true;
    clearApiGetCache('/api/auth/2fa');
    apiFetch('/api/auth/2fa')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Status | null) => {
        if (alive && d) setStatus(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  const reset = (next: Mode = 'idle') => {
    setMode(next);
    setCode('');
    setPassword('');
    setErr('');
  };

  const post = async (path: string, body?: unknown) => {
    const r = await apiFetch(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof d.error === 'string' ? d.error : 'No se pudo completar');
    return d;
  };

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

  const startSetup = () =>
    run(async () => {
      const d = (await post('/api/auth/2fa/setup')) as Setup;
      setSetup(d);
      reset('setup');
    });

  const confirmSetup = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setErr('Escribe los 6 dígitos que muestra la app.');
      return;
    }
    void run(async () => {
      const d = (await post('/api/auth/2fa/enable', { code })) as { recovery_codes: string[] };
      setRecoveryCodes(d.recovery_codes || []);
      setSetup(null);
      reset('codes');
      setReloadKey((k) => k + 1);
    });
  };

  const confirmDisable = (e: FormEvent) => {
    e.preventDefault();
    if (!password) {
      setErr('Escribe tu contraseña.');
      return;
    }
    if (!code.trim()) {
      setErr('Escribe el código de la app o un código de respaldo.');
      return;
    }
    void run(async () => {
      await post('/api/auth/2fa/disable', { password, code: code.trim() });
      reset();
      setReloadKey((k) => k + 1);
    });
  };

  const confirmRegenerate = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setErr('Escribe los 6 dígitos que muestra la app.');
      return;
    }
    void run(async () => {
      const d = (await post('/api/auth/2fa/recovery-codes', { code })) as { recovery_codes: string[] };
      setRecoveryCodes(d.recovery_codes || []);
      reset('codes');
      setReloadKey((k) => k + 1);
    });
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(''), 1800);
    } catch {
      /* el navegador no deja copiar: el texto sigue visible */
    }
  };

  const downloadCodes = () => {
    const text = [
      'Kovo — códigos de respaldo de verificación en dos pasos',
      `Cuenta: ${email}`,
      `Generados: ${new Date().toLocaleString('es-ES')}`,
      '',
      'Cada código sirve una sola vez. Guárdalos en un lugar seguro.',
      '',
      ...recoveryCodes,
      '',
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kovo-codigos-respaldo.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const errorLine = err ? <p style={{ margin: '12px 0 0', color: ds.dangerText, fontSize: 13 }}>{err}</p> : null;

  return (
    <section style={card} aria-labelledby="kovo-2fa-title">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: status?.enabled ? ds.successBg : ds.brandBg,
            color: status?.enabled ? ds.successText : ds.brand,
          }}
        >
          {status?.enabled ? <IconShieldCheck size={20} /> : <IconShieldLock size={20} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div id="kovo-2fa-title" style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>
            Verificación en dos pasos
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: ds.textSecondary, lineHeight: 1.5 }}>
            {status?.enabled
              ? `Activa desde el ${formatDate(status.enabled_at)}. Al iniciar sesión te pediremos el código de tu app de autenticación.`
              : 'Protege tu cuenta: además de la contraseña, al iniciar sesión se pide un código de 6 dígitos de una app como Google Authenticator, Microsoft Authenticator o Authy.'}
          </p>
        </div>
      </div>

      {status === null ? null : mode === 'codes' ? (
        <div style={{ marginTop: 18 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>Guarda tus códigos de respaldo</div>
          <p style={{ margin: '6px 0 12px', fontSize: 12, color: ds.textSecondary, lineHeight: 1.5 }}>
            Si pierdes el móvil, podrás entrar con uno de estos códigos. Cada uno sirve una sola vez y no los volveremos a
            mostrar.
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 8,
              maxWidth: 340,
              padding: 14,
              borderRadius: 10,
              background: ds.bgSubtle,
              border: `1px solid ${ds.borderCard}`,
              fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
              fontSize: 15,
              fontWeight: 600,
              color: ds.textPrimary,
              textAlign: 'center',
            }}
          >
            {recoveryCodes.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button type="button" style={secondaryButton} onClick={() => void copy(recoveryCodes.join('\n'), 'codes')}>
              <IconCopy size={15} /> {copied === 'codes' ? 'Copiados' : 'Copiar'}
            </button>
            <button type="button" style={secondaryButton} onClick={downloadCodes}>
              <IconDownload size={15} /> Descargar .txt
            </button>
            <button
              type="button"
              style={{ ...primaryButton, width: 'auto', minWidth: 140 }}
              onClick={() => {
                setRecoveryCodes([]);
                reset();
              }}
            >
              Ya los guardé
            </button>
          </div>
        </div>
      ) : mode === 'setup' && setup ? (
        <form onSubmit={confirmSetup} style={{ marginTop: 18 }}>
          <ol style={{ margin: '0 0 14px', paddingLeft: 18, fontSize: 13, color: ds.textSecondary, lineHeight: 1.7 }}>
            <li>Abre tu app de autenticación y pulsa «+» o «Añadir cuenta».</li>
            <li>Escanea este código QR.</li>
            <li>Escribe el código de 6 dígitos que aparece para Kovo.</li>
          </ol>
          <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <img
              src={setup.qr_data_url}
              alt="Código QR para vincular Kovo con tu app de autenticación"
              width={180}
              height={180}
              style={{ borderRadius: 12, background: '#fff', padding: 8, border: `1px solid ${ds.borderCard}` }}
            />
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: 12, color: ds.textSecondary }}>¿No puedes escanear? Escribe esta clave en la app:</div>
              <div
                style={{
                  marginTop: 6,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: ds.bgSubtle,
                  border: `1px solid ${ds.borderCard}`,
                  fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
                  fontSize: 13,
                  color: ds.textPrimary,
                  wordBreak: 'break-all',
                }}
              >
                {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <button type="button" style={secondaryButton} onClick={() => void copy(setup.secret, 'secret')}>
                  <IconCopy size={15} /> {copied === 'secret' ? 'Copiada' : 'Copiar clave'}
                </button>
                <a href={setup.otpauth_url} style={{ ...secondaryButton, textDecoration: 'none' }}>
                  Abrir en la app (móvil)
                </a>
              </div>
              <label style={{ ...labelStyle, marginTop: 16 }}>
                Código de 6 dígitos
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={6}
                  placeholder="123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  style={codeInput}
                />
              </label>
            </div>
          </div>
          {errorLine}
          <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
            <button
              type="submit"
              disabled={busy}
              style={{ ...primaryButton, width: 'auto', minWidth: 180, cursor: busy ? 'wait' : 'pointer' }}
            >
              {busy ? 'Verificando…' : 'Activar verificación'}
            </button>
            <button
              type="button"
              style={secondaryButton}
              onClick={() => {
                setSetup(null);
                reset();
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : mode === 'disable' ? (
        <form onSubmit={confirmDisable} style={{ marginTop: 18, maxWidth: 360 }}>
          <p style={{ margin: '0 0 12px', fontSize: 12, color: ds.textSecondary, lineHeight: 1.5 }}>
            Para desvincular el autenticador confirma tu contraseña y un código de la app (o uno de respaldo).
          </p>
          <label style={labelStyle}>
            Contraseña
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ ...inputStyle, marginTop: 8 }}
            />
          </label>
          <label style={{ ...labelStyle, marginTop: 12 }}>
            Código de la app o de respaldo
            <input
              type="text"
              autoComplete="one-time-code"
              maxLength={12}
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              style={{ ...inputStyle, marginTop: 8 }}
            />
          </label>
          {errorLine}
          <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
            <button
              type="submit"
              disabled={busy}
              style={{ ...primaryButton, width: 'auto', minWidth: 160, background: ds.dangerText, cursor: busy ? 'wait' : 'pointer' }}
            >
              {busy ? 'Desvinculando…' : 'Desvincular'}
            </button>
            <button type="button" style={secondaryButton} onClick={() => reset()}>
              Cancelar
            </button>
          </div>
        </form>
      ) : mode === 'regenerate' ? (
        <form onSubmit={confirmRegenerate} style={{ marginTop: 18 }}>
          <p style={{ margin: '0 0 12px', fontSize: 12, color: ds.textSecondary, lineHeight: 1.5 }}>
            Los códigos de respaldo anteriores dejarán de servir. Escribe el código de la app para continuar.
          </p>
          <label style={labelStyle}>
            Código de 6 dígitos
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              style={codeInput}
            />
          </label>
          {errorLine}
          <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
            <button
              type="submit"
              disabled={busy}
              style={{ ...primaryButton, width: 'auto', minWidth: 180, cursor: busy ? 'wait' : 'pointer' }}
            >
              {busy ? 'Generando…' : 'Generar códigos nuevos'}
            </button>
            <button type="button" style={secondaryButton} onClick={() => reset()}>
              Cancelar
            </button>
          </div>
        </form>
      ) : status.enabled ? (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 12, color: status.recovery_codes_left <= 2 ? ds.warningText : ds.textMuted }}>
            Te quedan {status.recovery_codes_left} códigos de respaldo.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button type="button" style={secondaryButton} onClick={() => reset('regenerate')}>
              Generar códigos de respaldo nuevos
            </button>
            <button type="button" style={{ ...secondaryButton, color: ds.dangerText }} onClick={() => reset('disable')}>
              Desvincular autenticador
            </button>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 16 }}>
          {errorLine}
          <button
            type="button"
            onClick={() => void startSetup()}
            disabled={busy}
            style={{ ...primaryButton, width: 'auto', minWidth: 200, marginTop: err ? 12 : 0, cursor: busy ? 'wait' : 'pointer' }}
          >
            {busy ? 'Preparando…' : 'Vincular autenticador'}
          </button>
        </div>
      )}
    </section>
  );
}

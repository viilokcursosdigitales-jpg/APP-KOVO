import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { apiFetch } from '../auth/api';
import { ds } from '../design-system/ds';
import { inputStyle, labelStyle, primaryButton } from '../pages/authStyles';

const card = { background: ds.bgCard, borderRadius: 14, padding: '18px 20px', border: `1px solid ${ds.borderCard}`, marginTop: 20 } as const;
const title = { fontSize: 13, fontWeight: 600, color: ds.textPrimary, marginBottom: 16 } as const;
const button = { ...primaryButton, width: 'auto', minWidth: 160, marginTop: 16 } as const;
const field = { ...inputStyle, marginTop: 8, marginBottom: 12 } as const;

/** Envía el cambio y devuelve el mensaje de error, o null si salió bien. */
async function put(path: string, body: object): Promise<string | null> {
  try {
    const res = await apiFetch(path, { method: 'PUT', body: JSON.stringify(body) });
    if (res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return data.error || 'No se pudo guardar';
  } catch {
    return 'Error de red. Inténtalo de nuevo.';
  }
}

function Result({ ok, error }: { ok: string; error: string }) {
  if (error) return <p role="alert" style={{ margin: '12px 0 0', color: ds.dangerText, fontSize: 13 }}>{error}</p>;
  if (ok) return <p role="status" style={{ margin: '12px 0 0', color: ds.successText, fontSize: 13, fontWeight: 600 }}>{ok}</p>;
  return null;
}

/** Cambio de correo y de contraseña. Los dos piden la contraseña actual. */
export function AccountAccess() {
  const { user, refreshUser } = useAuth();
  const [email, setEmail] = useState('');
  const [emailPass, setEmailPass] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState<'email' | 'password' | null>(null);
  const [emailState, setEmailState] = useState({ ok: '', error: '' });
  const [passState, setPassState] = useState({ ok: '', error: '' });
  // El correo del dueño de Kovo da los permisos de la plataforma: no se cambia.
  const locked = String(user?.email || '').trim().toLowerCase() === 'cavimo25@gmail.com';

  async function saveEmail(e: FormEvent) {
    e.preventDefault();
    setBusy('email');
    setEmailState({ ok: '', error: '' });
    const error = await put('/api/auth/email', { email: email.trim(), current_password: emailPass });
    if (!error) {
      setEmail('');
      setEmailPass('');
      await refreshUser();
    }
    setEmailState({ ok: error ? '' : 'Correo actualizado. Úsalo la próxima vez que inicies sesión.', error: error || '' });
    setBusy(null);
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    if (next !== repeat) {
      setPassState({ ok: '', error: 'Las dos contraseñas nuevas no coinciden.' });
      return;
    }
    setBusy('password');
    setPassState({ ok: '', error: '' });
    const error = await put('/api/auth/password', { current_password: current, new_password: next });
    if (!error) {
      setCurrent('');
      setNext('');
      setRepeat('');
    }
    setPassState({ ok: error ? '' : 'Contraseña actualizada.', error: error || '' });
    setBusy(null);
  }

  return (
    <>
      <div style={card}>
        <div style={title}>Cambiar correo</div>
        {locked ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>
            Este correo es el del dueño de Kovo y da los permisos de la plataforma, por eso no se puede cambiar.
          </p>
        ) : (
          <form onSubmit={saveEmail}>
            <label style={labelStyle}>
              Correo nuevo
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={field} />
            </label>
            <label style={labelStyle}>
              Contraseña actual
              <input type="password" required autoComplete="current-password" value={emailPass} onChange={(e) => setEmailPass(e.target.value)} style={field} />
            </label>
            <Result {...emailState} />
            <button type="submit" disabled={busy !== null} style={button}>
              {busy === 'email' ? 'Guardando…' : 'Cambiar correo'}
            </button>
          </form>
        )}
      </div>

      <div style={{ ...card, marginBottom: 20 }}>
        <div style={title}>Cambiar contraseña</div>
        <form onSubmit={savePassword}>
          <label style={labelStyle}>
            Contraseña actual
            <input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} style={field} />
          </label>
          <label style={labelStyle}>
            Contraseña nueva (mínimo 8 caracteres)
            <input type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} style={field} />
          </label>
          <label style={labelStyle}>
            Repite la contraseña nueva
            <input type="password" required minLength={8} autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} style={field} />
          </label>
          <Result {...passState} />
          <button type="submit" disabled={busy !== null} style={button}>
            {busy === 'password' ? 'Guardando…' : 'Cambiar contraseña'}
          </button>
        </form>
      </div>
    </>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { apiFetch } from '../auth/api';
import { ds } from '../design-system/ds';
import { PageHeader } from '../design-system/PageHeader';
import { TwoFactorSection } from '../components/TwoFactorSection';
import { TimezoneSection } from '../components/TimezoneSection';
import { AccountAccess } from '../components/AccountAccess';
import { UserPhoto, UserPhotoPicker } from '../components/UserPhotoPicker';
import { inputStyle, labelStyle, primaryButton } from './authStyles';
import { getStoredTheme, setTheme, type ThemeMode } from '../theme/themeMode';

function formatDate(iso: string) {
  try {
    return new Intl.DateTimeFormat('es-ES', { dateStyle: 'long' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function Profile() {
  const { user, organization, logout, refreshUser } = useAuth();
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const selectTheme = (mode: ThemeMode) => {
    setTheme(mode);
    setThemeMode(mode);
  };
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name ?? '');
  const [photo, setPhoto] = useState<string | null>(user?.photo_data_url ?? null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setPhoto(user.photo_data_url ?? null);
    }
  }, [user]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setErr('El nombre debe tener al menos 2 caracteres');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ name: trimmed, photo_data_url: photo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(typeof data.error === 'string' ? data.error : 'No se pudo guardar');
        return;
      }
      await refreshUser();
      setMsg('Cambios guardados');
    } catch {
      setErr('Error de red');
    } finally {
      setSaving(false);
    }
  }

  function handleLogout() {
    if (!window.confirm('¿Cerrar sesión en este dispositivo?')) return;
    logout();
    navigate('/login', { replace: true });
  }

  if (!user) {
    return null;
  }

  return (
    <div style={{ maxWidth: 560 }}>
      <PageHeader title="Cuenta" subtitle="Tus datos, tu sesión, la apariencia y la seguridad de tu acceso." />

      <div
        style={{
          background: ds.bgCard,
          borderRadius: 14,
          padding: '18px 20px',
          border: `1px solid ${ds.borderCard}`,
          marginBottom: 20,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
        }}
      >
        <UserPhoto photo={user.photo_data_url} name={user.name} size={56} />
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>{user.name}</div>
          <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 4 }}>{user.email}</div>
          {organization ? (
            <div style={{ fontSize: 12, color: ds.brand, fontWeight: 600, marginTop: 6 }}>
              {organization.name} · {organization.plan}
            </div>
          ) : null}
          <div style={{ fontSize: 11, color: ds.textHint, marginTop: 8 }}>Miembro desde {formatDate(user.created_at)}</div>
        </div>
      </div>

      <div
        style={{
          background: ds.bgCard,
          borderRadius: 14,
          padding: '18px 20px',
          border: `1px solid ${ds.borderCard}`,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary, marginBottom: 16 }}>Datos personales</div>
        <form onSubmit={handleSave}>
          <div style={{ marginBottom: 16 }}>
            <UserPhotoPicker photo={photo} name={name} disabled={saving} onChange={setPhoto} />
          </div>
          <label style={labelStyle}>
            Nombre
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ ...inputStyle, marginTop: 8 }}
              minLength={2}
              required
            />
          </label>

          {msg ? (
            <p style={{ margin: '12px 0 0', color: ds.successText, fontWeight: 600, fontSize: 13 }}>{msg}</p>
          ) : null}
          {err ? <p style={{ margin: '12px 0 0', color: ds.dangerText, fontSize: 13 }}>{err}</p> : null}

          <button
            type="submit"
            disabled={saving}
            style={{
              ...primaryButton,
              marginTop: 20,
              width: 'auto',
              minWidth: 160,
              cursor: saving ? 'wait' : 'pointer',
              opacity: saving ? 0.85 : 1,
            }}
          >
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </form>

        <div style={{ borderTop: `1px solid ${ds.borderSide}`, marginTop: 24, paddingTop: 20 }}>
          <button
            type="button"
            onClick={handleLogout}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              border: `1px solid ${ds.borderCard}`,
              background: ds.bgCard,
              color: ds.dangerText,
              fontWeight: 600,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            Cerrar sesión
          </button>
        </div>
      </div>

      <AccountAccess />

      {/* Apariencia */}
      <section
        style={{
          background: ds.bgCard,
          borderRadius: 14,
          padding: '18px 20px',
          marginTop: 20,
          border: `1px solid ${ds.borderCard}`,
        }}
      >
        <h2 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>Apariencia</h2>
        <p style={{ margin: '0 0 16px', fontSize: 12, color: ds.textSecondary, lineHeight: 1.45 }}>
          Elige modo claro u oscuro. La preferencia se guarda en este navegador.
        </p>
        <div
          style={{
            display: 'inline-flex',
            flexWrap: 'wrap',
            gap: 0,
            borderRadius: 10,
            border: `1px solid ${ds.borderCard}`,
            overflow: 'hidden',
            background: ds.bgSubtle,
          }}
        >
          <button
            type="button"
            onClick={() => selectTheme('light')}
            style={{
              padding: '10px 20px',
              border: 'none',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              background: themeMode === 'light' ? ds.bgCard : 'transparent',
              color: themeMode === 'light' ? ds.brand : ds.textMuted,
              boxShadow: themeMode === 'light' ? `inset 0 0 0 1px ${ds.borderCard}` : 'none',
            }}
          >
            Modo claro
          </button>
          <button
            type="button"
            onClick={() => selectTheme('dark')}
            style={{
              padding: '10px 20px',
              border: 'none',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              borderLeft: `1px solid ${ds.borderCard}`,
              background: themeMode === 'dark' ? ds.bgCard : 'transparent',
              color: themeMode === 'dark' ? ds.brand : ds.textMuted,
              boxShadow: themeMode === 'dark' ? `inset 0 0 0 1px ${ds.borderCard}` : 'none',
            }}
          >
            Modo oscuro
          </button>
        </div>
      </section>

      <TimezoneSection />

      <TwoFactorSection email={user.email} />
    </div>
  );
}

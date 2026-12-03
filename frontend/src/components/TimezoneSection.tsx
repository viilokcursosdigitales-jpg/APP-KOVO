import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { IconClock } from '@tabler/icons-react';
import { useAuth } from '../auth/AuthContext';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';
import { inputStyle, labelStyle, primaryButton } from '../pages/authStyles';
import { COMMON_TIMEZONES, deviceTimezone, timezoneLabel } from '../utils/userTimezone';

const card: CSSProperties = {
  background: ds.bgCard,
  borderRadius: 14,
  padding: '18px 20px',
  border: `1px solid ${ds.borderCard}`,
  marginTop: 20,
};

function nowInZone(tz: string): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      timeZone: tz,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());
  } catch {
    return '';
  }
}

/** Zona horaria de la cuenta: automática (la del dispositivo) o fija a mano. */
export function TimezoneSection() {
  const { user, refreshUser } = useAuth();
  const device = deviceTimezone();
  const [auto, setAuto] = useState(user?.timezone_auto !== false);
  const [manualTz, setManualTz] = useState(user?.timezone || device || 'America/Bogota');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setAuto(user?.timezone_auto !== false);
    if (user?.timezone) setManualTz(user.timezone);
  }, [user?.timezone, user?.timezone_auto]);

  const options = useMemo(() => {
    const list = [...COMMON_TIMEZONES];
    for (const extra of [device, user?.timezone]) {
      if (extra && !list.some((z) => z.id === extra)) list.unshift({ id: extra, label: extra });
    }
    return list;
  }, [device, user?.timezone]);

  const savedAuto = user?.timezone_auto !== false;
  const effective = user?.timezone_effective || user?.timezone || device || '';
  const chosen = auto ? device || effective : manualTz;
  const dirty = auto !== savedAuto || (!auto && manualTz !== user?.timezone);

  async function save() {
    setMsg('');
    setErr('');
    if (!chosen) {
      setErr('Tu navegador no indica su zona horaria: elige una a mano.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/auth/timezone', {
        method: 'PUT',
        body: JSON.stringify({ timezone: chosen, auto }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(typeof data.error === 'string' ? data.error : 'No se pudo guardar');
        return;
      }
      clearApiGetCache('/api/comision-ventas');
      clearApiGetCache('/api/auth/me');
      await refreshUser();
      setMsg('Zona horaria guardada');
    } catch {
      setErr('Error de red');
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;

  return (
    <div style={card}>
      <h2
        style={{
          margin: '0 0 4px',
          fontSize: 16,
          fontWeight: 700,
          color: ds.textPrimary,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <IconClock size={18} stroke={1.8} /> Zona horaria
      </h2>
      <p style={{ margin: '0 0 14px', fontSize: 13, color: ds.textSecondary, maxWidth: 620 }}>
        Marca dónde empieza y termina cada día en Comisión por venta. Por defecto se toma la de tu dispositivo cada vez
        que entras.
      </p>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: ds.textPrimary, cursor: 'pointer' }}>
        <input type="radio" name="tz-mode" checked={auto} onChange={() => setAuto(true)} />
        Automática (la de este dispositivo{device ? `: ${timezoneLabel(device)}` : ''})
      </label>
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 14,
          color: ds.textPrimary,
          cursor: 'pointer',
          marginTop: 8,
        }}
      >
        <input type="radio" name="tz-mode" checked={!auto} onChange={() => setAuto(false)} />
        Elegir a mano
      </label>

      {!auto ? (
        <div style={{ marginTop: 12, maxWidth: 420 }}>
          <label style={labelStyle} htmlFor="tz-select">
            Zona horaria
          </label>
          <select
            id="tz-select"
            value={manualTz}
            onChange={(e) => setManualTz(e.target.value)}
            style={{ ...inputStyle, marginTop: 6 }}
          >
            {options.map((z) => (
              <option key={z.id} value={z.id}>
                {z.label === z.id ? z.id : `${z.label} · ${z.id}`}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {chosen ? (
        <p style={{ margin: '12px 0 0', fontSize: 13, color: ds.textSecondary }}>
          Ahora en esa zona: <strong style={{ color: ds.textPrimary }}>{nowInZone(chosen)}</strong>
        </p>
      ) : null}

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 14 }}>
        <button
          type="button"
          onClick={save}
          disabled={busy || !dirty}
          style={{ ...primaryButton, opacity: busy || !dirty ? 0.5 : 1, cursor: busy || !dirty ? 'default' : 'pointer' }}
        >
          {busy ? 'Guardando…' : 'Guardar zona horaria'}
        </button>
        {msg ? <span style={{ fontSize: 13, color: ds.successText }}>{msg}</span> : null}
        {err ? <span style={{ fontSize: 13, color: ds.dangerText }}>{err}</span> : null}
      </div>
    </div>
  );
}

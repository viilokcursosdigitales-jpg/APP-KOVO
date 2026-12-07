import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../auth/api';
import { ds } from '../../design-system/ds';
import { inputSt, td, th } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { getOrgLocale } from '../../utils/orgCurrency';

type RegisteredUser = {
  id: number;
  name: string | null;
  email: string;
  organization_name: string | null;
  created_at: string | null;
  subscription_status: 'active' | 'trial' | 'expired';
  plan: 'pro' | 'free';
};

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleDateString(getOrgLocale(), { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** Usuarios registrados en KOVO con suscripción activa (solo empresa Kovo, fundador). */
export function UsuariosActivosPanel({ panel }: { panel: React.CSSProperties }) {
  const [users, setUsers] = useState<RegisteredUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let alive = true;
    apiFetch('/api/admin/users')
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || 'No se pudieron leer los usuarios.');
        if (alive) setUsers(Array.isArray(j?.users) ? j.users : []);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'No se pudieron leer los usuarios.'));
    return () => {
      alive = false;
    };
  }, []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (users || [])
      .filter((u) => u.subscription_status === 'active')
      .filter((u) => !q || [u.name, u.email, u.organization_name].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }, [users, query]);

  return (
    <div style={panel}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Usuarios registrados activos</span>
        <span style={{ fontSize: 13, color: ds.textMuted }}>{rows.length}</span>
        <input
          style={{ ...inputSt, width: 260, marginLeft: 'auto' }}
          placeholder="Buscar nombre, correo o empresa"
          aria-label="Buscar usuario"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={th}>Nombre</th>
              <th style={th}>Email</th>
              <th style={th}>Empresa</th>
              <th style={th}>Fecha de registro</th>
              <th style={th}>Tipo de plan</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td style={{ ...td, fontWeight: 600, color: ds.textPrimary }}>{u.name || '—'}</td>
                <td style={td}>{u.email}</td>
                <td style={td}>{u.organization_name || '—'}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(u.created_at)}</td>
                <td style={td}>
                  <Pill tone={u.plan === 'pro' ? 'good' : 'neutral'}>{u.plan === 'pro' ? 'Pro' : 'Gratis'}</Pill>
                </td>
              </tr>
            ))}
            {!rows.length ? (
              <tr>
                <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={5}>
                  {users == null && !error ? 'Cargando…' : 'No hay usuarios activos.'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

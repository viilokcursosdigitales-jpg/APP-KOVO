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
  business_model?: string | null;
  physical_variant?: string | null;
  marketing_consent_at?: string | null;
  never_paid?: boolean;
};

const businessLabel = (u: RegisteredUser) => {
  if (!u.business_model) return '—';
  if (u.business_model === 'fisico') return u.physical_variant === 'dropshipping' ? 'Dropshipping' : 'Producto propio';
  return ({ servicio: 'Servicios', plataforma: 'Plataformas', coaching: 'Coaching y cursos' } as Record<string, string>)[u.business_model] || '—';
};

/** Lista para la herramienta de email marketing: solo quienes dieron permiso. */
function downloadConsented(list: RegisteredUser[]) {
  const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const lines = [['Nombre', 'Correo', 'Negocio', 'Registro', 'Aceptó correos'].join(',')];
  for (const u of list) {
    lines.push(
      [u.name || '', u.email, businessLabel(u), (u.created_at || '').slice(0, 10), (u.marketing_consent_at || '').slice(0, 10)]
        .map(cell)
        .join(','),
    );
  }
  const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'kovo-registrados-sin-pagar.csv';
  a.click();
  URL.revokeObjectURL(url);
}

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleDateString(getOrgLocale(), { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** Usuarios registrados en KOVO: los que pagan y los que no (solo empresa Kovo, fundador). */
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
      .filter((u) => u.subscription_status === 'active' && u.plan === 'pro')
      .filter((u) => !q || [u.name, u.email, u.organization_name].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }, [users, query]);

  // Sin pagar: quien nunca ha activado una empresa y quien tiene acceso con plan Gratis.
  const unpaid = (users || []).filter(
    (u) => u.never_paid || (u.subscription_status === 'active' && u.plan === 'free'),
  );
  const consented = unpaid.filter((u) => u.marketing_consent_at);

  return (
    <>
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
    <div style={panel}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Registrados sin pagar</span>
        <span style={{ fontSize: 13, color: ds.textMuted }}>{unpaid.length}</span>
        <button
          type="button"
          style={{ ...inputSt, width: 'auto', marginLeft: 'auto', cursor: consented.length ? 'pointer' : 'default', opacity: consented.length ? 1 : 0.5 }}
          disabled={!consented.length}
          onClick={() => downloadConsented(consented)}
        >
          Descargar los que aceptan correos ({consented.length})
        </button>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={th}>Nombre</th>
              <th style={th}>Email</th>
              <th style={th}>Negocio</th>
              <th style={th}>Fecha de registro</th>
              <th style={th}>Acepta correos</th>
            </tr>
          </thead>
          <tbody>
            {unpaid.map((u) => (
              <tr key={u.id}>
                <td style={{ ...td, fontWeight: 600, color: ds.textPrimary }}>{u.name || '—'}</td>
                <td style={td}>{u.email}</td>
                <td style={td}>{businessLabel(u)}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(u.created_at)}</td>
                <td style={td}>
                  <Pill tone={u.marketing_consent_at ? 'good' : 'neutral'}>{u.marketing_consent_at ? 'Sí' : 'No'}</Pill>
                </td>
              </tr>
            ))}
            {!unpaid.length ? (
              <tr>
                <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={5}>
                  {users == null && !error ? 'Cargando…' : 'No hay registros sin pagar.'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
    </>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../auth/api';
import { ds } from '../../design-system/ds';
import { inputSt, td, th } from '../../fisico/format';
import { Notice, Pill } from '../../fisico/ui';
import { getOrgLocale } from '../../utils/orgCurrency';
import { DiscountPill, discountEnds, type Discount } from './discount';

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
  /** Motivo por el que no se puede borrar; vacío si se puede. */
  delete_block?: string | null;
  /** Se puede borrar, pero conviene saber algo antes. */
  delete_warning?: string | null;
  offer?: string;
  discount?: Discount;
  subscription_expires_at?: string | null;
  /** Invitado a la empresa de otra persona (no paga una propia). */
  team?: { organization: string; role: string; owners: string | null }[] | null;
};

const ROLE_LABELS: Record<string, string> = { admin: 'Administrador', member: 'Miembro', viewer: 'Solo lectura' };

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

  const [selected, setSelected] = useState<number[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [result, setResult] = useState<{ tone: 'info' | 'bad'; text: string } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    apiFetch(`/api/admin/users?_=${Date.now()}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || 'No se pudieron leer los usuarios.');
        if (alive) setUsers(Array.isArray(j?.users) ? j.users : []);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'No se pudieron leer los usuarios.'));
    return () => {
      alive = false;
    };
  }, [reload]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (users || [])
      .filter((u) => !u.team && u.subscription_status === 'active' && u.plan === 'pro')
      .filter((u) => !q || [u.name, u.email, u.organization_name].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }, [users, query]);

  // Sin pagar: quien nunca ha activado una empresa y quien tiene acceso con plan Gratis.
  const unpaid = (users || []).filter(
    (u) => !u.team && (u.never_paid || (u.subscription_status === 'active' && u.plan === 'free')),
  );
  const team = (users || []).filter((u) => u.team);
  const consented = unpaid.filter((u) => u.marketing_consent_at);
  const deletable = [...team, ...unpaid].filter((u) => u.delete_block === null);
  const chosen = deletable.filter((u) => selected.includes(u.id));
  // «Marcar todas» deja fuera las que tienen aviso: esas se marcan una a una.
  const bulk = unpaid.filter((u) => u.delete_block === null && !u.delete_warning);
  const allChosen = bulk.length > 0 && bulk.every((u) => selected.includes(u.id));

  async function deleteChosen() {
    setDeleting(true);
    setResult(null);
    try {
      const r = await apiFetch('/api/admin/users/delete', { method: 'POST', body: JSON.stringify({ ids: chosen.map((u) => u.id) }) });
      const j = (await r.json().catch(() => ({}))) as { deleted?: number; skipped?: { email: string | null; reason: string }[]; error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudieron borrar las cuentas.');
      const skipped = (j.skipped || []).map((x) => `${x.email || 'Una cuenta'}: ${x.reason}`);
      setResult({
        tone: skipped.length ? 'bad' : 'info',
        text: [`Cuentas eliminadas: ${j.deleted || 0}.`, ...skipped].join(' '),
      });
      setSelected([]);
    } catch (e) {
      setResult({ tone: 'bad', text: e instanceof Error ? e.message : 'No se pudieron borrar las cuentas.' });
    } finally {
      setDeleting(false);
      setConfirming(false);
      setReload((n) => n + 1);
    }
  }

  const toggle = (id: number) => setSelected((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const checkbox = (u: RegisteredUser) => (
    <input
      type="checkbox"
      aria-label={`Seleccionar ${u.email}`}
      title={u.delete_block || undefined}
      checked={u.delete_block === null && selected.includes(u.id)}
      disabled={u.delete_block !== null}
      onChange={() => toggle(u.id)}
    />
  );
  const nameCell = (u: RegisteredUser) => (
    <td style={{ ...td, fontWeight: 600, color: ds.textPrimary }}>
      {u.name || '—'}
      {u.delete_block ? (
        <div style={{ fontSize: 11, fontWeight: 400, color: ds.textMuted }}>No se puede eliminar: {u.delete_block}</div>
      ) : null}
      {u.delete_warning ? (
        <div style={{ fontSize: 11, fontWeight: 400, color: ds.dangerText }}>{u.delete_warning}</div>
      ) : null}
    </td>
  );
  const deleteButton = (list: RegisteredUser[], style: React.CSSProperties) => {
    const n = list.filter((u) => chosen.includes(u)).length;
    return n ? (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        style={{ ...inputSt, width: 'auto', cursor: 'pointer', background: '#b91c1c', borderColor: '#b91c1c', color: '#fff', fontWeight: 600, ...style }}
      >
        Eliminar seleccionadas ({chosen.length})
      </button>
    ) : null;
  };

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
              <th style={th}>Oferta vigente</th>
              <th style={th}>Descuento</th>
              <th style={th}>Descuento vence</th>
              <th style={th}>Acceso hasta</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td style={{ ...td, fontWeight: 600, color: ds.textPrimary }}>{u.name || '—'}</td>
                <td style={td}>{u.email}</td>
                <td style={td}>{u.organization_name || '—'}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{u.offer || '—'}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  <DiscountPill discount={u.discount} />
                </td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{discountEnds(u.discount)}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(u.subscription_expires_at || null)}</td>
              </tr>
            ))}
            {!rows.length ? (
              <tr>
                <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={7}>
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
        <span style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Equipo</span>
        <span style={{ fontSize: 13, color: ds.textMuted }}>{team.length}</span>
        {deleteButton(team, { marginLeft: 'auto' })}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={{ ...th, width: 34 }} />
              <th style={th}>Nombre</th>
              <th style={th}>Email</th>
              <th style={th}>Empresa</th>
              <th style={th}>Rol</th>
              <th style={th}>Usuario dueño</th>
              <th style={th}>Fecha de registro</th>
            </tr>
          </thead>
          <tbody>
            {team.map((u) => (
              <tr key={u.id}>
                <td style={td}>{checkbox(u)}</td>
                {nameCell(u)}
                <td style={td}>{u.email}</td>
                <td style={td}>{(u.team || []).map((t) => <div key={t.organization}>{t.organization}</div>)}</td>
                <td style={td}>{(u.team || []).map((t) => <div key={t.organization}>{ROLE_LABELS[t.role] || t.role}</div>)}</td>
                <td style={td}>{(u.team || []).map((t) => <div key={t.organization}>{t.owners || '—'}</div>)}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(u.created_at)}</td>
              </tr>
            ))}
            {!team.length ? (
              <tr>
                <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={7}>
                  {users == null && !error ? 'Cargando…' : 'No hay usuarios de equipo.'}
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
        {deleteButton(unpaid, { marginLeft: 'auto' })}
        <button
          type="button"
          style={{ ...inputSt, width: 'auto', marginLeft: unpaid.some((u) => chosen.includes(u)) ? 0 : 'auto', cursor: consented.length ? 'pointer' : 'default', opacity: consented.length ? 1 : 0.5 }}
          disabled={!consented.length}
          onClick={() => downloadConsented(consented)}
        >
          Descargar los que aceptan correos ({consented.length})
        </button>
      </div>
      {result ? <Notice tone={result.tone}>{result.text}</Notice> : null}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={{ ...th, width: 34 }}>
                <input
                  type="checkbox"
                  aria-label="Seleccionar todas las que se pueden eliminar"
                  checked={allChosen}
                  disabled={!bulk.length}
                  onChange={() => setSelected(allChosen ? [] : bulk.map((u) => u.id))}
                />
              </th>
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
                <td style={td}>{checkbox(u)}</td>
                {nameCell(u)}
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
                <td style={{ ...td, color: ds.textMuted, textAlign: 'center', padding: '28px 10px' }} colSpan={6}>
                  {users == null && !error ? 'Cargando…' : 'No hay registros sin pagar.'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
    {confirming ? (
      <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
        <div role="dialog" aria-modal="true" aria-label="Confirmar eliminación" style={{ background: ds.bgCard, borderRadius: 16, padding: 24, width: 440, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary }}>
            {chosen.length === 1 ? '¿Eliminar esta cuenta?' : `¿Eliminar ${chosen.length} cuentas?`}
          </div>
          <ul style={{ margin: '12px 0', paddingLeft: 18, fontSize: 14, fontWeight: 600, color: ds.textPrimary }}>
            {chosen.map((u) => (
              <li key={u.id}>
                {u.email}
                {u.delete_warning ? (
                  <div style={{ fontSize: 12, fontWeight: 400, color: ds.dangerText }}>{u.delete_warning}</div>
                ) : null}
              </li>
            ))}
          </ul>
          <p style={{ fontSize: 13, color: ds.textSecondary, margin: '0 0 18px' }}>
            Se borran con las empresas que sean solo suyas y todos sus datos. No se puede deshacer. Los correos quedan libres para registrarse otra vez.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" disabled={deleting} onClick={() => setConfirming(false)} style={{ ...inputSt, width: 'auto', cursor: 'pointer' }}>
              Cancelar
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void deleteChosen()}
              style={{ ...inputSt, width: 'auto', cursor: 'pointer', background: '#b91c1c', borderColor: '#b91c1c', color: '#fff', fontWeight: 600 }}
            >
              {deleting ? 'Eliminando…' : 'Eliminar'}
            </button>
          </div>
        </div>
      </div>
    ) : null}
    </>
  );
}

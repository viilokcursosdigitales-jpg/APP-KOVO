import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconLink,
  IconLock,
  IconQrcode,
  IconSearch,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { APP_MODULE_CATALOG } from '../appModules';
import { ds } from '../design-system/ds';
import { PageHeader } from '../design-system/PageHeader';

/**
 * Permisos (estilo Pancake): tabla de roles × módulos con los usuarios de cada rol debajo.
 * - Clic en el círculo de un rol: da o quita ese módulo al rol (se guarda al momento).
 * - «Seleccionar derechos personales»: deja cambiar los módulos de una persona concreta.
 * - «Agregar nuevo»: por correo (si ya tiene cuenta entra al momento) o con código de conexión.
 */

type CatalogEntry = { id: string; label: string; group: string };
type RoleRow = { slug: string; label: string; full_access: boolean; modules: string[]; locked?: boolean };
type Member = { id: number; name: string; email: string; role: string; is_active: boolean | number };
type Invite = { id: number; email: string; role: string; expires_at: string };
type Personal = { user_id: number; full_access: boolean; modules: string[] };
type CustomRole = { id: number; slug: string; label: string; base_role: 'admin' | 'member' };
type Limits = { users: { used: number; max: number | null } };
type JoinCode = {
  id: number;
  code: string;
  role: string;
  expires_at: string;
  uses: number;
  link: string;
  qr: string | null;
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

function hasModule(r: { full_access: boolean; modules: string[] }, id: string) {
  return r.full_access || r.modules.includes(id);
}

/** Lista nueva de módulos al activar o quitar uno (si tenía acceso total, se parte de todos). */
function toggledModules(r: { full_access: boolean; modules: string[] }, id: string, all: string[]) {
  const current = r.full_access ? all : r.modules;
  const next = current.includes(id) ? current.filter((m) => m !== id) : [...current, id];
  const full = all.every((m) => next.includes(m));
  return { full_access: full, modules: full ? [] : next };
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function PermisosPage() {
  const { user, refreshUser } = useAuth();
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [personal, setPersonal] = useState<Personal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [personalMode, setPersonalMode] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [resendingId, setResendingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError('');
    clearApiGetCache();
    try {
      const [rm, mb, pm] = await Promise.all([
        apiFetch('/api/organization/role-modules'),
        apiFetch('/api/organization/members'),
        apiFetch('/api/organization/member-modules'),
      ]);
      const rmj = (await rm.json().catch(() => ({}))) as { module_catalog?: CatalogEntry[]; roles?: RoleRow[]; error?: string };
      const mbj = (await mb.json().catch(() => ({}))) as {
        members?: Member[];
        invitations?: Invite[];
        custom_roles?: CustomRole[];
        limits?: Limits;
        error?: string;
      };
      const pmj = (await pm.json().catch(() => ({}))) as { members?: Personal[] };
      if (!rm.ok || !mb.ok) {
        setError(rmj.error || mbj.error || 'No se pudieron cargar los permisos');
        return;
      }
      // Nombres y grupos del menú de la app (más claros que los del servidor); el orden lo pone el servidor.
      const nice = new Map(APP_MODULE_CATALOG.map((m) => [m.id as string, m]));
      setCatalog(
        (rmj.module_catalog || []).map((m) => ({
          id: m.id,
          label: nice.get(m.id)?.label || m.label,
          group: nice.get(m.id)?.group || m.group || 'Otros',
        })),
      );
      setRoles(rmj.roles || []);
      setMembers((mbj.members || []).filter((m) => Boolean(m.is_active)));
      setInvites(mbj.invitations || []);
      setCustomRoles(mbj.custom_roles || []);
      setLimits(mbj.limits || null);
      setPersonal(pmj.members || []);
    } catch {
      setError('Error de red al cargar los permisos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const allIds = useMemo(() => catalog.map((c) => c.id), [catalog]);
  const groups = useMemo(() => {
    const out: { name: string; items: CatalogEntry[] }[] = [];
    for (const c of catalog) {
      const g = out.find((x) => x.name === c.group);
      if (g) g.items.push(c);
      else out.push({ name: c.group, items: [c] });
    }
    return out;
  }, [catalog]);
  const ordered = groups.flatMap((g) => g.items);

  const q = search.trim().toLowerCase();
  const matches = (m: { name?: string; email: string }) =>
    !q || (m.name || '').toLowerCase().includes(q) || m.email.toLowerCase().includes(q);

  async function toggleRole(role: RoleRow, moduleId: string) {
    if (role.locked) return;
    const next = toggledModules(role, moduleId, allIds);
    setRoles((rs) => rs.map((r) => (r.slug === role.slug ? { ...r, ...next } : r)));
    const res = await apiFetch('/api/organization/role-modules', {
      method: 'PUT',
      body: JSON.stringify({ entries: [{ role_slug: role.slug, ...next }] }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'No se pudo guardar el permiso');
      void load();
      return;
    }
    void refreshUser();
  }

  async function togglePersonal(member: Member, role: RoleRow | undefined, moduleId: string) {
    const own = personal.find((p) => p.user_id === member.id);
    const base = own || (role ? { full_access: role.full_access, modules: role.modules } : { full_access: true, modules: [] });
    const next = toggledModules(base, moduleId, allIds);
    setPersonal((ps) => [...ps.filter((p) => p.user_id !== member.id), { user_id: member.id, ...next }]);
    const res = await apiFetch(`/api/organization/member-modules/${member.id}`, {
      method: 'PUT',
      body: JSON.stringify(next),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'No se pudo guardar el permiso personal');
      void load();
      return;
    }
    if (member.id === user?.id) void refreshUser();
  }

  async function resetPersonal(member: Member) {
    setPersonal((ps) => ps.filter((p) => p.user_id !== member.id));
    await apiFetch(`/api/organization/member-modules/${member.id}`, { method: 'DELETE' });
    if (member.id === user?.id) void refreshUser();
  }

  async function changeRole(member: Member, role: string) {
    const res = await apiFetch(`/api/organization/members/${member.id}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'No se pudo cambiar el rol');
    }
    await load();
  }

  async function removeMember(member: Member) {
    if (!window.confirm(`¿Quitar a ${member.name} de la empresa? Dejará de ver sus datos.`)) return;
    const res = await apiFetch(`/api/organization/members/${member.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'No se pudo quitar a esta persona');
    }
    await load();
  }

  async function cancelInvite(inv: Invite) {
    if (!window.confirm(`¿Cancelar la invitación a ${inv.email}?`)) return;
    await apiFetch(`/api/organization/invitations/${inv.id}`, { method: 'DELETE' });
    await load();
  }

  async function resendInvite(inv: Invite) {
    setError('');
    setNotice('');
    setResendingId(inv.id);
    try {
      const res = await apiFetch(`/api/organization/invitations/${inv.id}/resend`, { method: 'POST' });
      const d = (await res.json().catch(() => ({}))) as { error?: string; message?: string; email_sent?: boolean; invite_link?: string };
      if (!res.ok) {
        setError(d.error || 'No se pudo reenviar la invitación');
        return;
      }
      setNotice(
        d.email_sent === false && d.invite_link
          ? `El correo no salió. Envíale tú este enlace a ${inv.email}: ${d.invite_link}`
          : d.message || `Invitación reenviada a ${inv.email}.`,
      );
    } finally {
      setResendingId(null);
    }
  }

  async function deleteCustomRole(cr: CustomRole) {
    if (!window.confirm(`¿Borrar el rol «${cr.label}»?`)) return;
    setError('');
    const res = await apiFetch(`/api/organization/custom-roles/${cr.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'No se pudo borrar el rol');
      return;
    }
    setNotice(`Rol «${cr.label}» borrado.`);
    await load();
  }

  const assignable = roles.filter((r) => r.slug !== 'owner');

  const th: CSSProperties = {
    padding: '6px 4px',
    fontSize: 11,
    fontWeight: 600,
    color: ds.textSecondary,
    borderLeft: `1px solid ${ds.borderCard}`,
    borderBottom: `1px solid ${ds.borderCard}`,
    textAlign: 'center',
    lineHeight: 1.25,
    minWidth: 76,
    maxWidth: 92,
    verticalAlign: 'middle',
  };
  const td: CSSProperties = {
    borderLeft: `1px solid ${ds.borderCard}`,
    textAlign: 'center',
    padding: '10px 4px',
    verticalAlign: 'middle',
  };
  const stickyName: CSSProperties = {
    position: 'sticky',
    left: 0,
    zIndex: 1,
    background: ds.bgCard,
    minWidth: 250,
    maxWidth: 250,
    padding: '10px 14px',
    textAlign: 'left',
  };

  return (
    <div style={{ maxWidth: 1400 }}>
      <PageHeader title="Permisos" subtitle="Quién entra a tu empresa en KOVO y qué módulos ve cada rol o cada persona." />

      <div
        style={{
          background: ds.bgCard,
          border: `1px solid ${ds.borderCard}`,
          borderRadius: 14,
          padding: 20,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '0 12px',
              height: 38,
              borderRadius: 8,
              background: ds.bgSubtle,
              border: `1px solid ${ds.borderCard}`,
              width: 'min(340px, 100%)',
            }}
          >
            <IconSearch size={16} color="currentColor" style={{ color: ds.textMuted, flexShrink: 0 }} />
            <input
              id="permisos-buscar"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cuenta"
              style={{ border: 'none', outline: 'none', background: 'transparent', flex: 1, fontSize: 14, color: ds.textPrimary }}
            />
          </label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            {limits ? (
              <span style={{ fontSize: 13, color: ds.textSecondary }} title="Personas activas más invitaciones pendientes">
                Usuarios del plan: <b style={{ color: ds.textPrimary }}>{limits.users.used}</b>
                {limits.users.max != null ? ` de ${limits.users.max}` : ' (ilimitados)'}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => setRoleModalOpen(true)}
              style={{
                height: 38,
                padding: '0 16px',
                borderRadius: 8,
                border: `1px solid ${ds.borderCard}`,
                background: ds.bgCard,
                color: ds.textPrimary,
                fontWeight: 600,
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              Crear rol
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              style={{
                height: 38,
                padding: '0 18px',
                borderRadius: 8,
                border: 'none',
                background: ds.brand,
                color: '#fff',
                fontWeight: 700,
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              Agregar nuevo
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'center', margin: '16px 0 14px', fontSize: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: ds.textPrimary }}>
            <input
              id="permisos-personales"
              type="checkbox"
              checked={personalMode}
              onChange={(e) => setPersonalMode(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: 'var(--color-brand)' }}
            />
            Seleccionar derechos personales
          </label>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: ds.textSecondary }}>
            <span
              style={{
                width: 16,
                height: 16,
                borderRadius: '50%',
                background: ds.successText,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <IconCheck size={11} color="#fff" stroke={3} />
            </span>
            Permisos por rol en la empresa
          </span>
        </div>

        {personalMode ? (
          <p style={{ margin: '0 0 12px', padding: '10px 12px', borderRadius: 8, background: ds.infoBg, color: ds.infoText, fontSize: 13 }}>
            Ahora puedes cambiar los módulos de una persona concreta. Sus permisos personales mandan sobre los de su rol hasta
            que pulses «Volver a su rol».
          </p>
        ) : null}
        {error ? (
          <p style={{ margin: '0 0 12px', padding: '10px 12px', borderRadius: 8, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>
            {error}
          </p>
        ) : null}
        {notice ? (
          <p style={{ margin: '0 0 12px', padding: '10px 12px', borderRadius: 8, background: ds.successBg, color: ds.successText, fontSize: 13 }}>
            {notice}
          </p>
        ) : null}

        {loading ? (
          <p style={{ color: ds.textMuted, fontSize: 14 }}>Cargando permisos…</p>
        ) : (
          <div style={{ overflowX: 'auto', border: `1px solid ${ds.borderCard}`, borderRadius: 10, scrollPaddingLeft: 250 }}>
            <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontSize: 14 }}>
              <thead>
                <tr>
                  <th
                    rowSpan={2}
                    style={{ ...stickyName, zIndex: 2, fontWeight: 700, fontSize: 14, borderBottom: `1px solid ${ds.borderCard}`, textAlign: 'center' }}
                  >
                    Roles y usuarios
                  </th>
                  {groups.map((g) => (
                    <th
                      key={g.name}
                      colSpan={g.items.length}
                      style={{ ...th, fontSize: 14, fontWeight: 700, color: ds.textPrimary, padding: '10px 4px' }}
                    >
                      {g.name}
                    </th>
                  ))}
                  <th rowSpan={2} style={{ ...th, minWidth: 190, fontSize: 13, fontWeight: 700, color: ds.textPrimary }}>
                    Rol y acciones
                  </th>
                </tr>
                <tr>
                  {ordered.map((c) => (
                    <th key={c.id} style={th}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {roles.map((role) => {
                  const roleMembers = members.filter((m) => m.role === role.slug && matches(m));
                  const roleInvites = invites.filter((i) => i.role === role.slug && matches(i));
                  if (q && roleMembers.length === 0 && roleInvites.length === 0) return null;
                  const open = !collapsed[role.slug];
                  return (
                    <Fragment key={role.slug}>
                      <tr>
                        <td style={{ ...stickyName, borderTop: `1px solid ${ds.borderCard}` }}>
                          <button
                            type="button"
                            onClick={() => setCollapsed((c) => ({ ...c, [role.slug]: open }))}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              border: 'none',
                              background: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              color: ds.textPrimary,
                              fontWeight: 600,
                              fontSize: 14,
                              width: '100%',
                              textAlign: 'left',
                            }}
                          >
                            {open ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                            <span style={{ flex: 1 }}>{role.label}</span>
                            <span style={{ fontSize: 12, color: ds.textMuted, fontWeight: 500 }}>{roleMembers.length}</span>
                            {role.locked ? <IconLock size={15} style={{ color: ds.brand }} /> : null}
                          </button>
                        </td>
                        {ordered.map((c) => {
                          const on = hasModule(role, c.id);
                          return (
                            <td key={c.id} style={{ ...td, borderTop: `1px solid ${ds.borderCard}` }}>
                              <button
                                type="button"
                                disabled={role.locked}
                                onClick={() => void toggleRole(role, c.id)}
                                title={role.locked ? 'El propietario siempre tiene acceso a todo' : `${on ? 'Quitar' : 'Dar'} «${c.label}» a ${role.label}`}
                                aria-label={`${c.label} · ${role.label}`}
                                aria-pressed={on}
                                style={{
                                  width: 22,
                                  height: 22,
                                  borderRadius: '50%',
                                  border: on ? 'none' : `1.5px solid ${ds.borderCard}`,
                                  background: on ? (role.locked ? ds.textMuted : ds.brand) : 'transparent',
                                  display: 'inline-grid',
                                  placeItems: 'center',
                                  cursor: role.locked ? 'not-allowed' : 'pointer',
                                  padding: 0,
                                }}
                              >
                                {on ? <IconCheck size={13} color="#fff" stroke={3} /> : null}
                              </button>
                            </td>
                          );
                        })}
                        <td style={{ ...td, borderTop: `1px solid ${ds.borderCard}`, fontSize: 12, color: ds.textMuted }}>
                          {role.locked ? 'Acceso total' : null}
                          {(() => {
                            const cr = customRoles.find((c) => c.slug === role.slug);
                            return cr ? (
                              <button
                                type="button"
                                onClick={() => void deleteCustomRole(cr)}
                                style={{ border: 'none', background: 'none', color: ds.dangerText, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                              >
                                Borrar rol
                              </button>
                            ) : null;
                          })()}
                        </td>
                      </tr>

                      {open
                        ? roleMembers.map((m) => {
                            const own = personal.find((p) => p.user_id === m.id);
                            const eff = own || role;
                            const isOwner = m.role === 'owner';
                            const editable = personalMode && !isOwner;
                            const isMe = m.id === user?.id;
                            return (
                              <tr key={`m-${m.id}`} style={{ background: ds.bgSubtle }}>
                                <td style={{ ...stickyName, background: ds.bgSubtle, paddingLeft: 38 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <span
                                      style={{
                                        width: 30,
                                        height: 30,
                                        borderRadius: '50%',
                                        background: ds.brandBg,
                                        color: ds.brand,
                                        display: 'grid',
                                        placeItems: 'center',
                                        fontWeight: 700,
                                        fontSize: 12,
                                        flexShrink: 0,
                                      }}
                                    >
                                      {(m.name || m.email).trim().slice(0, 1).toUpperCase()}
                                    </span>
                                    <span style={{ minWidth: 0 }}>
                                      <span
                                        title={m.name}
                                        style={{ display: 'block', fontWeight: 500, color: ds.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                      >
                                        {m.name}
                                        {isMe ? <span style={{ color: ds.textMuted, fontWeight: 400 }}> (tú)</span> : null}
                                      </span>
                                      <span
                                        title={m.email}
                                        style={{ display: 'block', fontSize: 12, color: ds.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                      >
                                        {m.email}
                                      </span>
                                    </span>
                                  </div>
                                </td>
                                {ordered.map((c) => {
                                  const on = isOwner || hasModule(eff, c.id);
                                  return (
                                    <td key={c.id} style={td}>
                                      <button
                                        type="button"
                                        disabled={!editable}
                                        onClick={() => void togglePersonal(m, role, c.id)}
                                        aria-label={`${c.label} · ${m.name}`}
                                        aria-pressed={on}
                                        title={editable ? `${on ? 'Quitar' : 'Dar'} «${c.label}» a ${m.name}` : 'Activa «Seleccionar derechos personales» para cambiarlo'}
                                        style={{
                                          width: 16,
                                          height: 16,
                                          borderRadius: 4,
                                          padding: 0,
                                          display: 'inline-grid',
                                          placeItems: 'center',
                                          border: on ? 'none' : `1.5px solid ${ds.borderCard}`,
                                          background: on ? (own && editable ? ds.brand : own ? ds.brandSoft : ds.textHint) : ds.bgCard,
                                          opacity: editable || own ? 1 : 0.7,
                                          cursor: editable ? 'pointer' : 'default',
                                        }}
                                      >
                                        {on ? <IconCheck size={11} color="#fff" stroke={3} /> : null}
                                      </button>
                                    </td>
                                  );
                                })}
                                <td style={{ ...td, padding: '8px 10px' }}>
                                  {isOwner ? (
                                    <span style={{ fontSize: 12, color: ds.textMuted }}>Propietario</span>
                                  ) : (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                                      <select
                                        id={`rol-${m.id}`}
                                        value={m.role}
                                        onChange={(e) => void changeRole(m, e.target.value)}
                                        aria-label={`Rol de ${m.name}`}
                                        style={{
                                          height: 30,
                                          borderRadius: 6,
                                          border: `1px solid ${ds.borderCard}`,
                                          background: ds.bgCard,
                                          color: ds.textPrimary,
                                          fontSize: 12,
                                          maxWidth: 130,
                                        }}
                                      >
                                        {assignable.map((r) => (
                                          <option key={r.slug} value={r.slug}>
                                            {r.label}
                                          </option>
                                        ))}
                                      </select>
                                      {!isMe ? (
                                        <button
                                          type="button"
                                          onClick={() => void removeMember(m)}
                                          title={`Quitar a ${m.name} de la empresa`}
                                          aria-label={`Quitar a ${m.name}`}
                                          style={{ border: 'none', background: 'none', color: ds.dangerText, cursor: 'pointer', padding: 4 }}
                                        >
                                          <IconTrash size={16} />
                                        </button>
                                      ) : null}
                                      {own ? (
                                        <button
                                          type="button"
                                          onClick={() => void resetPersonal(m)}
                                          style={{ border: 'none', background: 'none', color: ds.brand, fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0 }}
                                        >
                                          Volver a su rol
                                        </button>
                                      ) : null}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        : null}

                      {open
                        ? roleInvites.map((inv) => (
                            <tr key={`i-${inv.id}`} style={{ background: ds.bgSubtle }}>
                              <td style={{ ...stickyName, background: ds.bgSubtle, paddingLeft: 38 }}>
                                <span style={{ display: 'block', color: ds.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {inv.email}
                                </span>
                                <span style={{ fontSize: 12, color: ds.warningText }}>Invitación pendiente · caduca {fmtDate(inv.expires_at)}</span>
                              </td>
                              <td colSpan={ordered.length} style={{ ...td, fontSize: 12, color: ds.textMuted }}>
                                Tendrá los permisos de {role.label} cuando acepte.
                              </td>
                              <td style={td}>
                                <button
                                  type="button"
                                  disabled={resendingId === inv.id}
                                  onClick={() => void resendInvite(inv)}
                                  style={{ border: 'none', background: 'none', color: ds.brand, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                                >
                                  {resendingId === inv.id ? 'Reenviando…' : 'Reenviar'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void cancelInvite(inv)}
                                  style={{ border: 'none', background: 'none', color: ds.dangerText, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                                >
                                  Cancelar
                                </button>
                              </td>
                            </tr>
                          ))
                        : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {roleModalOpen ? (
        <CrearRolModal
          onClose={() => setRoleModalOpen(false)}
          onDone={(msg) => {
            setRoleModalOpen(false);
            setNotice(msg);
            void load();
          }}
        />
      ) : null}

      {modalOpen ? (
        <AgregarNuevoModal
          roles={assignable}
          onClose={() => setModalOpen(false)}
          onDone={(msg) => {
            setNotice(msg);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

/* ---------- Ventana «Agregar nuevo» ---------- */

function AgregarNuevoModal({
  roles,
  onClose,
  onDone,
}: {
  roles: RoleRow[];
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'usuario' | 'codigo'>('usuario');
  const [role, setRole] = useState(roles.find((r) => r.slug === 'member')?.slug || roles[0]?.slug || 'member');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [manualLink, setManualLink] = useState('');
  const [codes, setCodes] = useState<JoinCode[]>([]);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState('');

  const loadCodes = useCallback(async () => {
    clearApiGetCache();
    const r = await apiFetch(`/api/organization/join-codes?_=${Date.now()}`);
    const j = (await r.json().catch(() => ({}))) as { codes?: JoinCode[] };
    if (r.ok) setCodes(j.codes || []);
  }, []);

  useEffect(() => {
    void loadCodes();
  }, [loadCodes]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const current = codes.find((c) => c.role === role) || null;
  const roleLabel = (slug: string) => roles.find((r) => r.slug === slug)?.label || slug;

  async function addUser() {
    setMsg(null);
    setManualLink('');
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      setMsg({ ok: false, text: 'Escribe un correo válido.' });
      return;
    }
    setBusy(true);
    try {
      const r = await apiFetch('/api/organization/invite', { method: 'POST', body: JSON.stringify({ email: em, role }) });
      const d = (await r.json().catch(() => ({}))) as { error?: string; message?: string; email_sent?: boolean; invite_link?: string; added?: boolean };
      if (!r.ok) {
        setMsg({ ok: false, text: d.error || 'No se pudo agregar' });
        return;
      }
      const text = d.message || `Listo: ${em} recibirá un correo para unirse.`;
      setMsg({ ok: true, text });
      if (!d.added && d.email_sent === false && d.invite_link) setManualLink(d.invite_link);
      setEmail('');
      onDone(text);
    } catch {
      setMsg({ ok: false, text: 'Error de red. Inténtalo de nuevo.' });
    } finally {
      setBusy(false);
    }
  }

  async function createCode() {
    setMsg(null);
    setBusy(true);
    try {
      const r = await apiFetch('/api/organization/join-codes', { method: 'POST', body: JSON.stringify({ role }) });
      const d = (await r.json().catch(() => ({}))) as { error?: string; reused?: boolean };
      if (!r.ok) {
        setMsg({ ok: false, text: d.error || 'No se pudo crear el código' });
        return;
      }
      setMsg({ ok: true, text: d.reused ? 'Ya había un código activo para este rol: es este.' : 'Código creado. Cópialo y envíalo.' });
      await loadCodes();
    } finally {
      setBusy(false);
    }
  }

  async function revoke(c: JoinCode) {
    if (!window.confirm(`¿Anular el código de ${roleLabel(c.role)}? Ya no servirá para entrar.`)) return;
    await apiFetch(`/api/organization/join-codes/${c.id}`, { method: 'DELETE' });
    await loadCodes();
  }

  async function copy(text: string, what: string) {
    if (await copyText(text)) {
      setCopied(what);
      window.setTimeout(() => setCopied(''), 1800);
    }
  }

  const tabBtn = (id: 'usuario' | 'codigo', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => {
        setTab(id);
        setMsg(null);
      }}
      style={{
        border: 'none',
        background: 'none',
        padding: '10px 2px',
        marginRight: 28,
        fontSize: 14,
        fontWeight: 600,
        cursor: 'pointer',
        color: tab === id ? ds.brand : ds.textSecondary,
        borderBottom: `2px solid ${tab === id ? 'var(--color-brand)' : 'transparent'}`,
      }}
    >
      {label}
    </button>
  );

  const iconBtn: CSSProperties = {
    width: 36,
    height: 36,
    borderRadius: 8,
    border: `1px solid ${ds.borderCard}`,
    background: ds.bgCard,
    color: ds.textPrimary,
    display: 'grid',
    placeItems: 'center',
    cursor: 'pointer',
    flexShrink: 0,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="agregar-nuevo-titulo"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'grid', placeItems: 'center', zIndex: 1000, padding: 16 }}
    >
      <div
        style={{
          width: 'min(560px, 100%)',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: ds.bgCard,
          borderRadius: 16,
          padding: '20px 24px 24px',
          boxShadow: '0 24px 60px -20px rgba(15,23,42,.45)',
          color: ds.textPrimary,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 id="agregar-nuevo-titulo" style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
            Agregar nuevo
          </h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" style={{ ...iconBtn, border: 'none' }}>
            <IconX size={18} />
          </button>
        </div>

        <div role="tablist" style={{ borderBottom: `1px solid ${ds.borderCard}`, margin: '8px 0 18px' }}>
          {tabBtn('usuario', 'Agregar usuario')}
          {tabBtn('codigo', 'Crear código de conexión')}
        </div>

        {tab === 'codigo' ? (
          <ul style={{ margin: '0 0 16px', paddingLeft: 18, fontSize: 13, color: ds.textSecondary, lineHeight: 1.6 }}>
            <li>Copia y envía el código o el enlace a la persona que necesita entrar.</li>
            <li>
              Ella abre el enlace, o en KOVO va al selector de empresas → <b>Unirme con código</b> y lo pega.
            </li>
            <li>También puede escanear el código QR con la cámara del teléfono.</li>
            <li>Los códigos caducan a los 30 días. Hay uno por rol: si ya existe, te enseñamos ese.</li>
          </ul>
        ) : (
          <p style={{ margin: '0 0 16px', fontSize: 13, color: ds.textSecondary, lineHeight: 1.55 }}>
            Si la persona ya tiene cuenta en KOVO, entra al momento y verá la empresa en su selector. Si no, le llega un correo
            para crear su cuenta (caduca en 7 días).
          </p>
        )}

        <div role="radiogroup" aria-label="Rol" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 24px', marginBottom: 16 }}>
          {roles.map((r) => (
            <label key={r.slug} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
              <input
                type="radio"
                name="agregar-rol"
                value={r.slug}
                checked={role === r.slug}
                onChange={() => {
                  setRole(r.slug);
                  setShowQr(false);
                  setMsg(null);
                }}
                style={{ width: 16, height: 16, accentColor: 'var(--color-brand)' }}
              />
              {r.label}
            </label>
          ))}
        </div>

        {tab === 'usuario' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addUser();
            }}
          >
            <label htmlFor="agregar-email" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: ds.textSecondary, marginBottom: 6 }}>
              Correo de la persona
            </label>
            <input
              id="agregar-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nombre@empresa.com"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                height: 42,
                padding: '0 12px',
                borderRadius: 8,
                border: `1px solid ${ds.borderCard}`,
                background: ds.bgSubtle,
                fontSize: 15,
                color: ds.textPrimary,
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
              <button
                type="submit"
                disabled={busy}
                style={{ height: 40, padding: '0 20px', borderRadius: 8, border: 'none', background: ds.brand, color: '#fff', fontWeight: 700, fontSize: 14, cursor: busy ? 'wait' : 'pointer' }}
              >
                {busy ? 'Agregando…' : 'Agregar nuevo'}
              </button>
            </div>
          </form>
        ) : (
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: ds.textSecondary, marginBottom: 6 }}>{roleLabel(role)}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                id="codigo-conexion"
                readOnly
                value={current ? current.code : ''}
                placeholder="Pulsa «Crear código»"
                onFocus={(e) => e.target.select()}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 40,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${ds.borderCard}`,
                  background: ds.bgSubtle,
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  fontSize: 13,
                  color: ds.textSecondary,
                }}
              />
              <button type="button" disabled={!current} onClick={() => current && void copy(current.code, 'code')} title="Copiar código" aria-label="Copiar código" style={iconBtn}>
                {copied === 'code' ? <IconCheck size={17} /> : <IconCopy size={17} />}
              </button>
              <button type="button" disabled={!current} onClick={() => current && void copy(current.link, 'link')} title="Copiar enlace" aria-label="Copiar enlace" style={iconBtn}>
                {copied === 'link' ? <IconCheck size={17} /> : <IconLink size={17} />}
              </button>
              <button
                type="button"
                disabled={!current?.qr}
                onClick={() => setShowQr((v) => !v)}
                title="Ver código QR"
                aria-label="Ver código QR"
                aria-pressed={showQr}
                style={{ ...iconBtn, background: showQr ? ds.brandBg : ds.bgCard }}
              >
                <IconQrcode size={17} />
              </button>
            </div>
            {current ? (
              <p style={{ margin: '8px 0 0', fontSize: 12, color: ds.textMuted }}>
                Caduca el {fmtDate(current.expires_at)} · usado {current.uses} {current.uses === 1 ? 'vez' : 'veces'}
              </p>
            ) : null}
            {showQr && current?.qr ? (
              <div style={{ display: 'grid', placeItems: 'center', marginTop: 14 }}>
                <img src={current.qr} alt="Código QR para unirse a la empresa" width={200} height={200} style={{ borderRadius: 10, border: `1px solid ${ds.borderCard}` }} />
              </div>
            ) : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
              <button
                type="button"
                disabled={busy || Boolean(current)}
                onClick={() => void createCode()}
                style={{
                  height: 40,
                  padding: '0 20px',
                  borderRadius: 8,
                  border: 'none',
                  background: current ? ds.textHint : ds.brand,
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: busy || current ? 'default' : 'pointer',
                }}
              >
                {busy ? 'Creando…' : 'Crear código'}
              </button>
            </div>

            {codes.length ? (
              <div style={{ marginTop: 20, borderTop: `1px solid ${ds.borderCard}`, paddingTop: 14 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Códigos activos</div>
                {codes.map((c) => (
                  <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', fontSize: 13 }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <b>{roleLabel(c.role)}</b>
                      <span style={{ color: ds.textMuted }}>
                        {' '}
                        · caduca {fmtDate(c.expires_at)} · {c.uses} {c.uses === 1 ? 'uso' : 'usos'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void revoke(c)}
                      style={{ border: 'none', background: 'none', color: ds.dangerText, fontWeight: 600, fontSize: 12, cursor: 'pointer' }}
                    >
                      Anular
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}

        {msg ? (
          <p
            role="status"
            style={{
              margin: '14px 0 0',
              padding: '10px 12px',
              borderRadius: 8,
              fontSize: 13,
              background: msg.ok ? ds.successBg : ds.dangerBg,
              color: msg.ok ? ds.successText : ds.dangerText,
            }}
          >
            {msg.text}
          </p>
        ) : null}
        {manualLink ? (
          <div style={{ marginTop: 10, fontSize: 12, color: ds.textSecondary }}>
            El correo no salió. Envíale este enlace tú mismo:
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <input readOnly value={manualLink} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, height: 34, padding: '0 10px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12 }} />
              <button type="button" onClick={() => void copy(manualLink, 'inv')} style={iconBtn} aria-label="Copiar enlace de invitación">
                {copied === 'inv' ? <IconCheck size={16} /> : <IconCopy size={16} />}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Ventana «Crear rol» ---------- */

function CrearRolModal({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const [label, setLabel] = useState('');
  const [base, setBase] = useState<'admin' | 'member'>('member');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save() {
    const name = label.trim();
    if (name.length < 2) {
      setError('El nombre del rol debe tener al menos 2 letras.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/api/organization/custom-roles', {
        method: 'POST',
        body: JSON.stringify({ label: name, base_role: base }),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(d.error || 'No se pudo crear el rol');
        return;
      }
      onDone(`Rol «${name}» creado. Marca en la tabla qué módulos ve.`);
    } catch {
      setError('Error de red. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="crear-rol-titulo"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'grid', placeItems: 'center', zIndex: 1000, padding: 16 }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        style={{
          width: 'min(460px, 100%)',
          background: ds.bgCard,
          borderRadius: 16,
          padding: '20px 24px 24px',
          boxShadow: '0 24px 60px -20px rgba(15,23,42,.45)',
          color: ds.textPrimary,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 id="crear-rol-titulo" style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
            Crear rol
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            style={{ width: 36, height: 36, border: 'none', background: 'none', color: ds.textPrimary, cursor: 'pointer', display: 'grid', placeItems: 'center' }}
          >
            <IconX size={18} />
          </button>
        </div>
        <label htmlFor="crear-rol-nombre" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: ds.textSecondary, marginBottom: 6 }}>
          Nombre del rol
        </label>
        <input
          id="crear-rol-nombre"
          autoFocus
          autoComplete="off"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Por ejemplo: Vendedor, Logística"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            height: 42,
            padding: '0 12px',
            borderRadius: 8,
            border: `1px solid ${ds.borderCard}`,
            background: ds.bgSubtle,
            fontSize: 15,
            color: ds.textPrimary,
          }}
        />
        <div style={{ fontSize: 12, fontWeight: 600, color: ds.textSecondary, margin: '16px 0 8px' }}>Qué puede hacer además de ver sus módulos</div>
        {(
          [
            ['member', 'Como miembro', 'Solo usa los módulos que le marques.'],
            ['admin', 'Como administrador', 'Además puede invitar personas y cambiar permisos e integraciones.'],
          ] as const
        ).map(([value, title, desc]) => (
          <label key={value} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0', cursor: 'pointer' }}>
            <input
              type="radio"
              name="crear-rol-base"
              checked={base === value}
              onChange={() => setBase(value)}
              style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--color-brand)' }}
            />
            <span>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{title}</span>
              <span style={{ fontSize: 13, color: ds.textMuted }}>{desc}</span>
            </span>
          </label>
        ))}
        {error ? (
          <p role="alert" style={{ margin: '12px 0 0', padding: '10px 12px', borderRadius: 8, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>
            {error}
          </p>
        ) : null}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
          <button
            type="submit"
            disabled={busy}
            style={{ height: 40, padding: '0 20px', borderRadius: 8, border: 'none', background: ds.brand, color: '#fff', fontWeight: 700, fontSize: 14, cursor: busy ? 'wait' : 'pointer' }}
          >
            {busy ? 'Creando…' : 'Crear rol'}
          </button>
        </div>
      </form>
    </div>
  );
}

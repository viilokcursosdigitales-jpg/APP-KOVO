import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { IconCheck, IconDotsVertical, IconKey, IconLogin2, IconLogout, IconPencil, IconPhoto, IconPlus, IconRefresh, IconSettings, IconX } from '@tabler/icons-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch, clearApiGetCache, TOKEN_KEY } from '../auth/api';
import { firstAllowedPath } from '../appModules';
import { ds } from '../design-system/ds';
import { BRANDING_UPDATED_EVENT, orgInitials, resizeLogoFile } from '../utils/orgBranding';
import { CountryCurrencyFields } from './OrgCountryFields';
import { BusinessModelPicker } from './BusinessModelPicker';
import { UserPhoto } from './UserPhotoPicker';
import { useAuth } from '../auth/AuthContext';
import { isBusinessModelChoiceComplete, type BusinessModelChoice } from '../businessModels';
import { PLAN_COPY } from '../utils/billing';

type OrgItem = {
  id: number;
  name: string;
  logo_data_url: string | null;
  role: string;
  can_access: boolean;
  status: string | null;
  /** Creada desde el Panel y aún sin nombre ni modelo (se completa después de pagar). */
  needs_setup?: boolean;
  /** Espacio personal del dueño de la herramienta (Finanzas, más adelante Salud): no es una empresa. */
  is_personal?: boolean;
};

type SessionWithToken = { token: string; module_access?: string[] | null; error?: string };

/** Plan de una empresa eliminada que sigue vigente: activa la próxima empresa sin pagar de nuevo. */
type FreeSlot = { id: number; name: string; until: string; cancel_scheduled?: boolean };

/** Empresa archivada: oculta, sin equipo activo; se puede reactivar tal como estaba. */
type ArchivedOrg = {
  id: number;
  name: string;
  logo_data_url: string | null;
  archived_at: string | null;
  has_own_plan?: boolean;
};

type OrganizationsPayload = {
  organizations: OrgItem[];
  current_organization_id: number;
  free_slots?: FreeSlot[];
  /** Motivo por el que todavía no se puede abrir otra empresa. */
  create_blocked?: string | null;
  archived?: ArchivedOrg[];
  new_organization_requires_payment?: boolean;
};

/** Compara nombres de empresa sin importar mayúsculas ni espacios de más (igual que el servidor). */
function sameName(a: string, b: string) {
  const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(a) === norm(b);
}

const modalBackdrop: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1000,
  background: 'rgba(15, 23, 42, 0.45)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
};

const textField: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  borderRadius: 10,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontSize: 14,
  fontFamily: ds.font,
};

function fmtDay(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
}

/** Abre la sesión de otra empresa: guarda el token nuevo y recarga la app desde cero. */
function enterOrganization(data: SessionWithToken, path?: string) {
  localStorage.setItem(TOKEN_KEY, data.token);
  clearApiGetCache();
  const target = path || firstAllowedPath(data.module_access ?? null);
  window.location.assign(target === '/dashboard' ? '/inicio' : target);
}

function useMyOrganizations() {
  const [orgs, setOrgs] = useState<OrgItem[] | null>(null);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [freeSlots, setFreeSlots] = useState<FreeSlot[]>([]);
  const [archived, setArchived] = useState<ArchivedOrg[]>([]);

  useEffect(() => {
    let alive = true;
    const load = () => {
      apiFetch(`/api/organizations?_=${Date.now()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j: OrganizationsPayload | null) => {
          if (!alive || !j) return;
          setOrgs(j.organizations);
          setCurrentId(j.current_organization_id);
          setFreeSlots(j.free_slots || []);
          setArchived(j.archived || []);
        })
        .catch(() => {
          /* sin red: el selector se queda como estaba */
        });
    };
    load();
    window.addEventListener(BRANDING_UPDATED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(BRANDING_UPDATED_EVENT, load);
    };
  }, []);

  return { orgs, currentId, freeSlots, archived };
}

async function switchTo(orgId: number): Promise<string | null> {
  const r = await apiFetch('/api/auth/switch-organization', {
    method: 'POST',
    body: JSON.stringify({ organizationId: orgId }),
  });
  const j = (await r.json().catch(() => ({}))) as SessionWithToken;
  if (!r.ok || !j.token) return j.error || 'No se pudo cambiar de empresa';
  enterOrganization(j);
  return null;
}

function OrgTile({ org, size, active }: { org: { name: string; logo_data_url: string | null }; size: number; active?: boolean }) {
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.24),
        background: org.logo_data_url ? '#ffffff' : ds.brandBg,
        border: `1px solid ${ds.borderCard}`,
        boxShadow: active ? `0 0 0 2px ${ds.bgApp}, 0 0 0 4px ${ds.brand}` : 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {org.logo_data_url ? (
        <img src={org.logo_data_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
      ) : (
        <span style={{ fontSize: Math.round(size * 0.36), fontWeight: 700, color: ds.brand }}>{orgInitials(org.name)}</span>
      )}
    </span>
  );
}

/** Cabecera del menú en el Panel: la cuenta, con lápiz para editarla y menú de tres puntos. */
export function AccountHeader() {
  const { user, logout, refreshUser } = useAuth();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const name = user?.name || 'Mi cuenta';
  const fileRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [photoError, setPhotoError] = useState('');
  // «Configurar cuenta» aparece cuando ya hay alguna empresa con plan activo (propia o compartida).
  const { orgs } = useMyOrganizations();
  const hasPaid = Boolean(orgs?.some((o) => o.can_access));

  // El lápiz abre el selector de imagen y guarda la foto al elegirla.
  const changePhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      setPhotoError('Usa una imagen PNG, JPG o WebP.');
      return;
    }
    setSaving(true);
    setPhotoError('');
    try {
      const res = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ name: user?.name, photo_data_url: await resizeLogoFile(file) }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setPhotoError(data.error || 'No se pudo guardar la foto.');
      else await refreshUser();
    } catch {
      setPhotoError('No se pudo guardar la foto.');
    } finally {
      setSaving(false);
    }
  };

  const signOut = () => {
    logout();
    // Recarga completa: vuelve al inicio de sesión sin datos de la sesión anterior.
    window.location.assign('/login');
  };

  // El menú se cierra al hacer clic fuera o con Escape.
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const item: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    padding: '10px 12px',
    border: 'none',
    background: 'none',
    font: 'inherit',
    fontSize: 14,
    textAlign: 'left',
    color: ds.textPrimary,
    textDecoration: 'none',
    cursor: 'pointer',
  };

  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '4px 14px 20px' }}>
      <div ref={box} style={{ position: 'absolute', top: -6, right: 10, zIndex: 40 }}>
        <button
          type="button"
          aria-label="Opciones de la cuenta"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          style={{ width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${ds.borderCard}`, borderRadius: 8, background: ds.bgCard, color: ds.textPrimary, cursor: 'pointer' }}
        >
          <IconDotsVertical size={16} />
        </button>
        {open ? (
          <div
            role="menu"
            style={{ position: 'absolute', top: 36, left: 0, width: 190, padding: 6, background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 12, boxShadow: '0 12px 32px rgba(16, 24, 40, 0.16)' }}
          >
            {hasPaid ? (
              <Link role="menuitem" to="/profile" style={item}>
                <IconSettings size={16} /> Configurar cuenta
              </Link>
            ) : null}
            <button role="menuitem" type="button" onClick={signOut} style={{ ...item, color: ds.dangerText, borderTop: hasPaid ? `1px solid ${ds.borderCard}` : 'none' }}>
              <IconLogout size={16} /> Cerrar sesión
            </button>
          </div>
        ) : null}
      </div>
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <UserPhoto photo={user?.photo_data_url} name={name} size={64} />
        <button
          type="button"
          title="Cambiar foto"
          aria-label="Cambiar foto"
          disabled={saving}
          onClick={() => fileRef.current?.click()}
          style={{ position: 'absolute', right: -8, bottom: -4, width: 26, height: 26, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', background: ds.brand, color: ds.textOnBrand, border: `2px solid ${ds.bgApp}`, cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.6 : 1 }}
        >
          <IconPencil size={14} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          style={{ display: 'none' }}
          onChange={(e) => {
            void changePhoto(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </span>
      {photoError ? <span role="alert" style={{ fontSize: 11, color: ds.dangerText, textAlign: 'center' }}>{photoError}</span> : null}
      <span style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary, textAlign: 'center', wordBreak: 'break-word' }}>{name}</span>
      <span style={{ fontSize: 11, color: ds.textMuted, textAlign: 'center', wordBreak: 'break-all' }}>{user?.email}</span>
    </div>
  );
}

/** Módulo «Panel»: todas las empresas a las que tienes acceso, en tarjetas. */
export function OrganizationsPanel() {
  const { orgs, currentId } = useMyOrganizations();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const { user } = useAuth();
  // El orden de las tarjetas es de cada usuario y se guarda en este navegador.
  const orderKey = `kovo_orden_empresas_${user?.id ?? ''}`;
  const [order, setOrder] = useState<number[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(orderKey) || '[]');
      return Array.isArray(saved) ? saved.map(Number) : [];
    } catch {
      return [];
    }
  });
  const [dragId, setDragId] = useState<number | null>(null);
  const position = (id: number) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  const sorted = [...(orgs || [])].sort((a, b) => position(a.id) - position(b.id));
  // Propias: eres el dueño. Compartidas: te invitaron como administrador o miembro.
  const [scope, setScope] = useState<'todas' | 'propias' | 'compartidas'>('todas');
  const own = sorted.filter((o) => o.role === 'owner');
  const others = sorted.filter((o) => o.role !== 'owner');
  const inScope = scope === 'propias' ? own : scope === 'compartidas' ? others : sorted;
  const shown = inScope.filter((o) => norm(o.name).includes(norm(query)));
  // Se reordena en cualquier filtro; con una búsqueda activa, no.
  const canDrag = !query.trim() && shown.length > 1;

  const moveOver = (targetId: number) => {
    if (dragId == null || dragId === targetId) return;
    const ids = sorted.map((o) => o.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    setOrder(ids);
    try {
      localStorage.setItem(orderKey, JSON.stringify(ids));
    } catch {
      /* ignore */
    }
  };

  const enter = async (orgId: number) => {
    // La empresa abierta no necesita cambiar de sesión.
    if (orgId === currentId) {
      navigate('/inicio');
      return;
    }
    setBusyId(orgId);
    setError(null);
    const err = await switchTo(orgId);
    if (err) {
      setError(err);
      setBusyId(null);
    }
  };

  // El espacio personal solo existe para el dueño de la herramienta y es uno solo.
  const isFounder = String(user?.email || '').trim().toLowerCase() === 'cavimo25@gmail.com';
  const hasPersonal = Boolean(orgs?.some((o) => o.is_personal));
  const createPersonal = async () => {
    setBusyId(0);
    setError(null);
    try {
      const r = await apiFetch('/api/personal-space', { method: 'POST', body: JSON.stringify({}) });
      const j = (await r.json().catch(() => ({}))) as SessionWithToken;
      if (!r.ok || !j.token) throw new Error(j.error || 'No se pudo crear tu espacio personal');
      enterOrganization(j, '/personal/resumen');
    } catch (e) {
      setError((e as Error).message);
      setBusyId(null);
    }
  };

  // Primero se paga y después se escriben los datos. Si quedó una sin terminar, se sigue con ella.
  const addCompany = async () => {
    const pending = (orgs || []).find((o) => o.needs_setup && o.role === 'owner');
    if (pending) return enter(pending.id);
    setBusyId(0);
    setError(null);
    try {
      const r = await apiFetch('/api/organizations', { method: 'POST', body: JSON.stringify({ name: 'Nueva empresa', pending: true }) });
      const j = (await r.json().catch(() => ({}))) as SessionWithToken;
      if (!r.ok || !j.token) throw new Error(j.error || 'No se pudo crear la empresa');
      enterOrganization(j, '/inicio');
    } catch (e) {
      setError((e as Error).message);
      setBusyId(null);
    }
  };

  const toolbarBtn: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '9px 14px',
    borderRadius: 8,
    border: `1px solid ${ds.borderCard}`,
    background: ds.bgCard,
    color: ds.textPrimary,
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    textDecoration: 'none',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <button type="button" onClick={() => window.dispatchEvent(new Event(BRANDING_UPDATED_EVENT))} style={toolbarBtn}>
          <IconRefresh size={16} /> Recargar
        </button>
        <button
          type="button"
          disabled={busyId != null || orgs === null}
          onClick={() => void addCompany()}
          style={{ ...toolbarBtn, border: 'none', background: ds.brand, color: ds.textOnBrand }}
        >
          <IconPlus size={16} /> Agregar empresa
        </button>
        {isFounder && orgs !== null && !hasPersonal ? (
          <button type="button" disabled={busyId != null} onClick={() => void createPersonal()} style={toolbarBtn}>
            <IconPlus size={16} /> Crear espacio personal
          </button>
        ) : null}
        <Link to="/unirse" style={toolbarBtn}>
          <IconKey size={16} /> Unirme con código
        </Link>
        <div
          role="group"
          aria-label="Filtrar empresas"
          style={{ display: 'flex', flexWrap: 'wrap', gap: 4, background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 3 }}
        >
          {([['todas', 'Todas', sorted.length], ['propias', 'Propietario', own.length], ['compartidas', 'Compartidas', others.length]] as const).map(
            ([key, label, count]) => (
              <button
                key={key}
                type="button"
                aria-pressed={scope === key}
                onClick={() => setScope(key)}
                style={{ padding: '6px 12px', borderRadius: 7, border: 'none', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: scope === key ? ds.brandBg : 'transparent', color: scope === key ? ds.brand : ds.textSecondary }}
              >
                {label} {count}
              </button>
            ),
          )}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar empresas"
          aria-label="Buscar empresas"
          style={{ ...textField, width: 'auto', flex: '1 1 220px', maxWidth: 420, marginLeft: 'auto' }}
        />
      </div>

      {error ? <p role="alert" style={{ margin: 0, fontSize: 13, color: ds.dangerText }}>{error}</p> : null}
      {orgs === null ? <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>Cargando tus empresas…</p> : null}
      {orgs !== null && shown.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: ds.textMuted }}>
          {query.trim() ? `Ninguna empresa coincide con «${query}».` : scope === 'compartidas' ? 'Nadie ha compartido una empresa contigo todavía.' : 'No tienes empresas propias todavía.'}
        </p>
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
        {shown.map((o) => {
          const isCurrent = o.id === currentId;
          return (
            <div
              key={o.id}
              draggable={canDrag}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(o.id));
                setDragId(o.id);
              }}
              onDragEnter={() => moveOver(o.id)}
              onDragOver={(e) => {
                if (dragId != null) e.preventDefault();
              }}
              onDrop={(e) => e.preventDefault()}
              onDragEnd={() => setDragId(null)}
              style={{
                cursor: canDrag ? 'grab' : 'default',
                opacity: dragId === o.id ? 0.45 : 1,
                userSelect: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                padding: '22px 16px 18px',
                borderRadius: 14,
                border: `1px solid ${isCurrent ? ds.brand : ds.borderCard}`,
                background: ds.bgCard,
                textAlign: 'center',
                minWidth: 0,
              }}
            >
              <OrgTile org={o} size={64} />
              <div style={{ fontSize: 16, fontWeight: 700, color: ds.textPrimary, wordBreak: 'break-word' }}>
                {o.needs_setup ? 'Empresa sin terminar' : o.name}
              </div>
              <div style={{ fontSize: 12, color: ds.textMuted }}>
                {o.is_personal ? 'Espacio personal' : o.role === 'owner' ? 'Propietario' : o.role === 'admin' ? 'Administrador' : 'Miembro'}
                {isCurrent ? ' · Abierta' : ''}
              </div>
              <div style={{ fontSize: 12, color: o.can_access || o.is_personal ? ds.textSecondary : ds.warningText }}>
                {o.is_personal
                  ? 'Finanzas · Salud pronto'
                  : o.needs_setup ? 'Falta terminar' : o.can_access ? (o.status === 'trial' ? 'En prueba' : 'Plan activo') : 'Sin plan activo'}
              </div>
              <button
                type="button"
                aria-label={`Entrar a ${o.name}`}
                disabled={busyId != null}
                onClick={() => void enter(o.id)}
                style={{ ...toolbarBtn, marginTop: 'auto' }}
              >
                <IconLogin2 size={16} /> {busyId === o.id ? 'Abriendo…' : 'Entrar'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const orgActionBtn: CSSProperties = {
  padding: '7px 12px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.dangerText,
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

/** Bloque de Configuración: lista de empresas de la cuenta, cambiar entre ellas y crear otra (sirve también en el móvil). */
export function MyOrganizationsSection() {
  const { orgs, currentId, freeSlots, archived } = useMyOrganizations();
  const [creating, setCreating] = useState(false);
  // Con dos o más empresas: archivar (se puede reactivar) o eliminar (definitivo).
  const [deleting, setDeleting] = useState<{ org: OrgItem; mode: 'archive' | 'delete'; archived?: boolean } | null>(null);
  const [reactivating, setReactivating] = useState<ArchivedOrg | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelingSlot, setCancelingSlot] = useState<number | null>(null);
  // Con una sola empresa la cuenta no puede quedarse vacía: se reemplaza (la anterior queda archivada)
  // o se elimina creando antes la nueva.
  const [replacing, setReplacing] = useState<{ org: OrgItem; mode: 'archive' | 'delete' } | null>(null);
  const currentOrg = (orgs || []).find((o) => o.id === currentId) || null;

  const cancelSlot = async (slot: FreeSlot) => {
    if (!window.confirm(`¿Cancelar el plan libre de «${slot.name}»? Dejará de cobrarse y ya no podrás usarlo para otra empresa.`)) return;
    setCancelingSlot(slot.id);
    setError(null);
    try {
      const r = await apiFetch(`/api/organizations/${slot.id}/cancel-plan`, { method: 'POST' });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo cancelar el plan');
      window.dispatchEvent(new Event(BRANDING_UPDATED_EVENT));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCancelingSlot(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>
        Cada empresa tiene su propio logo, sus módulos, sus integraciones (Shopify, Facebook, Pancake) y su plan de
        20 USD/mes. Si archivas o eliminas una empresa, su plan queda libre y activa la próxima empresa que crees, sin
        pagar de nuevo. Una empresa archivada se puede reactivar tal como estaba.
      </p>
      {(orgs || []).map((o) => {
        const isCurrent = o.id === currentId;
        return (
          <div
            key={o.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 12px',
              border: `1px solid ${isCurrent ? ds.brand : ds.borderCard}`,
              borderRadius: 10,
              background: ds.bgCard,
            }}
          >
            <OrgTile org={o} size={36} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {o.name}
              </div>
              <div style={{ fontSize: 12, color: o.can_access ? ds.textMuted : ds.warningText }}>
                {o.role === 'owner' ? 'Propietario' : o.role === 'admin' ? 'Administrador' : 'Miembro'}
                {' · '}
                {o.can_access ? (o.status === 'trial' ? 'En prueba' : 'Plan activo') : 'Sin plan activo'}
              </div>
            </div>
            {isCurrent ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600, color: ds.brand }}>
                <IconCheck size={14} /> Abierta
              </span>
            ) : (
              <button
                type="button"
                disabled={busyId != null}
                onClick={async () => {
                  setBusyId(o.id);
                  setError(null);
                  const err = await switchTo(o.id);
                  if (err) {
                    setError(err);
                    setBusyId(null);
                  }
                }}
                style={{
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: `1px solid ${ds.borderCard}`,
                  background: ds.bgCard,
                  color: ds.textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {busyId === o.id ? 'Abriendo…' : 'Entrar'}
              </button>
            )}
            {o.role === 'owner' ? (
              (orgs || []).length === 1 ? (
                <>
                  <button
                    type="button"
                    title={`Reemplazar ${o.name} por otra empresa (queda archivada)`}
                    disabled={busyId != null}
                    onClick={() => setReplacing({ org: o, mode: 'archive' })}
                    style={{ ...orgActionBtn, color: ds.textPrimary }}
                  >
                    Reemplazar
                  </button>
                  <button
                    type="button"
                    title={`Eliminar ${o.name} creando antes la empresa nueva`}
                    disabled={busyId != null}
                    onClick={() => setReplacing({ org: o, mode: 'delete' })}
                    style={orgActionBtn}
                  >
                    Eliminar
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    title={`Archivar ${o.name}: se oculta y puedes reactivarla cuando quieras`}
                    disabled={busyId != null}
                    onClick={() => setDeleting({ org: o, mode: 'archive' })}
                    style={{ ...orgActionBtn, color: ds.textPrimary }}
                  >
                    Archivar
                  </button>
                  <button
                    type="button"
                    title={`Eliminar ${o.name} para siempre`}
                    disabled={busyId != null}
                    onClick={() => setDeleting({ org: o, mode: 'delete' })}
                    style={orgActionBtn}
                  >
                    Eliminar
                  </button>
                </>
              )
            ) : null}
          </div>
        );
      })}
      {freeSlots.map((s) => (
        <div
          key={`slot-${s.id}`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 12px',
            border: `1px dashed ${ds.brand}`,
            borderRadius: 10,
            background: ds.brandBg,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary }}>Plan libre para una empresa nueva</div>
            <div style={{ fontSize: 12, color: ds.textSecondary }}>
              Era de «{s.name}» ·{' '}
              {s.cancel_scheduled ? `se cancela el ${fmtDay(s.until)}` : `vigente hasta el ${fmtDay(s.until)}`}
            </div>
          </div>
          {s.cancel_scheduled ? null : (
            <button
              type="button"
              disabled={cancelingSlot != null}
              onClick={() => void cancelSlot(s)}
              style={{
                padding: '7px 12px',
                borderRadius: 8,
                border: `1px solid ${ds.borderCard}`,
                background: ds.bgCard,
                color: ds.dangerText,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {cancelingSlot === s.id ? 'Cancelando…' : 'Cancelar plan'}
            </button>
          )}
        </div>
      ))}
      {error ? <p style={{ margin: 0, fontSize: 13, color: ds.dangerText }}>{error}</p> : null}
      {archived.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: ds.textPrimary }}>Empresas archivadas</div>
          {archived.map((a) => (
            <div
              key={`archived-${a.id}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '10px 12px',
                border: `1px solid ${ds.borderCard}`,
                borderRadius: 10,
                background: ds.bgSubtle,
              }}
            >
              <span style={{ opacity: 0.6, display: 'flex' }}>
                <OrgTile org={a} size={36} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: ds.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {a.name}
                </div>
                <div style={{ fontSize: 12, color: ds.textMuted }}>
                  Archivada{a.archived_at ? ` el ${fmtDay(a.archived_at)}` : ''}
                  {a.has_own_plan ? ' · conserva su plan' : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={busyId != null}
                onClick={() => setReactivating(a)}
                style={{ ...orgActionBtn, color: ds.brand, borderColor: ds.brand }}
              >
                Reactivar
              </button>
              <button
                type="button"
                title={`Eliminar ${a.name} para siempre`}
                disabled={busyId != null}
                onClick={() =>
                  setDeleting({
                    org: { id: a.id, name: a.name, logo_data_url: a.logo_data_url, role: 'owner', can_access: Boolean(a.has_own_plan), status: null },
                    mode: 'delete',
                    archived: true,
                  })
                }
                style={orgActionBtn}
              >
                Eliminar
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '9px 14px',
            borderRadius: 8,
            border: 'none',
            background: ds.brand,
            color: ds.textOnBrand,
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <IconPlus size={16} /> Crear otra empresa
        </button>
      </div>
      {creating ? <CreateOrganizationModal onClose={() => setCreating(false)} /> : null}
      {replacing ? (
        <CreateOrganizationModal replaceOrg={replacing.org} replaceMode={replacing.mode} onClose={() => setReplacing(null)} />
      ) : null}
      {deleting ? (
        <DeleteOrganizationModal
          org={deleting.org}
          mode={deleting.mode}
          archived={Boolean(deleting.archived)}
          onClose={() => setDeleting(null)}
        />
      ) : null}
      {reactivating ? (
        <ReactivateOrganizationModal
          org={reactivating}
          currentOrg={currentOrg && currentOrg.role === 'owner' ? currentOrg : null}
          hasFreeSlot={freeSlots.length > 0}
          onClose={() => setReactivating(null)}
        />
      ) : null}
    </div>
  );
}

/**
 * Archivar o eliminar una empresa (cuando hay dos o más). Archivar: se oculta y se puede reactivar tal como estaba.
 * Eliminar: definitivo, pide escribir el nombre; los datos se borran del todo a los 30 días.
 */
function DeleteOrganizationModal({
  org,
  mode,
  archived = false,
  onClose,
}: {
  org: OrgItem;
  mode: 'archive' | 'delete';
  /** La empresa ya está archivada: eliminarla quita la opción de reactivarla. */
  archived?: boolean;
  onClose: () => void;
}) {
  const isDelete = mode === 'delete';
  const [reason, setReason] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Por defecto el plan queda libre para la próxima empresa; solo se cancela si el dueño lo marca.
  const [cancelPlan, setCancelPlan] = useState(false);
  const hasPlan = org.can_access;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const submit = async () => {
    if (reason.trim().length < 5) {
      setError(`Escribe el motivo con al menos 5 caracteres para poder ${isDelete ? 'eliminar' : 'archivar'} la empresa.`);
      return;
    }
    if (isDelete && !sameName(confirmName, org.name)) {
      setError(`Escribe «${org.name}» tal cual para confirmar que la eliminas.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch(archived ? `/api/organizations/${org.id}/delete-archived` : `/api/organizations/${org.id}`, {
        method: archived ? 'POST' : 'DELETE',
        body: JSON.stringify({
          reason: reason.trim(),
          mode,
          ...(isDelete ? { confirm_name: confirmName.trim() } : {}),
          cancel_plan: hasPlan && cancelPlan,
        }),
      });
      const j = (await r.json().catch(() => ({}))) as SessionWithToken & { ok?: boolean };
      if (!r.ok) throw new Error(j.error || `No se pudo ${isDelete ? 'eliminar' : 'archivar'} la empresa`);
      if (j.token) {
        // Se eliminó la empresa abierta: entra en otra de tus empresas
        enterOrganization(j as SessionWithToken, '/inicio');
        return;
      }
      window.dispatchEvent(new Event(BRANDING_UPDATED_EVENT));
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kovo-delete-org-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 380,
          background: ds.bgCard,
          borderRadius: 16,
          border: `1px solid ${ds.borderCard}`,
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
          padding: '24px 24px 22px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          fontFamily: ds.font,
          textAlign: 'center',
        }}
      >
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          disabled={busy}
          style={{ position: 'absolute', top: 14, right: 14, border: 'none', background: 'transparent', color: ds.textMuted, cursor: 'pointer', padding: 4, display: 'flex' }}
        >
          <IconX size={18} />
        </button>
        <OrgTile org={org} size={56} />
        <h2 id="kovo-delete-org-title" style={{ margin: 0, fontSize: 18, fontWeight: 700, color: ds.textPrimary }}>
          {isDelete ? 'Eliminar' : 'Archivar'} {org.name}
        </h2>
        {isDelete ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.dangerText, background: ds.dangerBg, lineHeight: 1.5, padding: '10px 12px', borderRadius: 10 }}>
            <strong>Es definitivo.</strong>{' '}
            {archived
              ? 'Ya no podrás reactivarla y sus datos se borran del todo a los 30 días.'
              : 'La empresa sale de tu cuenta, su equipo pierde el acceso y sus datos se borran del todo a los 30 días. No podrás reactivarla.'}
            {hasPlan && !cancelPlan ? ' Su plan queda libre para la próxima empresa que crees.' : ''}
          </p>
        ) : (
          <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>
            La empresa se oculta y se desconectan sus integraciones. Sus datos y su configuración se guardan: puedes
            reactivarla cuando quieras, tal como estaba, y su equipo vuelve con ella.
            {hasPlan && !cancelPlan
              ? ' Su plan queda libre: la próxima empresa que crees o reactives se activa con él, sin pagar de nuevo.'
              : ''}
          </p>
        )}
        {hasPlan ? (
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              textAlign: 'left',
              fontSize: 13,
              color: ds.textSecondary,
              lineHeight: 1.4,
              width: '100%',
            }}
          >
            <input type="checkbox" checked={cancelPlan} onChange={(e) => setCancelPlan(e.target.checked)} style={{ marginTop: 2 }} />
            <span>Cancelar también su plan: deja de cobrarse y no podrás usarlo para otra empresa.</span>
          </label>
        ) : null}
        <textarea
          value={reason}
          autoFocus
          rows={3}
          maxLength={500}
          aria-label={`Motivo para ${isDelete ? 'eliminar' : 'archivar'} la empresa`}
          placeholder={`¿Por qué ${isDelete ? 'eliminas' : 'archivas'} esta empresa?`}
          onChange={(e) => {
            setReason(e.target.value);
            if (error && e.target.value.trim().length >= 5) setError(null);
          }}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '10px 12px',
            borderRadius: 10,
            border: `1px solid ${error ? ds.dangerText : ds.borderCard}`,
            background: ds.bgCard,
            color: ds.textPrimary,
            fontSize: 14,
            fontFamily: ds.font,
            resize: 'vertical',
          }}
        />
        {isDelete ? (
          <label style={{ width: '100%', textAlign: 'left', fontSize: 13, color: ds.textSecondary, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span>
              Para confirmar, escribe <strong style={{ color: ds.textPrimary }}>{org.name}</strong>
            </span>
            <input
              type="text"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              aria-label="Nombre de la empresa para confirmar"
              autoComplete="off"
              style={textField}
            />
          </label>
        ) : null}
        {error ? (
          <p role="alert" style={{ margin: '-4px 0 0', fontSize: 13, color: ds.dangerText, background: ds.dangerBg, padding: '8px 10px', borderRadius: 8, width: '100%', boxSizing: 'border-box' }}>
            {error}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || (isDelete && !sameName(confirmName, org.name))}
          style={{
            width: '100%',
            padding: '11px 16px',
            borderRadius: 10,
            border: 'none',
            background: isDelete ? '#dc2626' : ds.brand,
            color: isDelete ? '#ffffff' : ds.textOnBrand,
            fontSize: 14,
            fontWeight: 700,
            cursor: busy ? 'wait' : 'pointer',
            opacity: isDelete && !sameName(confirmName, org.name) ? 0.5 : 1,
          }}
        >
          {busy ? (isDelete ? 'Eliminando…' : 'Archivando…') : isDelete ? 'Eliminar para siempre' : 'Archivar empresa'}
        </button>
      </div>
    </div>
  );
}

/** Ventana para crear una empresa nueva con su nombre y su logo. */
export function CreateOrganizationModal({
  onClose,
  replaceOrg = null,
  replaceMode = 'archive',
}: {
  onClose: () => void;
  /** Reemplazar empresa: la nueva recibe su plan y la anterior queda archivada (o se elimina). */
  replaceOrg?: OrgItem | null;
  /** archive: la anterior se puede reactivar. delete: la anterior se elimina para siempre. */
  replaceMode?: 'archive' | 'delete';
}) {
  const replaceDeletes = Boolean(replaceOrg) && replaceMode === 'delete';
  const [replaceReason, setReplaceReason] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [name, setName] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [country, setCountry] = useState('');
  const [currency, setCurrency] = useState('');
  const [businessChoice, setBusinessChoice] = useState<BusinessModelChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // La prueba gratis es solo para la primera empresa. Si hay un plan libre (de una empresa eliminada),
  // la nueva se activa con él; si no, hay que pagar su plan.
  const [requiresPayment, setRequiresPayment] = useState(false);
  const [freeSlot, setFreeSlot] = useState<FreeSlot | null>(null);
  // Sin plan libre, primero se muestra el aviso de pago (como al pasar el límite de conexiones de un plan).
  const [acceptedPayment, setAcceptedPayment] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    apiFetch(`/api/organizations?_=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: OrganizationsPayload | null) => {
        if (!alive || !j) return;
        setRequiresPayment(Boolean(j.new_organization_requires_payment));
        setFreeSlot((j.free_slots || [])[0] || null);
        setBlocked(j.create_blocked || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) {
      setError('Usa una imagen PNG, JPG, WebP o SVG.');
      return;
    }
    try {
      setLogo(await resizeLogoFile(file));
      setError(null);
    } catch {
      setError('No se pudo leer la imagen.');
    }
  };

  const submit = async () => {
    const n = name.trim();
    if (n.length < 2) {
      setError('Escribe el nombre de la empresa (mínimo 2 letras).');
      return;
    }
    if (!country || !currency) {
      setError('Elige el país de la empresa.');
      return;
    }
    if (!isBusinessModelChoiceComplete(businessChoice)) {
      setError(
        businessChoice?.model === 'fisico'
          ? 'Elige si trabajas con dropshipping o con producto propio.'
          : 'Elige el modelo de negocio de la empresa.',
      );
      return;
    }
    if (replaceOrg && replaceReason.trim().length < 5) {
      setError(`Escribe por qué ${replaceDeletes ? 'eliminas' : 'reemplazas'} ${replaceOrg.name} (mínimo 5 caracteres).`);
      return;
    }
    if (replaceOrg && replaceDeletes && !sameName(confirmName, replaceOrg.name)) {
      setError(`Escribe «${replaceOrg.name}» tal cual para confirmar que la eliminas.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({
          ...(replaceOrg
            ? {
                replace_organization_id: replaceOrg.id,
                replace_reason: replaceReason.trim(),
                replace_mode: replaceDeletes ? 'delete' : 'archive',
                ...(replaceDeletes ? { confirm_name: confirmName.trim() } : {}),
              }
            : {}),
          name: n,
          logo_data_url: logo,
          country_code: country,
          currency_code: currency,
          business_model: businessChoice?.model,
          physical_variant: businessChoice?.variant ?? null,
        }),
      });
      const j = (await r.json().catch(() => ({}))) as SessionWithToken;
      if (!r.ok || !j.token) throw new Error(j.error || 'No se pudo crear la empresa');
      // La empresa nueva empieza sin plan. La primera activa sus 3 días gratis desde Inicio;
      // las siguientes abren directamente la elección de plan para pagar.
      enterOrganization(j, requiresPayment && !replaceOrg ? '/inicio?pagar=1' : '/inicio');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  // Sin plan libre: aviso de que la empresa nueva se paga (como al pasar el límite de un plan por conexión).
  if ((blocked || (requiresPayment && !acceptedPayment)) && !replaceOrg) {
    return (
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="kovo-org-limit-title"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 1000,
          background: 'rgba(15, 23, 42, 0.45)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 440,
            background: ds.bgCard,
            borderRadius: 16,
            border: `1px solid ${ds.borderCard}`,
            boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
            padding: '24px 24px 20px',
            fontFamily: ds.font,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              aria-hidden
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                border: `2px solid ${ds.dangerText}`,
                color: ds.dangerText,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <IconX size={15} />
            </span>
            <h2 id="kovo-org-limit-title" style={{ margin: 0, fontSize: 17, fontWeight: 700, color: ds.textPrimary }}>
              {blocked?.startsWith('Ya tienes tus')
                ? 'Llegaste a tu límite de empresas'
                : blocked
                  ? 'Primero debes pagar'
                  : 'No tienes un plan libre para otra empresa'}
            </h2>
          </div>
          <p style={{ margin: 0, fontSize: 14, color: ds.textSecondary, lineHeight: 1.5 }}>
            {blocked ?? (
              <>
                El plan de KOVO es por empresa: cada empresa paga {PLAN_COPY.price}. Para agregar otra empresa debes pagar su
                plan. Si prefieres no pagar más, archiva o elimina una de tus empresas: su plan queda libre y activa la nueva.
              </>
            )}
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 6 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '9px 18px',
                borderRadius: 10,
                border: 'none',
                background: ds.bgSubtle,
                color: ds.textPrimary,
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Regresar
            </button>
            {blocked ? null : (
              <button
                type="button"
                onClick={() => setAcceptedPayment(true)}
                style={{
                  padding: '9px 18px',
                  borderRadius: 10,
                  border: 'none',
                  background: ds.brand,
                  color: ds.textOnBrand,
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Pagar y crear empresa
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kovo-create-org-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <style>{`
        .kovo-new-org-logo { transition: border-color 0.16s ease, transform 0.16s ease; }
        .kovo-new-org-logo:hover, .kovo-new-org-logo:focus-visible { border-color: ${ds.brand} !important; color: ${ds.brand} !important; transform: scale(1.03); outline: none; }
        .kovo-new-org-input:focus { border-color: ${ds.brand} !important; box-shadow: 0 0 0 3px ${ds.brandBg}; outline: none; }
      `}</style>
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 460,
          maxHeight: 'calc(100vh - 32px)',
          overflowY: 'auto',
          boxSizing: 'border-box',
          background: ds.bgCard,
          borderRadius: 16,
          border: `1px solid ${ds.borderCard}`,
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
          padding: '24px 24px 22px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 18,
          fontFamily: ds.font,
        }}
      >
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          disabled={busy}
          style={{
            position: 'absolute',
            top: 14,
            right: 14,
            border: 'none',
            background: 'transparent',
            color: ds.textMuted,
            cursor: 'pointer',
            padding: 4,
            display: 'flex',
          }}
        >
          <IconX size={18} />
        </button>

        <h2 id="kovo-create-org-title" style={{ margin: 0, fontSize: 18, fontWeight: 700, color: ds.textPrimary }}>
          {replaceOrg ? (replaceDeletes ? `Eliminar ${replaceOrg.name}` : `Reemplazar ${replaceOrg.name}`) : 'Crear empresa'}
        </h2>

        {replaceDeletes ? (
          <p style={{ margin: '-8px 0 0', fontSize: 13, color: ds.textSecondary, textAlign: 'center', lineHeight: 1.45 }}>
            Tu cuenta no puede quedarse sin empresa: primero crea la empresa nueva.
          </p>
        ) : null}

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="kovo-new-org-logo"
            onClick={() => fileRef.current?.click()}
            aria-label={logo ? 'Cambiar logo' : 'Subir logo'}
            style={{
              padding: 0,
              width: 84,
              height: 84,
              borderRadius: 20,
              border: logo ? 'none' : `1.5px dashed ${ds.borderCard}`,
              background: logo ? 'transparent' : ds.bgSubtle,
              color: ds.textMuted,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            {logo ? <OrgTile org={{ name: name || '?', logo_data_url: logo }} size={84} /> : <IconPhoto size={26} />}
          </button>
          <div style={{ display: 'flex', gap: 12, fontSize: 13 }}>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              style={{ padding: 0, border: 'none', background: 'transparent', color: ds.brand, fontWeight: 600, cursor: 'pointer' }}
            >
              {logo ? 'Cambiar logo' : 'Subir logo'}
            </button>
            {logo ? (
              <button
                type="button"
                onClick={() => setLogo(null)}
                style={{ padding: 0, border: 'none', background: 'transparent', color: ds.textMuted, cursor: 'pointer' }}
              >
                Quitar
              </button>
            ) : null}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            style={{ display: 'none' }}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        <input
          type="text"
          className="kovo-new-org-input"
          aria-label="Nombre de la empresa"
          value={name}
          autoFocus
          maxLength={80}
          placeholder="Nombre de la empresa"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '11px 14px',
            borderRadius: 10,
            border: `1px solid ${ds.borderCard}`,
            background: ds.bgCard,
            color: ds.textPrimary,
            fontSize: 14,
            textAlign: 'center',
            transition: 'border-color 0.16s ease, box-shadow 0.16s ease',
          }}
        />

        <CountryCurrencyFields
          country={country}
          currency={currency}
          disabled={busy}
          centered
          onChange={(c, cur) => {
            setCountry(c);
            setCurrency(cur);
            if (error) setError(null);
          }}
        />

        <div style={{ width: '100%' }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary, marginBottom: 8 }}>
            ¿Qué vende esta empresa?
          </div>
          <BusinessModelPicker
            value={businessChoice}
            onChange={(c) => {
              setBusinessChoice(c);
              if (error) setError(null);
            }}
            disabled={busy}
            minColumnWidth={180}
          />
        </div>

        {replaceOrg ? (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {replaceDeletes ? (
              <div
                role="note"
                style={{
                  background: ds.dangerBg,
                  color: ds.dangerText,
                  borderRadius: 10,
                  padding: '10px 12px',
                  fontSize: 13,
                  lineHeight: 1.45,
                }}
              >
                <strong>Es definitivo.</strong> {replaceOrg.name} se elimina y su plan pasa a esta empresa nueva: no pagas
                de nuevo. Su equipo pierde el acceso y sus datos se borran del todo a los 30 días. No podrás reactivarla.
              </div>
            ) : (
              <div
                role="note"
                style={{
                  background: ds.warningBg,
                  color: ds.warningText,
                  borderRadius: 10,
                  padding: '10px 12px',
                  fontSize: 13,
                  lineHeight: 1.45,
                }}
              >
                La empresa nueva empieza vacía y recibe el plan de <strong>{replaceOrg.name}</strong>: no pagas de nuevo.{' '}
                {replaceOrg.name} queda archivada: puedes reactivarla cuando quieras, tal como estaba. Mientras tanto se
                desconectan sus integraciones y su equipo no entra.
              </div>
            )}
            <textarea
              value={replaceReason}
              rows={2}
              maxLength={500}
              aria-label={`Motivo para ${replaceDeletes ? 'eliminar' : 'reemplazar'} ${replaceOrg.name}`}
              placeholder={`¿Por qué ${replaceDeletes ? 'eliminas' : 'reemplazas'} ${replaceOrg.name}?`}
              onChange={(e) => setReplaceReason(e.target.value)}
              disabled={busy}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px 12px',
                borderRadius: 10,
                border: `1px solid ${ds.borderCard}`,
                background: ds.bgCard,
                color: ds.textPrimary,
                fontSize: 14,
                fontFamily: ds.font,
                resize: 'vertical',
              }}
            />
            {replaceDeletes ? (
              <label style={{ fontSize: 13, color: ds.textSecondary, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span>
                  Para confirmar, escribe <strong style={{ color: ds.textPrimary }}>{replaceOrg.name}</strong>
                </span>
                <input
                  type="text"
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  disabled={busy}
                  aria-label="Nombre de la empresa que eliminas, para confirmar"
                  autoComplete="off"
                  style={textField}
                />
              </label>
            ) : null}
          </div>
        ) : null}

        {freeSlot && !requiresPayment && !replaceOrg ? (
          <div
            role="note"
            style={{
              background: ds.successBg,
              color: ds.successText,
              borderRadius: 10,
              padding: '10px 12px',
              fontSize: 13,
              lineHeight: 1.45,
            }}
          >
            Esta empresa se activa con el plan libre de «{freeSlot.name}». No pagas de nuevo: vigente hasta
            el {fmtDay(freeSlot.until)}.
          </div>
        ) : null}

        {requiresPayment && !replaceOrg ? (
          <div
            role="note"
            style={{
              background: ds.infoBg,
              color: ds.infoText,
              borderRadius: 10,
              padding: '10px 12px',
              fontSize: 13,
              lineHeight: 1.45,
            }}
          >
            Esta empresa se activa al pagar su
            plan: <strong>{PLAN_COPY.price}</strong>, o 3, 6 o 12 meses con descuento.
          </div>
        ) : null}

        {error ? <p style={{ margin: '-6px 0 0', fontSize: 13, color: ds.dangerText, textAlign: 'center' }}>{error}</p> : null}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy}
          style={{
            width: '100%',
            padding: '11px 16px',
            borderRadius: 10,
            border: 'none',
            background: replaceDeletes ? '#dc2626' : ds.brand,
            color: replaceDeletes ? '#ffffff' : ds.textOnBrand,
            fontSize: 14,
            fontWeight: 700,
            cursor: busy ? 'wait' : 'pointer',
          }}
        >
          {busy
            ? replaceOrg
              ? replaceDeletes
                ? 'Eliminando…'
                : 'Reemplazando…'
              : 'Creando…'
            : replaceOrg
              ? replaceDeletes
                ? 'Crear empresa y eliminar la anterior'
                : 'Reemplazar empresa'
              : requiresPayment
                ? 'Crear empresa y pagar'
                : 'Crear empresa'}
        </button>
      </div>
    </div>
  );
}

/**
 * Reactivar una empresa archivada. El plan sale, en este orden, de: su propio plan si sigue libre,
 * un plan libre de otra empresa, cambiarla por la empresa abierta (que queda archivada) o pagar 20 USD.
 * Reactivar nunca da una prueba gratis nueva.
 */
function ReactivateOrganizationModal({
  org,
  currentOrg,
  hasFreeSlot,
  onClose,
}: {
  org: ArchivedOrg;
  currentOrg: OrgItem | null;
  hasFreeSlot: boolean;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasPlan = Boolean(org.has_own_plan) || hasFreeSlot;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const reactivate = async (swapWith?: number) => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch(`/api/organizations/${org.id}/reactivate`, {
        method: 'POST',
        body: JSON.stringify(swapWith ? { swap_with_organization_id: swapWith } : {}),
      });
      const j = (await r.json().catch(() => ({}))) as SessionWithToken & { requires_payment?: boolean };
      if (!r.ok || !j.token) throw new Error(j.error || 'No se pudo reactivar la empresa');
      enterOrganization(j, j.requires_payment ? '/inicio?pagar=1' : '/inicio');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const primary: CSSProperties = {
    width: '100%',
    padding: '11px 16px',
    borderRadius: 10,
    border: 'none',
    background: ds.brand,
    color: ds.textOnBrand,
    fontSize: 14,
    fontWeight: 700,
    cursor: busy ? 'wait' : 'pointer',
  };
  const secondary: CSSProperties = {
    ...primary,
    border: `1px solid ${ds.borderCard}`,
    background: ds.bgCard,
    color: ds.textPrimary,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kovo-reactivate-org-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      style={modalBackdrop}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 400,
          background: ds.bgCard,
          borderRadius: 16,
          border: `1px solid ${ds.borderCard}`,
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
          padding: '24px 24px 22px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          fontFamily: ds.font,
          textAlign: 'center',
        }}
      >
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          disabled={busy}
          style={{ position: 'absolute', top: 14, right: 14, border: 'none', background: 'transparent', color: ds.textMuted, cursor: 'pointer', padding: 4, display: 'flex' }}
        >
          <IconX size={18} />
        </button>
        <OrgTile org={org} size={56} />
        <h2 id="kovo-reactivate-org-title" style={{ margin: 0, fontSize: 18, fontWeight: 700, color: ds.textPrimary }}>
          Reactivar {org.name}
        </h2>
        <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>
          Vuelve tal como la dejaste: datos, configuración y equipo. Las integraciones (Shopify, Facebook, Pancake) hay
          que volver a conectarlas.
        </p>
        {hasPlan ? (
          <p role="note" style={{ margin: 0, fontSize: 13, color: ds.successText, background: ds.successBg, padding: '10px 12px', borderRadius: 10, lineHeight: 1.45 }}>
            {org.has_own_plan
              ? 'Su plan sigue vigente: se reactiva sin pagar de nuevo.'
              : 'Se activa con tu plan libre: no pagas de nuevo.'}
          </p>
        ) : (
          <p role="note" style={{ margin: 0, fontSize: 13, color: ds.infoText, background: ds.infoBg, padding: '10px 12px', borderRadius: 10, lineHeight: 1.45 }}>
            No tienes un plan libre. Puedes cambiarla por la empresa que tienes abierta (esa queda archivada y su plan
            pasa a {org.name}) o pagar su plan: {PLAN_COPY.price}.
          </p>
        )}
        {error ? (
          <p role="alert" style={{ margin: 0, fontSize: 13, color: ds.dangerText, background: ds.dangerBg, padding: '8px 10px', borderRadius: 8, width: '100%', boxSizing: 'border-box' }}>
            {error}
          </p>
        ) : null}
        {hasPlan ? (
          <button type="button" disabled={busy} onClick={() => void reactivate()} style={primary}>
            {busy ? 'Reactivando…' : 'Reactivar empresa'}
          </button>
        ) : (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {currentOrg && currentOrg.can_access ? (
              <button type="button" disabled={busy} onClick={() => void reactivate(currentOrg.id)} style={primary}>
                {busy ? 'Reactivando…' : `Cambiarla por ${currentOrg.name}`}
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void reactivate()}
              style={currentOrg && currentOrg.can_access ? secondary : primary}
            >
              {busy ? 'Reactivando…' : `Pagar ${PLAN_COPY.price} y reactivar`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

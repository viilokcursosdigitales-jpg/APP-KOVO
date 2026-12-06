import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { IconCheck, IconPhoto, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { apiFetch, clearApiGetCache, TOKEN_KEY } from '../auth/api';
import { firstAllowedPath } from '../appModules';
import { ds } from '../design-system/ds';
import { BRANDING_UPDATED_EVENT, orgInitials, resizeLogoFile } from '../utils/orgBranding';
import { CountryCurrencyFields } from './OrgCountryFields';
import { BusinessModelPicker } from './BusinessModelPicker';
import { isBusinessModelChoiceComplete, type BusinessModelChoice } from '../businessModels';
import { PLAN_COPY } from '../utils/billing';

type OrgItem = {
  id: number;
  name: string;
  logo_data_url: string | null;
  role: string;
  can_access: boolean;
  status: string | null;
};

type SessionWithToken = { token: string; module_access?: string[] | null; error?: string };

/** Plan de una empresa eliminada que sigue vigente: activa la próxima empresa sin pagar de nuevo. */
type FreeSlot = { id: number; name: string; until: string; cancel_scheduled?: boolean };

type OrganizationsPayload = {
  organizations: OrgItem[];
  current_organization_id: number;
  free_slots?: FreeSlot[];
  new_organization_requires_payment?: boolean;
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

  return { orgs, currentId, freeSlots };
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

const MAX_VISIBLE_ORGS = 3;

/** Fila de empresas bajo el logo del menú lateral (como Whop): pulsar una cambia de empresa; «+» crea otra. */
export function OrgSwitcherStrip() {
  const { orgs, currentId } = useMyOrganizations();
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);

  // Se muestran hasta 3 empresas; el resto, en el cuadro desplegable (como Whop)
  const others = (orgs || []).filter((o) => o.id !== currentId);
  const visible = others.slice(0, MAX_VISIBLE_ORGS);
  const hidden = others.slice(MAX_VISIBLE_ORGS);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (stripRef.current && !stripRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = async (orgId: number) => {
    setBusyId(orgId);
    setError(null);
    const err = await switchTo(orgId);
    if (err) {
      setError(err);
      setBusyId(null);
    }
  };

  const tileBtn: CSSProperties = {
    padding: 0,
    border: 'none',
    background: 'transparent',
    cursor: 'pointer',
    borderRadius: 8,
  };

  return (
    <div style={{ padding: '0 14px 16px' }}>
      <style>{`
        .kovo-org-tile { transition: transform 0.16s ease, box-shadow 0.16s ease, opacity 0.16s ease; }
        .kovo-org-tile:hover, .kovo-org-tile:focus-visible, .kovo-org-tile[data-busy="true"] {
          transform: translateY(-2px) scale(1.08);
          box-shadow: 0 0 0 2px ${ds.bgApp}, 0 0 0 4px ${ds.brand};
          outline: none;
        }
        .kovo-org-tile:active { transform: scale(0.94); }
        .kovo-org-add { transition: transform 0.16s ease, border-color 0.16s ease, color 0.16s ease; }
        .kovo-org-add:hover, .kovo-org-add:focus-visible { transform: translateY(-2px) scale(1.08); border-color: ${ds.brand} !important; color: ${ds.brand} !important; outline: none; }
        .kovo-org-add:active { transform: scale(0.94); }
        .kovo-org-pop-item:hover .kovo-org-tile, .kovo-org-pop-item:focus-visible .kovo-org-tile {
          transform: translateY(-2px) scale(1.06);
          box-shadow: 0 0 0 2px ${ds.bgCard}, 0 0 0 4px ${ds.brand};
        }
        .kovo-org-pop-item:focus-visible { outline: none; }
        @media (prefers-reduced-motion: reduce) {
          .kovo-org-tile, .kovo-org-add { transition: none; }
          .kovo-org-tile:hover, .kovo-org-tile:focus-visible, .kovo-org-tile[data-busy="true"], .kovo-org-add:hover { transform: none; }
        }
      `}</style>
      <div
        ref={stripRef}
        style={{
          position: 'relative',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 6,
          justifyContent: 'center',
        }}
        aria-label="Tus empresas"
      >
        {visible.map((o) => (
          <button
            key={o.id}
            type="button"
            title={o.can_access ? `Cambiar a ${o.name}` : `${o.name} (sin plan activo)`}
            aria-label={`Cambiar a ${o.name}`}
            className="kovo-org-tile"
            data-busy={busyId === o.id ? 'true' : undefined}
            disabled={busyId != null}
            onClick={() => void pick(o.id)}
            style={{ ...tileBtn, opacity: busyId != null && busyId !== o.id ? 0.5 : o.can_access ? 1 : 0.6 }}
          >
            <OrgTile org={o} size={32} />
          </button>
        ))}
        {hidden.length > 0 ? (
          <button
            type="button"
            title="Ver todas tus empresas"
            aria-label={`Ver todas tus empresas (${hidden.length} más)`}
            aria-expanded={open}
            className="kovo-org-tile"
            data-busy={open ? 'true' : undefined}
            onClick={() => setOpen((v) => !v)}
            style={{
              ...tileBtn,
              width: 32,
              height: 32,
              background: ds.bgSubtle,
              border: `1px solid ${ds.borderCard}`,
              color: ds.textSecondary,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            +{hidden.length}
          </button>
        ) : null}
        <button
          type="button"
          title="Crear otra empresa"
          aria-label="Crear otra empresa"
          className="kovo-org-add"
          onClick={() => setCreating(true)}
          style={{
            ...tileBtn,
            width: 32,
            height: 32,
            border: `1px dashed ${ds.textMuted}`,
            color: ds.textSecondary,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <IconPlus size={16} />
        </button>

        {open ? (
          <div
            role="dialog"
            aria-label="Todas tus empresas"
            style={{
              position: 'absolute',
              top: 'calc(100% + 10px)',
              left: -4,
              zIndex: 60,
              width: 300,
              maxHeight: 380,
              overflowY: 'auto',
              background: ds.bgCard,
              border: `1px solid ${ds.borderCard}`,
              borderRadius: 16,
              boxShadow: '0 16px 40px rgba(15, 23, 42, 0.18)',
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
              {(orgs || []).map((o) => {
                const isCurrent = o.id === currentId;
                return (
                  <button
                    key={o.id}
                    type="button"
                    aria-label={isCurrent ? `${o.name} (abierta)` : `Cambiar a ${o.name}`}
                    aria-current={isCurrent ? 'true' : undefined}
                    disabled={busyId != null}
                    onClick={() => {
                      if (isCurrent) setOpen(false);
                      else void pick(o.id);
                    }}
                    className="kovo-org-pop-item"
                    style={{
                      padding: '6px 2px',
                      border: 'none',
                      background: 'transparent',
                      borderRadius: 10,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 6,
                      opacity: o.can_access ? 1 : 0.6,
                      minWidth: 0,
                    }}
                  >
                    <span className="kovo-org-tile" data-busy={isCurrent || busyId === o.id ? 'true' : undefined} style={{ borderRadius: 13, display: 'flex' }}>
                      <OrgTile org={o} size={52} />
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: isCurrent ? 700 : 500,
                        color: ds.textPrimary,
                        maxWidth: '100%',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {o.name}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setCreating(true);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 10,
                border: 'none',
                background: ds.bgSubtle,
                color: ds.textPrimary,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <IconPlus size={16} /> Crear empresa
            </button>
          </div>
        ) : null}
      </div>
      {error ? <p style={{ margin: '8px 0 0', fontSize: 12, color: ds.dangerText, textAlign: 'center' }}>{error}</p> : null}
      {creating ? <CreateOrganizationModal onClose={() => setCreating(false)} /> : null}
    </div>
  );
}

/** Bloque de Configuración: lista de empresas de la cuenta, cambiar entre ellas y crear otra (sirve también en el móvil). */
export function MyOrganizationsSection() {
  const { orgs, currentId, freeSlots } = useMyOrganizations();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<OrgItem | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelingSlot, setCancelingSlot] = useState<number | null>(null);
  // Con una sola empresa no se puede eliminar (la cuenta quedaría sin empresa): se reemplaza por otra.
  const [replacing, setReplacing] = useState<OrgItem | null>(null);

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
        20 USD/mes. Si eliminas una empresa, su plan queda libre y activa la próxima empresa que crees, sin pagar de
        nuevo.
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
            {o.role === 'owner' && (orgs || []).length === 1 ? (
              <button
                type="button"
                title={`Reemplazar ${o.name} por otra empresa`}
                disabled={busyId != null}
                onClick={() => setReplacing(o)}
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
                Reemplazar
              </button>
            ) : null}
            {o.role === 'owner' && (orgs || []).length > 1 ? (
              <button
                type="button"
                title={`Eliminar ${o.name}`}
                aria-label={`Eliminar ${o.name}`}
                disabled={busyId != null}
                onClick={() => setDeleting(o)}
                style={{
                  padding: '7px 10px',
                  borderRadius: 8,
                  border: `1px solid ${ds.borderCard}`,
                  background: ds.bgCard,
                  color: ds.dangerText,
                  display: 'flex',
                  alignItems: 'center',
                  cursor: 'pointer',
                }}
              >
                <IconTrash size={16} />
              </button>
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
              Era de «{s.name}» (eliminada) ·{' '}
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
      {replacing ? <CreateOrganizationModal replaceOrg={replacing} onClose={() => setReplacing(null)} /> : null}
      {deleting ? (
        <DeleteOrganizationModal org={deleting} onClose={() => setDeleting(null)} />
      ) : null}
    </div>
  );
}

/** Ventana para eliminar una empresa: pide el motivo (mínimo 5 caracteres) antes de eliminar. */
function DeleteOrganizationModal({ org, onClose }: { org: OrgItem; onClose: () => void }) {
  const [reason, setReason] = useState('');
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
      setError('Escribe el motivo con al menos 5 caracteres para poder eliminar la empresa.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch(`/api/organizations/${org.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason: reason.trim(), cancel_plan: hasPlan && cancelPlan }),
      });
      const j = (await r.json().catch(() => ({}))) as SessionWithToken & { ok?: boolean };
      if (!r.ok) throw new Error(j.error || 'No se pudo eliminar la empresa');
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
          Eliminar {org.name}
        </h2>
        <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>
          La empresa dejará de aparecer en tu cuenta y se desconectarán sus integraciones.
          {hasPlan && !cancelPlan
            ? ' Su plan queda libre: la próxima empresa que crees se activa con él, sin pagar de nuevo.'
            : ''}
        </p>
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
          aria-label="Motivo para eliminar la empresa"
          placeholder="¿Por qué eliminas esta empresa?"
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
        {error ? (
          <p role="alert" style={{ margin: '-4px 0 0', fontSize: 13, color: ds.dangerText, background: ds.dangerBg, padding: '8px 10px', borderRadius: 8, width: '100%', boxSizing: 'border-box' }}>
            {error}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy}
          style={{
            width: '100%',
            padding: '11px 16px',
            borderRadius: 10,
            border: 'none',
            background: '#dc2626',
            color: '#ffffff',
            fontSize: 14,
            fontWeight: 700,
            cursor: busy ? 'wait' : 'pointer',
          }}
        >
          {busy ? 'Eliminando…' : 'Eliminar empresa'}
        </button>
      </div>
    </div>
  );
}

/** Ventana para crear una empresa nueva con su nombre y su logo. */
export function CreateOrganizationModal({
  onClose,
  replaceOrg = null,
}: {
  onClose: () => void;
  /** Reemplazar empresa: la nueva recibe su plan y la anterior se elimina. */
  replaceOrg?: OrgItem | null;
}) {
  const [replaceReason, setReplaceReason] = useState('');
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
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    apiFetch(`/api/organizations?_=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: OrganizationsPayload | null) => {
        if (!alive || !j) return;
        setRequiresPayment(Boolean(j.new_organization_requires_payment));
        setFreeSlot((j.free_slots || [])[0] || null);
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
      setError(`Escribe por qué reemplazas ${replaceOrg.name} (mínimo 5 caracteres).`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({
          ...(replaceOrg ? { replace_organization_id: replaceOrg.id, replace_reason: replaceReason.trim() } : {}),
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
  if (requiresPayment && !acceptedPayment && !replaceOrg) {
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
              No tienes un plan libre para otra empresa
            </h2>
          </div>
          <p style={{ margin: 0, fontSize: 14, color: ds.textSecondary, lineHeight: 1.5 }}>
            El plan de KOVO es por empresa: cada empresa paga {PLAN_COPY.price}. Para agregar otra empresa debes pagar su
            plan. Si prefieres no pagar más, elimina una de tus empresas: su plan queda libre y activa la nueva.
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
          {replaceOrg ? `Reemplazar ${replaceOrg.name}` : 'Crear empresa'}
        </h2>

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
              <strong>{replaceOrg.name}</strong> se eliminará y su plan pasa a esta empresa nueva: no pagas de nuevo. Se
              desconectan sus integraciones y su equipo pierde el acceso. Sus datos no se borran.
            </div>
            <textarea
              value={replaceReason}
              rows={2}
              maxLength={500}
              aria-label={`Motivo para reemplazar ${replaceOrg.name}`}
              placeholder={`¿Por qué reemplazas ${replaceOrg.name}?`}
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
            Esta empresa se activa con el plan libre de «{freeSlot.name}», que eliminaste. No pagas de nuevo: vigente hasta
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
            La prueba gratis de {PLAN_COPY.trialDays} días es solo para tu primera empresa. Esta empresa se activa al pagar su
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
            background: ds.brand,
            color: ds.textOnBrand,
            fontSize: 14,
            fontWeight: 700,
            cursor: busy ? 'wait' : 'pointer',
          }}
        >
          {busy
            ? replaceOrg
              ? 'Reemplazando…'
              : 'Creando…'
            : replaceOrg
              ? 'Reemplazar empresa'
              : requiresPayment
                ? 'Crear empresa y pagar'
                : 'Crear empresa'}
        </button>
      </div>
    </div>
  );
}

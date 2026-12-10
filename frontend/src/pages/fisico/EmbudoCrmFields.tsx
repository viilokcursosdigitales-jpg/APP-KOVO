import { useEffect, useState, type CSSProperties } from 'react';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { ds } from '../../design-system/ds';
import { toolbarBtn } from '../../whop/whopShared';
import { sendJson } from '../../fisico/data';

/** Estado del Lead (Pancake CRM) en las secciones de «Configurar etapas». */

export type CrmStatus = { id: string; name: string; color?: string | null };
type CrmRun = { at?: string; leads?: number; linked?: number; moved?: number; failed?: number; error?: string };
export type CrmData = {
  hasKey: boolean;
  enabled: boolean;
  toCrm: boolean;
  map: Record<string, string>;
  detect: Record<string, string[]>;
  statuses: CrmStatus[];
  status: CrmRun | null;
  error?: string;
};
type Stage = { key: string; label: string; segment?: string; custom?: boolean; words?: string[] };

export async function fetchCrm(): Promise<CrmData | null> {
  clearApiGetCache('/api/pancake');
  const r = await apiFetch('/api/pancake/crm');
  if (!r.ok) return null;
  const j = (await r.json()) as CrmData;
  return j.hasKey ? j : null;
}

const plain = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Si aún no se ha elegido nada, se propone por nombre: «Oferta» con «Oferta», «Conversación inicial» con «Nuevo». */
export function suggestMap(stages: Stage[], statuses: CrmStatus[]) {
  const map: Record<string, string> = {};
  for (const s of stages) {
    const found = statuses.find((x) => plain(x.name) === plain(s.label)) || (s.key === 'inicio' ? statuses.find((x) => ['nuevo', 'new', 'system.new'].includes(plain(x.name))) : undefined);
    if (found && !Object.values(map).includes(found.id)) map[s.key] = found.id;
  }
  return map;
}

const select: CSSProperties = { padding: '6px 10px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12.5, background: ds.bgCard, color: ds.textPrimary, minWidth: 0 };
const row: CSSProperties = { display: 'grid', gridTemplateColumns: '190px minmax(0,1fr)', gap: 12, alignItems: 'center' };
const name: CSSProperties = { fontSize: 13, fontWeight: 600, color: ds.textPrimary };

function Dot({ color }: { color?: string | null }) {
  return <span aria-hidden style={{ width: 9, height: 9, borderRadius: 999, background: color || ds.brand, flex: '0 0 auto' }} />;
}

/** Qué estados del lead cuentan como cada etapa. */
export function CrmDetectFields({ stages, statuses, value, onChange }: { stages: Stage[]; statuses: CrmStatus[]; value: Record<string, string[]>; onChange: (v: Record<string, string[]>) => void }) {
  const add = (key: string, id: string) => {
    if (!id) return;
    // Un estado solo puede contar en una etapa
    const next = Object.fromEntries(Object.entries(value).map(([k, ids]) => [k, ids.filter((x) => x !== id)]));
    onChange({ ...next, [key]: [...(next[key] || []), id] });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {stages.map((s) => (
        <div key={s.key} style={row}>
          <div style={name}>{s.label}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {(value[s.key] || []).map((id) => {
              const st = statuses.find((x) => x.id === id);
              return (
                <span key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 8px', borderRadius: 999, background: ds.brandBg, color: ds.brand, fontSize: 12, fontWeight: 600 }}>
                  <Dot color={st?.color} />
                  {st?.name || 'Estado que ya no existe'}
                  <button
                    type="button"
                    onClick={() => onChange({ ...value, [s.key]: value[s.key].filter((x) => x !== id) })}
                    aria-label={`Quitar ${st?.name || id}`}
                    style={{ border: 0, background: 'none', cursor: 'pointer', color: ds.brand, padding: 0, fontSize: 14, lineHeight: 1 }}
                  >
                    ×
                  </button>
                </span>
              );
            })}
            <select value="" aria-label={`Agregar estado a ${s.label}`} onChange={(e) => add(s.key, e.target.value)} style={{ ...select, minWidth: 200 }}>
              <option value="">Agregar estado…</option>
              {statuses
                .filter((x) => !(value[s.key] || []).includes(x.id))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Qué estado pone KOVO cuando detecta cada etapa, y el resultado de la última sincronización. */
export function CrmAutoFields({
  stages,
  crm,
  enabled,
  onEnabled,
  value,
  onChange,
}: {
  stages: Stage[];
  crm: CrmData;
  enabled: boolean;
  onEnabled: (v: boolean) => void;
  value: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
}) {
  const [last, setLast] = useState<CrmRun | null>(crm.status);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');
  useEffect(() => setLast(crm.status), [crm.status]);

  const set = (key: string, id: string) => {
    const next = Object.fromEntries(Object.entries(value).filter(([k, v]) => k !== key && v !== id));
    onChange(id ? { ...next, [key]: id } : next);
  };
  const syncNow = async () => {
    setSyncing(true);
    setSyncError('');
    try {
      const r = await sendJson<CrmRun>('/api/pancake/crm/sync', 'POST');
      setLast({ at: new Date().toISOString(), ...r });
    } catch (e) {
      setSyncError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: ds.textPrimary, cursor: 'pointer', marginBottom: 12 }}>
        <input type="checkbox" checked={enabled} onChange={(e) => onEnabled(e.target.checked)} />
        {enabled ? 'Activado' : 'Desactivado'}
      </label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12, opacity: enabled ? 1 : 0.55 }}>
        {stages.map((s) => (
          <div key={s.key} style={{ ...row, gridTemplateColumns: '190px minmax(0,260px)' }}>
            <div style={name}>
              {s.label}
              <div style={{ fontSize: 11, fontWeight: 400, color: ds.textMuted }}>
                {[s.segment === 'mayorista' ? 'Solo mayorista' : s.segment === 'detal' ? 'Solo detal' : '', s.custom && !(s.words || []).length ? 'Agrégale palabras clave para que KOVO la detecte' : '']
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <select value={value[s.key] || ''} aria-label={`Estado del Lead de ${s.label}`} disabled={!enabled} onChange={(e) => set(s.key, e.target.value)} style={select}>
              <option value="">No cambiar el estado</option>
              {crm.statuses.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      {crm.enabled ? (
        <div style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 8, padding: 10, background: ds.bgCard, fontSize: 12, color: ds.textSecondary, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div>KOVO sincroniza solo cada minuto, y al abrir el embudo.</div>
          {last ? (
            <div>
              {last.error ? (
                <span style={{ color: ds.warningText }}>{last.error}</span>
              ) : (
                <>
                  Última sincronización ({last.at ? new Date(last.at).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }) : '—'}): <b>{last.linked ?? 0}</b> de {last.leads ?? 0} prospectos unidos a un chat y{' '}
                  <b>{last.moved ?? 0}</b> movidos en el CRM{last.failed ? ` · ${last.failed} fallos` : ''}.
                </>
              )}
            </div>
          ) : null}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <button type="button" style={{ ...toolbarBtn, padding: '4px 10px', fontSize: 12 }} onClick={() => void syncNow()} disabled={syncing}>
              {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </button>
            {syncError ? <span style={{ color: ds.warningText }}>{syncError}</span> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

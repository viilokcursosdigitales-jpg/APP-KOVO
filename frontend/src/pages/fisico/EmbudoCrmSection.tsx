import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { apiFetch } from '../../auth/api';
import { ds } from '../../design-system/ds';
import { toolbarBtn, small } from '../../whop/whopShared';
import { sendJson } from '../../fisico/data';
import { Notice } from '../../fisico/ui';
import type { StageDef } from './EmbudoStagesEditor';

type CrmStatus = { id: string; name: string; color?: string | null };
type CrmRun = { at?: string; leads?: number; linked?: number; tagged?: number; moved?: number; failed?: number; missing?: string[]; error?: string };
type CrmData = { workspaceId: string; hasKey: boolean; enabled: boolean; toCrm: boolean; map: Record<string, string>; status: CrmRun | null; statuses: CrmStatus[]; error?: string };

const input: CSSProperties = { padding: '6px 10px', borderRadius: 6, border: `1px solid ${ds.borderCard}`, fontSize: 12.5, background: ds.bgCard, color: ds.textPrimary, minWidth: 0 };
const primary: CSSProperties = { ...toolbarBtn, background: ds.brand, color: ds.textOnBrand, borderColor: ds.brand, fontWeight: 600 };
const plain = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Propone el emparejamiento por nombre: «Oferta» con «Oferta», «Conversación inicial» con «Nuevo». */
function suggest(stages: StageDef[], statuses: CrmStatus[]) {
  const map: Record<string, string> = {};
  for (const s of stages) {
    const found = statuses.find((x) => plain(x.name) === plain(s.label)) || (s.key === 'inicio' ? statuses.find((x) => ['nuevo', 'new', 'system.new'].includes(plain(x.name))) : undefined);
    if (found && !Object.values(map).includes(found.id)) map[s.key] = found.id;
  }
  return map;
}

export function EmbudoCrmSection({ stages }: { stages: StageDef[] }) {
  const [data, setData] = useState<CrmData | null>(null);
  const [workspace, setWorkspace] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [toCrm, setToCrm] = useState(true);
  const [map, setMap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const apply = useCallback(
    (d: CrmData) => {
      setData(d);
      setWorkspace(d.workspaceId);
      setEnabled(d.enabled);
      setToCrm(d.toCrm);
      setMap(Object.keys(d.map).length ? d.map : suggest(stages, d.statuses));
      setError(d.error || '');
    },
    // Las etapas solo sirven para proponer el emparejamiento al cargar
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const load = useCallback(async () => {
    try {
      const r = await apiFetch('/api/pancake/crm');
      const j = (await r.json().catch(() => ({}))) as CrmData & { error?: string };
      if (!r.ok) throw new Error(j.error || 'No se pudo leer la configuración del CRM');
      apply(j);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [apply]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const save = (extra: Record<string, unknown> = {}, ok = 'Cambios guardados.') =>
    run('save', async () => {
      const keys = new Set(stages.map((s) => s.key));
      const d = await sendJson<CrmData>('/api/pancake/crm', 'PUT', {
        workspace_id: workspace,
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
        enabled,
        to_crm: toCrm,
        map: Object.fromEntries(Object.entries(map).filter(([k, v]) => v && keys.has(k))),
        ...extra,
      });
      apply(d);
      setApiKey('');
      setMessage(ok);
    });

  const syncNow = () =>
    run('sync', async () => {
      const r = await sendJson<CrmRun>('/api/pancake/crm/sync', 'POST');
      setMessage(`Listo: ${r.linked ?? 0} de ${r.leads ?? 0} prospectos unidos a un chat, ${r.moved ?? 0} movidos en el CRM y ${r.tagged ?? 0} etiquetados.`);
      await load();
    });

  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <div style={small}>Cargando…</div>;

  const connected = data.hasKey && data.statuses.length > 0;
  const setStage = (key: string, id: string) =>
    setMap((m) => {
      const next = Object.fromEntries(Object.entries(m).filter(([k, v]) => k !== key && v !== id));
      return id ? { ...next, [key]: id } : next;
    });
  const last = data.status;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 520 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 600, color: ds.textPrimary }}>
          Espacio de trabajo del CRM
          <input value={workspace} onChange={(e) => setWorkspace(e.target.value)} placeholder="Pega la dirección del CRM o su número de espacio" style={input} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 600, color: ds.textPrimary }}>
          API key del CRM
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={data.hasKey ? 'Guardada. Escribe otra solo si quieres cambiarla' : 'CRM → Configuración → Herramientas → Webhook - API'}
            style={input}
          />
        </label>
        {!connected ? (
          <div>
            <button type="button" style={primary} disabled={Boolean(busy)} onClick={() => void save({ enabled: false }, 'Conectado. Revisa el emparejamiento y activa la sincronización.')}>
              {busy === 'save' ? 'Conectando…' : 'Conectar CRM'}
            </button>
          </div>
        ) : null}
      </div>

      {connected ? (
        <>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginBottom: 4 }}>Qué estado del CRM es cada etapa</div>
            <div style={{ ...small, marginBottom: 10 }}>
              Los chats se unen con los prospectos por el número de teléfono. La etiqueta que se pone en cada etapa es la de «Etiquetas en Pancake automáticamente».
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stages.map((s) => (
                <div key={s.key} style={{ display: 'grid', gridTemplateColumns: '190px minmax(0,260px)', gap: 12, alignItems: 'center' }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>{s.label}</div>
                  <select value={map[s.key] || ''} aria-label={`Estado del CRM para ${s.label}`} onChange={(e) => setStage(s.key, e.target.value)} style={input}>
                    <option value="">Sin estado</option>
                    {data.statuses.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: ds.textPrimary, cursor: 'pointer' }}>
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Sincronizar con el CRM
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: ds.textSecondary, cursor: 'pointer' }}>
              <input type="checkbox" checked={toCrm} disabled={!enabled} onChange={(e) => setToCrm(e.target.checked)} />
              KOVO avanza el estado en el CRM cuando detecta progreso en el chat (nunca lo devuelve)
            </label>
          </div>
          {data.enabled && last ? (
            <div style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 8, padding: 10, fontSize: 12, color: ds.textSecondary }}>
              {last.error ? (
                <span style={{ color: ds.warningText }}>{last.error}</span>
              ) : (
                <>
                  Última sincronización ({last.at ? new Date(last.at).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }) : '—'}): {last.linked ?? 0} de {last.leads ?? 0} prospectos unidos a un chat,{' '}
                  {last.moved ?? 0} movidos en el CRM y {last.tagged ?? 0} etiquetados{last.failed ? ` · ${last.failed} fallos` : ''}.
                </>
              )}
              {last.missing?.length ? <div style={{ color: ds.warningText }}>{`Etiquetas que no existen en Pancake: ${last.missing.join(', ')}`}</div> : null}
            </div>
          ) : null}
        </>
      ) : null}

      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', paddingTop: 12, borderTop: `1px solid ${ds.borderCard}` }}>
        <span role="status" style={{ fontSize: 12, color: ds.successText, marginRight: 'auto' }}>
          {message}
        </span>
        {data.hasKey ? (
          <button
            type="button"
            style={toolbarBtn}
            disabled={Boolean(busy)}
            onClick={() => {
              if (window.confirm('¿Quitar la conexión con el CRM? KOVO borra la API key y deja de sincronizar.')) void save({ remove_key: true }, 'Conexión quitada.');
            }}
          >
            Quitar conexión
          </button>
        ) : null}
        {data.enabled ? (
          <button type="button" style={toolbarBtn} disabled={Boolean(busy)} onClick={() => void syncNow()}>
            {busy === 'sync' ? 'Sincronizando…' : 'Sincronizar ahora'}
          </button>
        ) : null}
        {connected ? (
          <button type="button" style={primary} disabled={Boolean(busy)} onClick={() => void save()}>
            {busy === 'save' ? 'Guardando…' : 'Guardar cambios'}
          </button>
        ) : null}
      </div>
    </div>
  );
}

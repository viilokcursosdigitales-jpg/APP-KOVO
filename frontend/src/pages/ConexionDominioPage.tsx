import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';
import { IconCopy, IconRefresh } from '../design-system/icons';

/**
 * Dominio propio: conecta un subdominio (ej. presentaciones.raizko.com) para que los enlaces de
 * Presentaciones salgan con la marca de la empresa. El DNS se cambia en GoDaddy (o donde esté el dominio).
 */

type DomainRow = {
  id: number;
  domain: string;
  status: 'pending' | 'dns_ok' | 'active' | string;
  last_error: string | null;
  verified_at: string | null;
};
type Info = {
  domain: DomainRow | null;
  cname_target: string | null;
  render_managed: boolean;
  instructions: { is_apex: boolean; record: { type: string; name: string; value: string } | null } | null;
};
type Check = { dns_ok: boolean; dns_found: string[]; https_ok: boolean };

const panel: React.CSSProperties = {
  background: ds.bgCard,
  border: `1px solid ${ds.borderCard}`,
  borderRadius: 14,
  padding: '18px 22px',
  marginBottom: 10,
};
const softBtn: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  padding: '9px 14px',
  borderRadius: 8,
  border: 'none',
  background: ds.bgSubtle,
  color: ds.textPrimary,
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: ds.font,
};
const primaryBtn: React.CSSProperties = { ...softBtn, background: ds.brand, color: ds.textOnBrand };
const input: React.CSSProperties = {
  flex: '1 1 260px',
  padding: '10px 12px',
  borderRadius: 8,
  border: `1px solid ${ds.borderCard}`,
  background: ds.bgCard,
  color: ds.textPrimary,
  fontSize: 14,
  fontFamily: ds.font,
};
const stepNum: React.CSSProperties = {
  width: 26,
  height: 26,
  borderRadius: 999,
  background: ds.brandBg,
  color: ds.brand,
  fontSize: 13,
  fontWeight: 700,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const STATUS: Record<string, { label: string; ok: boolean }> = {
  active: { label: 'Funcionando', ok: true },
  dns_ok: { label: 'DNS listo · falta el certificado', ok: false },
  pending: { label: 'Esperando el cambio de DNS', ok: false },
};

function CopyValue({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <code style={{ fontSize: 13, background: ds.bgSubtle, padding: '3px 8px', borderRadius: 6, overflowWrap: 'anywhere' }}>{value}</code>
      <button
        type="button"
        title="Copiar"
        aria-label={`Copiar ${value}`}
        style={{ ...softBtn, background: 'transparent', padding: 5 }}
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => {
            setDone(true);
            window.setTimeout(() => setDone(false), 1500);
          });
        }}
      >
        {done ? <span style={{ fontSize: 11, color: ds.successText }}>✓</span> : <IconCopy size={13} />}
      </button>
    </span>
  );
}

export default function ConexionDominioPage() {
  const [info, setInfo] = useState<Info | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [check, setCheck] = useState<Check | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = useCallback(async () => {
    clearApiGetCache('/api/dominio-propio');
    const r = await apiFetch('/api/dominio-propio');
    const j = (await r.json().catch(() => null)) as (Info & { error?: string }) | null;
    if (!r.ok || !j) {
      setError(j?.error || 'No se pudo leer el dominio.');
      return;
    }
    setInfo(j);
    if (j.domain) setValue(j.domain.domain);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    setError('');
    setCheck(null);
    try {
      const r = await apiFetch('/api/dominio-propio', { method: 'POST', body: JSON.stringify({ domain: value }) });
      const j = (await r.json().catch(() => null)) as (Info & { error?: string }) | null;
      if (!r.ok || !j) return setError(j?.error || 'No se pudo guardar.');
      setInfo(j);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await apiFetch('/api/dominio-propio/verificar', { method: 'POST' });
      const j = (await r.json().catch(() => null)) as { check?: Check; error?: string } | null;
      if (!r.ok || !j) return setError(j?.error || 'No se pudo comprobar.');
      setCheck(j.check || null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/dominio-propio', { method: 'DELETE' });
      setConfirmRemove(false);
      setCheck(null);
      setValue('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const d = info?.domain || null;
  const rec = info?.instructions?.record || null;
  const st = d ? STATUS[d.status] || STATUS.pending : null;
  const root = d ? d.domain.split('.').slice(-2).join('.') : 'tu dominio';

  return (
    <>
      <div style={panel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <img src="/integraciones/dominio.svg" alt="" width={44} height={44} style={{ borderRadius: 10, border: `1px solid ${ds.borderCard}` }} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary }}>Dominio propio</div>
            <div style={{ fontSize: 13, color: ds.textSecondary, marginTop: 3 }}>
              Para que los enlaces de tus <Link to="/presentaciones" style={{ color: ds.brand }}>Presentaciones</Link> salgan con tu marca, por ejemplo{' '}
              <b>presentaciones.raizko.com/flujo-ventas/</b>.
            </div>
          </div>
          {st ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: st.ok ? ds.successText : ds.warningText }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: 'currentColor' }} />
              {st.label}
            </span>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
          <input
            style={input}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="presentaciones.raizko.com"
            aria-label="Subdominio"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void save();
            }}
          />
          <button type="button" style={{ ...primaryBtn, opacity: busy ? 0.6 : 1 }} disabled={busy || !value.trim()} onClick={() => void save()}>
            {d ? 'Guardar cambio' : 'Conectar dominio'}
          </button>
        </div>
        <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 8 }}>
          Usa un subdominio (presentaciones.tudominio.com): así tu página web principal sigue igual.
        </div>
        {error ? <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{error}</div> : null}
      </div>

      {d ? (
        <div style={panel}>
          <div style={{ fontSize: 15, fontWeight: 600, color: ds.textPrimary, marginBottom: 14 }}>Cómo dejarlo funcionando</div>

          <div style={{ display: 'flex', gap: 12, marginBottom: 18 }}>
            <span style={stepNum}>1</span>
            <div style={{ flex: 1, minWidth: 0, fontSize: 14, color: ds.textPrimary }}>
              Entra a <b>GoDaddy</b> → <b>Mis productos</b> → <b>{root}</b> → <b>DNS</b> → <b>Agregar nuevo registro</b>, y crea este registro:
              {rec ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '8px 14px', marginTop: 12, fontSize: 13, alignItems: 'center' }}>
                  <span style={{ color: ds.textMuted }}>Tipo</span>
                  <span><b>{rec.type}</b></span>
                  <span style={{ color: ds.textMuted }}>Nombre</span>
                  <CopyValue value={rec.name} />
                  <span style={{ color: ds.textMuted }}>Valor</span>
                  {info?.cname_target ? <CopyValue value={info.cname_target} /> : <span style={{ color: ds.warningText }}>Falta configurar la dirección de Kovo en el servidor (RENDER_EXTERNAL_HOSTNAME).</span>}
                  <span style={{ color: ds.textMuted }}>TTL</span>
                  <span>1 hora</span>
                </div>
              ) : null}
              <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 10 }}>
                Si ya existe un registro con el nombre «{rec?.name}», edítalo en lugar de crear otro. El cambio suele tardar de 10 minutos a 1 hora.
              </div>
            </div>
          </div>

          {!info?.render_managed ? (
            <div style={{ display: 'flex', gap: 12, marginBottom: 18 }}>
              <span style={stepNum}>2</span>
              <div style={{ flex: 1, minWidth: 0, fontSize: 14, color: ds.textPrimary }}>
                En <b>Render</b> → servicio de Kovo → <b>Settings</b> → <b>Custom Domains</b> → <b>Add Custom Domain</b>, agrega <CopyValue value={d.domain} />. Render crea el
                certificado HTTPS solo.
                <div style={{ fontSize: 12, color: ds.textMuted, marginTop: 6 }}>
                  Este paso se hace solo una vez por dominio. Si en el servidor se configura <code>RENDER_API_KEY</code>, Kovo lo hará automáticamente.
                </div>
              </div>
            </div>
          ) : null}

          <div style={{ display: 'flex', gap: 12 }}>
            <span style={stepNum}>{info?.render_managed ? 2 : 3}</span>
            <div style={{ flex: 1, minWidth: 0, fontSize: 14, color: ds.textPrimary }}>
              Cuando hayas guardado el registro, pulsa <b>Comprobar</b>.
              <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" style={{ ...primaryBtn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void verify()}>
                  <IconRefresh size={14} /> {busy ? 'Comprobando…' : 'Comprobar'}
                </button>
                {confirmRemove ? (
                  <>
                    <span style={{ fontSize: 13, color: ds.textSecondary }}>¿Quitar el dominio? Los enlaces volverán a usar la dirección de Kovo.</span>
                    <button type="button" style={{ ...softBtn, background: ds.dangerBg, color: ds.dangerText }} onClick={() => void remove()}>
                      Sí, quitar
                    </button>
                    <button type="button" style={softBtn} onClick={() => setConfirmRemove(false)}>
                      No
                    </button>
                  </>
                ) : (
                  <button type="button" style={{ ...softBtn, background: 'transparent' }} onClick={() => setConfirmRemove(true)}>
                    Quitar dominio
                  </button>
                )}
              </div>
              {check ? (
                <div style={{ marginTop: 14, display: 'grid', gap: 6, fontSize: 13 }}>
                  <div style={{ color: check.dns_ok ? ds.successText : ds.warningText }}>
                    {check.dns_ok ? '✓ El DNS ya apunta a Kovo.' : `✗ El DNS todavía no apunta a Kovo${check.dns_found.length ? ` (ahora apunta a ${check.dns_found.join(', ')})` : ''}.`}
                  </div>
                  <div style={{ color: check.https_ok ? ds.successText : ds.warningText }}>
                    {check.https_ok
                      ? `✓ https://${d.domain} responde con certificado seguro. ¡Listo!`
                      : check.dns_ok
                        ? '✗ Aún no responde con HTTPS. Si ya hiciste el paso de Render, espera unos minutos y vuelve a comprobar.'
                        : '✗ Aún no responde con HTTPS.'}
                  </div>
                </div>
              ) : null}
              {d.last_error ? <div style={{ marginTop: 10, fontSize: 12, color: ds.warningText }}>{d.last_error}</div> : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../auth/api';
import { ds } from '../design-system/ds';

/**
 * Google Drive: la empresa conecta su Drive y KOVO guarda ahí los archivos pesados (videos, PDFs…)
 * en una carpeta «KOVO». Permiso mínimo (drive.file): KOVO no ve el resto del Drive.
 */

type Status = { configured: boolean; connected: boolean; email: string | null; status: string | null; last_error: string | null };
type DriveFile = { id: string; name: string; mimeType: string; size?: string; webViewLink?: string; createdTime?: string };

const panel: React.CSSProperties = { background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: '18px 22px', marginBottom: 10 };
const softBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 8, border: 'none',
  background: ds.bgSubtle, color: ds.textPrimary, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: ds.font,
};
const primaryBtn: React.CSSProperties = { ...softBtn, background: ds.brand, color: ds.textOnBrand };

const fmtSize = (n?: string) => {
  const v = Number(n);
  if (!v) return '';
  return v >= 1048576 ? `${(v / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(v / 1024))} KB`;
};

export default function ConexionDrivePage() {
  const [params, setParams] = useSearchParams();
  const [st, setSt] = useState<Status | null>(null);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [folderUrl, setFolderUrl] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const pick = useRef<HTMLInputElement>(null);

  const loadFiles = useCallback(async () => {
    const r = await apiFetch('/api/drive/files', { cache: 'no-store' });
    const j = (await r.json().catch(() => null)) as { files?: DriveFile[]; folder_url?: string; error?: string } | null;
    if (!r.ok) {
      setError(j?.error || 'No se pudo leer la carpeta de Drive.');
      return;
    }
    setFiles(j?.files || []);
    setFolderUrl(j?.folder_url || '');
  }, []);

  const load = useCallback(async () => {
    clearApiGetCache('/api/drive');
    const r = await apiFetch('/api/drive/status', { cache: 'no-store' });
    const j = (await r.json().catch(() => null)) as (Status & { error?: string }) | null;
    if (!r.ok || !j) {
      setError(j?.error || 'No se pudo leer el estado de Drive.');
      return;
    }
    setSt(j);
    if (j.connected && j.status === 'connected') await loadFiles();
  }, [loadFiles]);

  useEffect(() => {
    const d = params.get('drive');
    if (d === 'conectado') setNotice('Google Drive conectado. Ya puedes subir archivos.');
    if (d === 'error') setError(params.get('drive_msg') || 'No se pudo conectar Drive.');
    if (d) setParams({}, { replace: true });
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await apiFetch('/api/drive/connect', { method: 'POST' });
      const j = (await r.json().catch(() => null)) as { authUrl?: string; error?: string } | null;
      if (!r.ok || !j?.authUrl) throw new Error(j?.error || 'No se pudo iniciar la conexión.');
      window.location.href = j.authUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo iniciar la conexión.');
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    await apiFetch('/api/drive/connection', { method: 'DELETE' });
    setConfirmOff(false);
    setFiles([]);
    setNotice('Drive desconectado. Tus archivos siguen en tu Drive.');
    setBusy(false);
    await load();
  };

  const upload = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      for (const file of Array.from(list)) {
        const r = await apiFetch('/api/drive/upload-session', {
          method: 'POST',
          body: JSON.stringify({ name: file.name, size: file.size, mime: file.type || 'application/octet-stream' }),
        });
        const j = (await r.json().catch(() => null)) as { uploadUrl?: string; error?: string } | null;
        if (!r.ok || !j?.uploadUrl) throw new Error(j?.error || 'No se pudo preparar la subida.');
        // Subida directa a Google, con avance.
        await new Promise<void>((resolve, reject) => {
          const x = new XMLHttpRequest();
          x.open('PUT', j.uploadUrl as string);
          x.upload.onprogress = (ev) => ev.lengthComputable && setProgress(Math.round((ev.loaded / ev.total) * 100));
          x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`Google rechazó el archivo (HTTP ${x.status}).`)));
          x.onerror = () => reject(new Error('Se cortó la subida. Revisa tu conexión e inténtalo de nuevo.'));
          x.send(file);
        });
        setProgress(null);
      }
      setNotice('Listo: el archivo ya está en tu Drive.');
      await loadFiles();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir el archivo.');
    } finally {
      setProgress(null);
      setBusy(false);
      if (pick.current) pick.current.value = '';
    }
  };

  const ok = st?.connected && st.status === 'connected';

  return (
    <div style={{ maxWidth: 860 }}>
      <div style={{ ...panel, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <img src="/integraciones/drive.svg" alt="" width={44} height={44} style={{ borderRadius: 10, border: `1px solid ${ds.borderCard}` }} />
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: ds.textPrimary }}>Google Drive</div>
          <div style={{ fontSize: 13, color: ds.textSecondary }}>Guarda tus videos y archivos pesados en tu Drive, sin límite de 4 MB.</div>
        </div>
        <Link to="/integraciones" style={{ ...softBtn, textDecoration: 'none' }}>Volver a Integraciones</Link>
      </div>

      {error ? <div style={{ ...panel, background: ds.dangerBg, color: ds.dangerText, fontSize: 13 }}>{error}</div> : null}
      {notice ? <div style={{ ...panel, background: ds.infoBg, color: ds.infoText, fontSize: 13 }}>{notice}</div> : null}

      {st && !st.configured ? (
        <div style={{ ...panel, fontSize: 13, color: ds.textSecondary }}>
          Falta configurar Google en el servidor (variables <code>GOOGLE_DRIVE_CLIENT_ID</code> y <code>GOOGLE_DRIVE_CLIENT_SECRET</code>). Cuando estén, aquí aparecerá el botón para conectar.
        </div>
      ) : null}

      {st && st.configured && !ok ? (
        <div style={panel}>
          <div style={{ fontSize: 14, color: ds.textPrimary, marginBottom: 8 }}>
            {st.connected ? 'Google cerró el permiso. Vuelve a conectar para seguir guardando archivos.' : 'Conecta tu cuenta de Google y KOVO creará una carpeta «KOVO» en tu Drive.'}
          </div>
          <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 13, color: ds.textSecondary, lineHeight: 1.6 }}>
            <li>KOVO solo ve y toca lo que él mismo guarda en la carpeta «KOVO». El resto de tu Drive no lo puede leer.</li>
            <li>Puedes quitar el permiso cuando quieras, aquí o en tu cuenta de Google.</li>
          </ul>
          <button type="button" style={primaryBtn} disabled={busy} onClick={() => void connect()}>
            {busy ? 'Abriendo Google…' : st.connected ? 'Volver a conectar' : 'Conectar Google Drive'}
          </button>
        </div>
      ) : null}

      {ok ? (
        <>
          <div style={{ ...panel, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220, fontSize: 13, color: ds.textSecondary }}>
              <strong style={{ color: ds.textPrimary }}>Drive conectado</strong>
              {st?.email ? ` · ${st.email}` : ''}
              {folderUrl ? (<> · <a href={folderUrl} target="_blank" rel="noreferrer" style={{ color: ds.brand }}>Abrir carpeta «KOVO»</a></>) : null}
            </div>
            <input ref={pick} type="file" multiple style={{ display: 'none' }} onChange={(e) => void upload(e.target.files)} />
            <button type="button" style={primaryBtn} disabled={busy} onClick={() => pick.current?.click()}>
              {progress !== null ? `Subiendo… ${progress} %` : busy ? 'Un momento…' : 'Subir archivo a Drive'}
            </button>
            {confirmOff ? (
              <>
                <span style={{ fontSize: 13, color: ds.textSecondary }}>¿Desconectar? Tus archivos siguen en Drive.</span>
                <button type="button" style={{ ...softBtn, color: ds.dangerText }} disabled={busy} onClick={() => void disconnect()}>Sí, desconectar</button>
                <button type="button" style={softBtn} onClick={() => setConfirmOff(false)}>Cancelar</button>
              </>
            ) : (
              <button type="button" style={{ ...softBtn, color: ds.dangerText }} onClick={() => setConfirmOff(true)}>Desconectar</button>
            )}
          </div>

          <div style={panel}>
            <div style={{ fontSize: 14, fontWeight: 700, color: ds.textPrimary, marginBottom: 8 }}>Archivos en tu carpeta «KOVO»</div>
            {files.length === 0 ? (
              <div style={{ fontSize: 13, color: ds.textSecondary }}>Todavía no hay archivos. Sube el primero con el botón de arriba.</div>
            ) : (
              files.map((f) => (
                <div key={f.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: `1px solid ${ds.borderCard}`, fontSize: 13 }}>
                  <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: ds.textPrimary }}>{f.name}</div>
                  <div style={{ color: ds.textSecondary }}>{fmtSize(f.size)}</div>
                  {f.webViewLink ? <a href={f.webViewLink} target="_blank" rel="noreferrer" style={{ color: ds.brand, fontWeight: 600 }}>Abrir</a> : null}
                </div>
              ))
            )}
            <div style={{ fontSize: 12, color: ds.textSecondary, marginTop: 10 }}>
              Para compartir un archivo con un cliente, ábrelo en Drive y elige «Compartir → Cualquier persona con el enlace».
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

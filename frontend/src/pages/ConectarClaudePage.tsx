/** Pantalla de permiso: a la que llega la persona cuando toca «Conectar» el conector de KOVO desde Claude. */
import { useEffect, useState, type CSSProperties } from 'react';
import { useParams } from 'react-router-dom';
import { apiFetch } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';

type Empresa = { id: number; name: string };

const btn: CSSProperties = { flex: 1, padding: '11px 14px', borderRadius: 10, border: `1px solid ${ds.borderCard}`, background: ds.bgSubtle, color: ds.textPrimary, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: ds.font };

export default function ConectarClaudePage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [empresas, setEmpresas] = useState<Empresa[] | null>(null);
  const [elegida, setElegida] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const r = await apiFetch(`/api/claude-conector/solicitudes/${encodeURIComponent(id)}`, { cache: 'no-store' });
        const j = (await r.json()) as { empresas?: Empresa[]; error?: string };
        if (off) return;
        if (!r.ok) return setError(j.error || 'No se pudo abrir la solicitud');
        setEmpresas(j.empresas || []);
        if (j.empresas?.length === 1) setElegida(j.empresas[0].id);
      } catch {
        if (!off) setError('No hay conexión con KOVO. Revisa tu internet e intenta otra vez.');
      }
    })();
    return () => {
      off = true;
    };
  }, [id]);

  const responder = async (permitir: boolean) => {
    setBusy(true);
    setError('');
    try {
      const r = await apiFetch(`/api/claude-conector/solicitudes/${encodeURIComponent(id)}/responder`, {
        method: 'POST',
        body: JSON.stringify({ permitir, organization_id: elegida }),
      });
      const j = (await r.json()) as { redirect?: string; error?: string };
      if (!r.ok || !j.redirect) {
        setError(j.error || 'No se pudo completar la conexión');
        setBusy(false);
        return;
      }
      window.location.assign(j.redirect);
    } catch {
      setError('No hay conexión con KOVO. Revisa tu internet e intenta otra vez.');
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: '#081134', fontFamily: ds.font }}>
      <div style={{ width: 'min(440px, 100%)', background: ds.bgCard, borderRadius: 18, padding: 26, display: 'grid', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <img src="/integraciones/claude.svg" alt="Claude" width={52} height={52} style={{ borderRadius: 14 }} />
          <span aria-hidden style={{ color: ds.textMuted, fontSize: 20 }}>⇄</span>
          <img src="/brand/kovo-icon-512.png" alt="KOVO" width={52} height={52} />
        </div>
        <div style={{ textAlign: 'center' }}>
          <h1 style={{ margin: 0, fontSize: 19, color: ds.textPrimary }}>Conectar Claude con KOVO</h1>
          {user?.email ? <p style={{ margin: '6px 0 0', fontSize: 13, color: ds.textSecondary }}>Entraste como {user.email}</p> : null}
        </div>

        {error ? <div role="alert" style={{ fontSize: 13, color: ds.dangerText, textAlign: 'center' }}>{error}</div> : null}
        {empresas === null && !error ? <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, textAlign: 'center' }}>Cargando…</p> : null}

        {empresas?.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, textAlign: 'center', lineHeight: 1.5 }}>
            No tienes ninguna empresa de servicios con plan activo donde seas dueño o administrador. El Motor creativo funciona con ese tipo de empresa.
          </p>
        ) : null}

        {empresas?.length ? (
          <>
            <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 600, color: ds.textSecondary }}>
              ¿A qué empresa le das acceso?
              <select value={elegida} onChange={(e) => setElegida(Number(e.target.value))} style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${ds.borderCard}`, background: ds.bgCard, color: ds.textPrimary, fontSize: 14, fontFamily: ds.font }}>
                <option value={0}>Elige una empresa</option>
                {empresas.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            </label>
            <div style={{ fontSize: 13, color: ds.textPrimary, lineHeight: 1.6, background: ds.bgSubtle, borderRadius: 12, padding: 14 }}>
              Claude va a poder leer el Motor creativo y los resultados de marketing de esa empresa, y guardar ángulos, referencias y guiones.
              <br />
              No va a poder borrar nada, ver Finanzas ni entrar a tus otras empresas.
            </div>
          </>
        ) : null}

        {empresas !== null ? (
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" style={btn} disabled={busy} onClick={() => void responder(false)}>Cancelar</button>
            {empresas.length ? (
              <button type="button" style={{ ...btn, background: ds.brand, borderColor: ds.brand, color: ds.textOnBrand, opacity: elegida ? 1 : 0.55 }} disabled={busy || !elegida} onClick={() => void responder(true)}>
                Permitir
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

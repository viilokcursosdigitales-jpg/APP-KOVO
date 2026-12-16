/** Integraciones → Claude: cómo conectar tu Claude a esta empresa y qué conexiones hay. */
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../auth/api';
import { Page } from '../control/ui';
import { ds } from '../design-system/ds';
import { buttonSt } from '../fisico/format';
import { Notice } from '../fisico/ui';
import { useCanEdit } from '../marketing/useCanEdit';

type Conexion = { id: number; persona: string; created_at: string; last_used_at: string | null };
type Datos = { url: string; conexiones: Conexion[] };

const card: CSSProperties = { background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 20 };
const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer' };
const num: CSSProperties = { width: 26, height: 26, borderRadius: 999, background: ds.brandBg, color: ds.brand, display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700, flexShrink: 0 };
const step: CSSProperties = { display: 'flex', gap: 12, alignItems: 'center', fontSize: 14, color: ds.textPrimary };
const fecha = (v: string) => new Date(v).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });

async function read(): Promise<Datos> {
  const r = await apiFetch(`/api/claude-conector/conexiones?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('No se pudieron leer las conexiones');
  return (await r.json()) as Datos;
}

export default function ConexionClaudePage() {
  const canEdit = useCanEdit();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmar, setConfirmar] = useState<number | null>(null);

  const load = useCallback(
    () =>
      read()
        .then(setDatos)
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    let off = false;
    read()
      .then((d) => !off && setDatos(d))
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, []);

  const desconectar = async (id: number) => {
    setError('');
    const r = await apiFetch(`/api/claude-conector/conexiones/${id}`, { method: 'DELETE' });
    if (!r.ok) setError(((await r.json().catch(() => ({}))) as { error?: string }).error || 'No se pudo desconectar');
    setConfirmar(null);
    void load();
  };

  const url = datos?.url || '';
  const conectado = Boolean(datos?.conexiones.length);
  return (
    <Page>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div style={{ ...card, display: 'grid', gap: 18 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
          <img src="/integraciones/claude.svg" alt="" width={52} height={52} style={{ borderRadius: 12 }} />
          <div style={{ flex: '1 1 240px' }}>
            <div style={{ fontSize: 17, fontWeight: 700, color: ds.textPrimary }}>Claude</div>
            <div style={{ fontSize: 13, color: ds.textSecondary, marginTop: 2 }}>Conecta tu Claude a esta empresa para que trabaje tu Motor creativo.</div>
          </div>
          <span style={{ fontSize: 13, fontWeight: 600, color: conectado ? ds.successText : ds.warningText }}>{datos ? (conectado ? 'Conectado' : 'Sin conectar') : 'Cargando…'}</span>
        </div>
        <div style={step}>
          <span style={num}>1</span>Copia la dirección de KOVO
        </div>
        <div style={{ display: 'flex', gap: 8, marginLeft: 38, flexWrap: 'wrap' }}>
          <code style={{ flex: '1 1 220px', background: ds.bgSubtle, borderRadius: 10, padding: '10px 12px', fontSize: 13, color: ds.textPrimary, wordBreak: 'break-all' }}>{url || '…'}</code>
          <button
            type="button"
            style={soft}
            onClick={() => {
              if (!url) return;
              void navigator.clipboard.writeText(url).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              });
            }}
          >
            {copied ? 'Copiada' : 'Copiar'}
          </button>
        </div>
        <div style={step}>
          <span style={num}>2</span>
          <span>
            En{' '}
            <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener noreferrer" style={{ color: ds.brand, fontWeight: 600 }}>
              Claude: Configuración → Conectores
            </a>
            , toca «Agregar conector personalizado», ponle de nombre KOVO y pega la dirección.
          </span>
        </div>
        <div style={step}>
          <span style={num}>3</span>Toca «Conectar», inicia sesión en KOVO, elige tu empresa y toca «Permitir».
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
          <div style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 12, padding: 14, fontSize: 13, color: ds.textPrimary, lineHeight: 1.7 }}>
            <b style={{ color: ds.successText }}>Claude puede</b>
            <div>Leer tu Motor creativo y tus resultados de marketing</div>
            <div>Guardar servicios, ángulos y referencias</div>
            <div>Crear guiones en Producción creativa</div>
          </div>
          <div style={{ border: `1px solid ${ds.borderCard}`, borderRadius: 12, padding: 14, fontSize: 13, color: ds.textPrimary, lineHeight: 1.7 }}>
            <b style={{ color: ds.dangerText }}>Claude no puede</b>
            <div>Borrar nada</div>
            <div>Tocar Finanzas ni ver otras empresas</div>
            <div>Aprobar por ti, publicar ni activar anuncios</div>
          </div>
        </div>
      </div>

      {conectado ? (
        <div style={{ ...card, display: 'grid', gap: 10 }}>
          <b style={{ fontSize: 14, color: ds.textPrimary }}>Conexiones de esta empresa</b>
          {datos!.conexiones.map((c) => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', borderTop: `1px solid ${ds.borderCard}`, paddingTop: 10 }}>
              <div style={{ flex: '1 1 220px' }}>
                <div style={{ fontSize: 14, color: ds.textPrimary, fontWeight: 600 }}>{c.persona}</div>
                <div style={{ fontSize: 12, color: ds.textSecondary }}>
                  Conectado el {fecha(c.created_at)}
                  {c.last_used_at ? ` · último uso el ${fecha(c.last_used_at)}` : ''}
                </div>
              </div>
              {canEdit ? (
                confirmar === c.id ? (
                  <>
                    <button type="button" style={{ ...soft, color: ds.dangerText }} onClick={() => void desconectar(c.id)}>Sí, desconectar</button>
                    <button type="button" style={soft} onClick={() => setConfirmar(null)}>Cancelar</button>
                  </>
                ) : (
                  <button type="button" style={soft} onClick={() => setConfirmar(c.id)}>Desconectar</button>
                )
              ) : null}
            </div>
          ))}
          <div>
            <Link to="/marketing/servicios/motor" style={{ color: ds.brand, fontSize: 13, fontWeight: 600 }}>Ir al Motor creativo →</Link>
          </div>
        </div>
      ) : null}
    </Page>
  );
}

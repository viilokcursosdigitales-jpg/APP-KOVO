/** Recuadro de la ficha para crear una imagen o un video con KIE.ai. */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { IconPhotoPlus } from '@tabler/icons-react';
import { getJson } from '../control/api';
import { sendJson } from '../fisico/data';
import { usd } from './ia';
import { precioKie, type EstadoKie, type TrabajoKie } from './kie';
import { area, input } from './shared';

const boton: CSSProperties = { fontFamily: 'inherit', fontWeight: 700, fontSize: 13, borderRadius: 10, padding: '9px 13px', border: 0, background: '#22d3ee', color: '#081134', cursor: 'pointer', display: 'inline-block', textDecoration: 'none' };
const etiqueta: CSSProperties = { display: 'grid', gap: 5, fontSize: 12, fontWeight: 600, color: '#cdd6f4' };
const campo: CSSProperties = { ...input, background: '#fff', color: '#0b1324' };
const nota: CSSProperties = { color: '#cdd6f4', fontSize: 11.5, lineHeight: 1.45 };
const pendiente = (t: TrabajoKie) => t.estado === 'creando' || t.estado === 'guardando';

export function GenerarMedia({ id, onImagen }: { id: number; onImagen: () => Promise<void> }) {
  const [conLlave, setConLlave] = useState<boolean | null>(null);
  const [tipo, setTipo] = useState<'imagen' | 'video'>('imagen');
  const [prompt, setPrompt] = useState('');
  const [formato, setFormato] = useState('9:16');
  const [duracion, setDuracion] = useState(5);
  const [sonido, setSonido] = useState(false);
  const [trabajos, setTrabajos] = useState<TrabajoKie[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const enCurso = useRef(new Set<number>());
  const avisar = useRef(onImagen);
  useEffect(() => {
    avisar.current = onImagen;
  });

  const leer = useCallback(async () => {
    const lista = await getJson<TrabajoKie[]>(`/api/kie/trabajos?pieza=${id}&t=${Date.now()}`, 'No se pudo leer el avance');
    const terminoImagen = lista.some((t) => t.tipo === 'imagen' && t.estado === 'listo' && enCurso.current.has(t.id));
    enCurso.current = new Set(lista.filter(pendiente).map((t) => t.id));
    setTrabajos(lista);
    if (terminoImagen) await avisar.current();
  }, [id]);

  useEffect(() => {
    getJson<EstadoKie>('/api/kie', 'No se pudo leer KIE.ai').then(
      (r) => {
        setConLlave(r.conectada);
        if (r.conectada) void leer().catch(() => {});
      },
      () => setConLlave(false),
    );
  }, [leer]);

  const hayPendientes = trabajos.some(pendiente);
  useEffect(() => {
    if (!hayPendientes) return;
    const t = setInterval(() => void leer().catch(() => {}), 8000);
    return () => clearInterval(t);
  }, [hayPendientes, leer]);

  const crear = async () => {
    setError('');
    setBusy(true);
    try {
      await sendJson('/api/kie/crear', 'POST', { id, tipo, prompt, formato, duracion, sonido });
      await leer();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pestaña = (v: 'imagen' | 'video', texto: string) => (
    <button type="button" aria-pressed={tipo === v} onClick={() => setTipo(v)} style={{ fontFamily: 'inherit', fontSize: 12, fontWeight: 700, borderRadius: 999, padding: '6px 12px', border: '1px solid rgba(255,255,255,.35)', background: tipo === v ? '#fff' : 'transparent', color: tipo === v ? '#081134' : '#fff', cursor: 'pointer' }}>
      {texto}
    </button>
  );

  return (
    <div style={{ borderRadius: 16, padding: 14, margin: '10px 0', background: 'linear-gradient(135deg,#081134,#1b2a6b)', color: '#fff', display: 'grid', gap: 10 }}>
      <b style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
        <IconPhotoPlus size={16} aria-hidden /> Crear imagen o video
      </b>
      <div style={{ display: 'flex', gap: 6 }}>
        {pestaña('imagen', 'Imagen')}
        {pestaña('video', 'Video')}
      </div>
      {conLlave === false ? (
        <>
          <div>
            <Link to="/conexion-kie" style={boton}>Conectar KIE.ai</Link>
          </div>
          <div style={nota}>Conecta una vez la llave de KIE.ai de tu empresa y las imágenes y videos se crean aquí mismo.</div>
        </>
      ) : (
        <>
          <label style={etiqueta}>
            {tipo === 'imagen' ? '¿Qué quieres ver?' : '¿Qué debe pasar en el video?'}
            <textarea style={{ ...area, minHeight: 70, background: '#fff', color: '#0b1324' }} value={prompt} maxLength={2500} onChange={(e) => setPrompt(e.target.value)} />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
            <label style={etiqueta}>
              Formato
              <select style={campo} value={formato} onChange={(e) => setFormato(e.target.value)}>
                <option value="9:16">Vertical 9:16</option>
                <option value="1:1">Cuadrado 1:1</option>
                <option value="16:9">Horizontal 16:9</option>
              </select>
            </label>
            {tipo === 'video' ? (
              <>
                <label style={etiqueta}>
                  Duración
                  <select style={campo} value={duracion} onChange={(e) => setDuracion(Number(e.target.value))}>
                    <option value={5}>5 segundos</option>
                    <option value={10}>10 segundos</option>
                  </select>
                </label>
                <label style={etiqueta}>
                  Sonido
                  <select style={campo} value={sonido ? 'si' : 'no'} onChange={(e) => setSonido(e.target.value === 'si')}>
                    <option value="no">Sin audio</option>
                    <option value="si">Con audio</option>
                  </select>
                </label>
              </>
            ) : null}
          </div>
          <div>
            <button type="button" style={boton} disabled={busy || !conLlave || !prompt.trim()} onClick={() => void crear()}>
              {busy ? 'Enviando…' : `Crear ${tipo} · aprox. ${usd(Math.round(precioKie(tipo, duracion, sonido) * 100) / 100)}`}
            </button>
          </div>
          {error ? <div role="alert" style={{ fontSize: 12.5 }}>{error}</div> : null}
          {trabajos.map((t) => (
            <div key={t.id} style={{ fontSize: 12.5, background: 'rgba(255,255,255,.1)', borderRadius: 10, padding: '8px 10px', display: 'grid', gap: 6 }}>
              <span>
                {t.tipo === 'imagen' ? 'Imagen' : 'Video'} · {pendiente(t) ? 'creando… puede tardar unos minutos' : t.estado === 'fallo' ? `no salió: ${t.error}` : 'listo'}
              </span>
              {t.estado === 'listo' && t.tipo === 'video' ? <video src={t.url} controls style={{ maxWidth: '100%', maxHeight: 280, borderRadius: 8 }} /> : null}
              {t.estado === 'listo' && t.error ? <span>{t.error}</span> : null}
              {t.estado === 'listo' && (t.tipo === 'video' || t.error) ? (
                <a href={t.url} target="_blank" rel="noreferrer" style={{ color: '#22d3ee', fontWeight: 700 }}>Descargar</a>
              ) : null}
            </div>
          ))}
          <div style={nota}>La imagen queda en la tarjeta. El video lo borra KIE.ai a los 14 días: descárgalo antes. No subas datos de clientes sin su permiso.</div>
        </>
      )}
    </div>
  );
}

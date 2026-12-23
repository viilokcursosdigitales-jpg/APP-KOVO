/** Recuadro de la ficha para crear o cambiar el texto de una pieza: con la llave de Anthropic de la empresa. */
import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { IconSparkles } from '@tabler/icons-react';
import { getJson } from '../control/api';
import type { EstadoIa } from './ia';
import { area } from './shared';

const ATAJOS = ['Más corto', 'Otro gancho', 'Más directo', 'Añade el texto de la publicación'];
const chip: CSSProperties = { fontFamily: 'inherit', fontSize: 11.5, color: '#fff', background: 'transparent', border: '1px solid rgba(255,255,255,.35)', borderRadius: 999, padding: '5px 10px', cursor: 'pointer' };
const nota: CSSProperties = { color: '#cdd6f4', fontSize: 11.5, lineHeight: 1.45 };

const accion: CSSProperties = { fontFamily: 'inherit', fontWeight: 700, fontSize: 13, borderRadius: 10, padding: '9px 13px', border: 0, background: '#22d3ee', color: '#081134', cursor: 'pointer' };

export function GenerarTexto({ titulo, notas, onGenerar }: { titulo: string; notas: string; onGenerar: (prompt: string) => Promise<void> }) {
  const [conLlave, setConLlave] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    getJson<EstadoIa>('/api/ia', 'No se pudo leer la conexión').then((r) => setConLlave(r.conectada), () => setConLlave(false));
  }, []);

  const generar = async () => {
    // Sin escribir nada se usa la idea que ya tiene la tarjeta.
    const pedido = prompt.trim() || notas.trim() || titulo;
    setMsg('');
    setBusy(true);
    try {
      await onGenerar(pedido);
      setPrompt('');
      setMsg('Listo. El texto nuevo está abajo, en «Guion o texto».');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ borderRadius: 16, padding: 14, margin: '10px 0', background: 'linear-gradient(135deg,#081134,#1b2a6b)', color: '#fff', display: 'grid', gap: 10 }}>
      <b style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
        <IconSparkles size={16} aria-hidden /> Generar con IA
      </b>
      <label style={{ display: 'grid', gap: 5, fontSize: 12, fontWeight: 600, color: '#cdd6f4' }}>
        ¿Qué quieres crear o cambiar?
        <textarea style={{ ...area, minHeight: 70, background: '#fff', color: '#0b1324' }} value={prompt} placeholder={notas || titulo} onChange={(e) => setPrompt(e.target.value)} />
      </label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {ATAJOS.map((a) => (
          <button key={a} type="button" style={chip} onClick={() => setPrompt((p) => (p.trim() ? `${p.trim()}. ${a}` : a))}>
            {a}
          </button>
        ))}
      </div>
      <div>
        {conLlave ? (
          <button type="button" disabled={busy} onClick={() => void generar()} style={accion}>
            {busy ? 'Escribiendo… puede tardar un minuto' : 'Generar texto'}
          </button>
        ) : (
          <Link to="/conexion-claude-api" style={{ ...accion, display: 'inline-block', textDecoration: 'none' }}>
            Conectar Claude para generar
          </Link>
        )}
      </div>
      {msg ? <div role="status" style={{ ...nota, fontSize: 12.5, color: '#fff' }}>{msg}</div> : null}
      <div style={nota}>
        {conLlave
          ? 'Usa tu ADN de marca y tu llave de Anthropic, y cuenta para tu tope mensual. La versión nueva se añade debajo y no borra la anterior. No genera imágenes ni videos.'
          : 'El texto se genera aquí mismo. Solo falta conectar una vez la llave de Anthropic de tu empresa.'}
      </div>
    </div>
  );
}

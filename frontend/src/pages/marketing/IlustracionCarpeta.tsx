/** Dibujos decorativos de las carpetas del Inicio: cada uno muestra algo propio del tema (perfil de marca, embudo, chat, página, vídeo). */
import type { ReactNode } from 'react';
import { autoPosicion, NODO_H, NODO_W, type Paso } from '../../marketing/agentes';
import { TIPO_LOOK } from './agentesEstilos';

const sombra = 'drop-shadow(0 2px 3px rgba(8,17,52,.15))';

function Fondo({ id, color, children }: { id: string; color: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 240 112" width="100%" height="112" preserveAspectRatio="xMidYMid slice" aria-hidden style={{ display: 'block' }}>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity=".05" />
        </linearGradient>
        <pattern id={`${id}p`} width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1" fill={color} opacity=".25" />
        </pattern>
      </defs>
      <rect width="240" height="112" fill={`url(#${id}g)`} />
      <rect width="240" height="112" fill={`url(#${id}p)`} />
      {children}
    </svg>
  );
}

const linea = (x: number, y: number, w: number, c = '#c9cfdf') => <rect x={x} y={y} width={w} height="4" rx="2" fill={c} />;

function Generica({ color }: { color: string }) {
  return (
    <Fondo id="gn" color={color}>
      <g style={{ filter: sombra }}>
        <path d="M44 30a8 8 0 018-8h38l10 12h88a8 8 0 018 8v46a8 8 0 01-8 8H52a8 8 0 01-8-8z" fill="#fff" />
        <rect x="58" y="48" width="56" height="34" rx="8" fill={color} opacity=".8" />
        <rect x="124" y="48" width="56" height="34" rx="8" fill={color} opacity=".4" />
        {linea(66, 58, 34, '#fff')}
        {linea(66, 67, 22, 'rgba(255,255,255,.7)')}
      </g>
    </Fondo>
  );
}


/**
 * Fotos de las carpetas (Unsplash, licencia libre, sin atribución obligatoria), guardadas en public/img/agentico:
 * posicionamiento, social_funnels, whatsapp y web: imágenes de Canva (1440x810); tsl_vsl: foto de Unsplash (cámara y micrófono, Detail .co).
 */
const FOTOS = new Set(['posicionamiento', 'social_funnels', 'whatsapp', 'web', 'tsl_vsl']);

export function IlustracionCarpeta({ id, color, alto = 124 }: { id: string; color: string; alto?: number }) {
  if (FOTOS.has(id)) {
    return (
      <div style={{ position: 'relative', height: alto, overflow: 'hidden', background: color }}>
        <img src={`/img/agentico/${id}.jpg`} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 28%', display: 'block' }} />
        <div aria-hidden style={{ position: 'absolute', inset: 0, background: `linear-gradient(180deg, rgba(8,17,52,0) 45%, rgba(8,17,52,.45)), linear-gradient(120deg, ${color}40, transparent 60%)` }} />
        <i aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, background: color }} />
      </div>
    );
  }
  return <Generica color={color} />;
}

/** Vista previa real de una plantilla: sus tarjetas y flechas, reducidas, con el color de cada tipo. */
export function VistaPreviaPlantilla({ pasos, color }: { pasos: Paso[]; color: string }) {
  const ps = autoPosicion(pasos);
  const minX = Math.min(...ps.map((p) => p.x ?? 0));
  const minY = Math.min(...ps.map((p) => p.y ?? 0));
  const ancho = Math.max(...ps.map((p) => (p.x ?? 0) + NODO_W)) - minX;
  const alto = Math.max(...ps.map((p) => (p.y ?? 0) + NODO_H)) - minY;
  const k = Math.min(210 / ancho, 88 / alto);
  const ox = (240 - ancho * k) / 2;
  const oy = (112 - alto * k) / 2;
  const pos = (p: Paso) => ({ x: ox + ((p.x ?? 0) - minX) * k, y: oy + ((p.y ?? 0) - minY) * k });
  return (
    <Fondo id={`vp${pasos.length}${color.replace('#', '')}`} color={color}>
      {ps.flatMap((p) =>
        p.despues.map((a) => {
          const o = ps.find((x) => x.id === a);
          if (!o) return null;
          const s = pos(o);
          const t = pos(p);
          const x1 = s.x + (NODO_W * k) / 2;
          const y1 = s.y + NODO_H * k;
          const x2 = t.x + (NODO_W * k) / 2;
          return <path key={`${a}${p.id}`} d={`M${x1},${y1} C${x1},${(y1 + t.y) / 2} ${x2},${(y1 + t.y) / 2} ${x2},${t.y}`} stroke="#8a94b3" strokeWidth="1" fill="none" />;
        }),
      )}
      {ps.map((p) => {
        const { x, y } = pos(p);
        const c = TIPO_LOOK[p.tipo].color;
        return (
          <g key={p.id}>
            <rect x={x} y={y} width={NODO_W * k} height={NODO_H * k} rx="3" fill="#fff" stroke={c} strokeOpacity=".5" strokeWidth=".8" style={{ filter: sombra }} />
            <rect x={x} y={y} width={Math.max(2.5, 5 * k)} height={NODO_H * k} rx="1.5" fill={c} />
          </g>
        );
      })}
    </Fondo>
  );
}

/** Módulo Creativos: por dónde se va a vender y qué formatos tiene cada camino. Usa las mismas piezas de Producción creativa. */
import type { Funnel, Piece, Stage } from './api';

export type Destino = 'social' | 'whatsapp' | 'web' | 'tsl_vsl';

export const KINDS: [string, string][] = [
  ['reel', 'Reel'],
  ['carrusel', 'Carrusel'],
  ['historia', 'Historia'],
  ['anuncio', 'Anuncio'],
  ['anuncio_imagen', 'Anuncio imagen'],
  ['anuncio_video', 'Anuncio video'],
  ['mensajes', 'Mensajes del chat'],
  ['pagina', 'Página'],
  ['seccion_web', 'Sección de la página'],
  ['video', 'Vídeo largo'],
  ['vsl', 'Video VSL'],
  ['carta_tsl', 'Carta TSL'],
  ['anuncio_vsl', 'Anuncio al VSL'],
  ['otro', 'Otro'],
];
export const kindLabel = (k: string) => KINDS.find(([v]) => v === k)?.[1] || k;

type Columnas = Record<Stage, string>;
const columnas = (edicion: string, publicada: string): Columnas => ({ idea: 'Idea', guion: 'Guion', edicion, revision: 'Por aprobar', publicada });

export const DESTINOS: { id: Destino; nombre: string; descripcion: string; color: string; foto: string; formatos: string[]; columnas: Columnas; red: string }[] = [
  { id: 'social', nombre: 'Social selling en Instagram', descripcion: 'Contenido que abre conversaciones', color: '#7c4dff', foto: '/img/agentico/social_funnels.jpg', formatos: ['reel', 'carrusel', 'historia'], columnas: columnas('Producción', 'Publicado'), red: 'instagram' },
  { id: 'whatsapp', nombre: 'Venta directa por WhatsApp', descripcion: 'Anuncios que abren el chat', color: '#0e9f6e', foto: '/img/agentico/whatsapp.jpg', formatos: ['anuncio_imagen', 'anuncio_video', 'mensajes'], columnas: columnas('Producción', 'En campaña'), red: '' },
  { id: 'web', nombre: 'Venta directa por sitio web', descripcion: 'Anuncio que lleva a tu página', color: '#e8a33d', foto: '/img/agentico/web.jpg', formatos: ['anuncio_imagen', 'anuncio_video', 'seccion_web'], columnas: columnas('Producción', 'En campaña'), red: '' },
  { id: 'tsl_vsl', nombre: 'TSL / VSL', descripcion: 'Carta o video de ventas', color: '#c2410c', foto: '/img/agentico/tsl_vsl.jpg', formatos: ['vsl', 'carta_tsl', 'anuncio_vsl'], columnas: columnas('Grabación y edición', 'Publicado'), red: '' },
];

export const destinoDe = (id: string) => DESTINOS.find((d) => d.id === id) || null;

/** Social selling se trabaja en cuatro tipos de contenido; cada uno se guarda en el «tipo de contenido» de la pieza. */
export const SOCIAL: { id: Funnel; nombre: string; descripcion: string; color: string; foto: string; formatos: string[] }[] = [
  { id: 'atraer', nombre: 'Creativos de atracción', descripcion: 'Reels y carruseles para que te descubran', color: '#1d5bd8', foto: '/img/agentico/posicionamiento.jpg', formatos: ['reel', 'carrusel'] },
  { id: 'nutrir', nombre: 'Historias de nutrición', descripcion: 'Enseñar y resolver dudas', color: '#0e9f6e', foto: '/img/agentico/social_funnels.jpg', formatos: ['historia'] },
  { id: 'cerrar', nombre: 'Historias de venta', descripcion: 'Oferta y llamada a escribirte', color: '#e8a33d', foto: '/img/agentico/whatsapp.jpg', formatos: ['historia'] },
  { id: 'conectar', nombre: 'Historias de conexión humana', descripcion: 'Tu historia y el detrás de cámaras', color: '#d6457b', foto: '/img/agentico/tsl_vsl.jpg', formatos: ['historia'] },
];

/** Las piezas de un destino, filtradas por formato ('' = todos). */
export const piezasDe = (piezas: Piece[], destino: Destino, formato = '') => piezas.filter((p) => p.destino === destino && (!formato || p.kind === formato));

/** Frase para que el Claude de la persona desarrolle una pieza con el conector. */
export const fraseClaude = (id: number, titulo: string) =>
  `Desarrolla en KOVO la pieza ${id} («${titulo}») del módulo Creativos. Lee primero kovo_creativos, escribe el guion con mi ADN de marca sin inventar datos, enséñamelo y, cuando diga que sí, guárdalo con kovo_guardar_creativo.`;

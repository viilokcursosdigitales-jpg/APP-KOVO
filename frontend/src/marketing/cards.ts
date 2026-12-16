/** Colores y nombres de las tarjetas de Producción creativa: tipo de contenido y red social. */
import type { Funnel } from './api';

export const FUNNEL_INFO: Record<Funnel, { label: string; bar: string; bg: string; border: string; text: string; tagBg: string; tagText: string }> = {
  atraer: { label: 'Atracción', bar: '#7c4dda', bg: '#eee6ff', border: '#cdb9f8', text: '#5b32ae', tagBg: '#7c4dda', tagText: '#fff' },
  nutrir: { label: 'Nutrición', bar: '#e0740c', bg: '#ffe8d1', border: '#f5bf8b', text: '#974b03', tagBg: '#c76407', tagText: '#fff' },
  cerrar: { label: 'Venta', bar: '#12965a', bg: '#dff6e9', border: '#9fddbc', text: '#0c7345', tagBg: '#0e7e4b', tagText: '#fff' },
  conectar: { label: 'Conexión', bar: '#d9be00', bg: '#fefac8', border: '#eee06a', text: '#7a6a00', tagBg: '#d9be00', tagText: '#3d3500' },
};

export const NETWORKS: [string, string][] = [
  ['instagram', 'Instagram'],
  ['facebook', 'Facebook'],
  ['tiktok', 'TikTok'],
  ['youtube', 'YouTube'],
];

/** Colores de fondo para las iniciales cuando la persona no tiene foto. */
const AVATAR_COLORS = ['#7a8cb8', '#c9533d', '#4aa37c', '#8a63c9', '#c98a3d', '#3d8ac9'];
export const avatarColor = (id: number) => AVATAR_COLORS[Math.abs(id) % AVATAR_COLORS.length];
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.slice(0, 1).toUpperCase())
    .join('');

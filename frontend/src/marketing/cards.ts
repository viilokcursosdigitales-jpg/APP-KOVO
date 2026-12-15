/** Colores y nombres de las tarjetas de Producción creativa: tipo de contenido y red social. */
import type { Funnel } from './api';

export const FUNNEL_INFO: Record<Funnel, { label: string; bar: string; bg: string; border: string; tagBg: string; tagText: string }> = {
  atraer: { label: 'Atracción', bar: '#2f6fe4', bg: '#eaf1ff', border: '#9dbcf6', tagBg: '#d6e4ff', tagText: '#1b4fb8' },
  nutrir: { label: 'Nutrición', bar: '#1f9d55', bg: '#e8f7ee', border: '#92d3ab', tagBg: '#cdeedb', tagText: '#157a40' },
  cerrar: { label: 'Venta', bar: '#e08a14', bg: '#fff3e2', border: '#f1c27d', tagBg: '#fde3bb', tagText: '#9a5a00' },
  conectar: { label: 'Conexión', bar: '#7c4ddb', bg: '#f3ecff', border: '#c5a9f0', tagBg: '#e3d3fb', tagText: '#5b2fb8' },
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

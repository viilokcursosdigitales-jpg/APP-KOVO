/** Colores, textos y agrupación del menú lateral de módulos. */

import type { LineIconName } from '../design-system/lineIconNames';

type AreaStyle = { icon: LineIconName; hint: string; c: string; c2: string; after?: string };

export const AREA_STYLE: Record<string, AreaStyle> = {
  marketing: { icon: 'megaphone', hint: 'Atraer clientes', c: '#1d5bd8', c2: '#4f86ee', after: 'Medición' },
  ventas: { icon: 'cart', hint: 'Convertir y cobrar', c: '#159a63', c2: '#3ccf8e', after: 'Operar' },
  logistica: { icon: 'truck', hint: 'Despachar y entregar', c: '#c2540a', c2: '#f08a3c' },
  inventario: { icon: 'box', hint: 'Productos y existencias', c: '#a87708', c2: '#e3b341' },
  operacion: { icon: 'flow', hint: 'Entregar y organizar', c: '#d07c08', c2: '#ffb347' },
  control: { icon: 'target', hint: 'Planear y medir', c: '#4f46e5', c2: '#818cf8' },
  finanzas: { icon: 'wallet', hint: 'Controlar el dinero', c: '#2f6fe4', c2: '#5a9dff' },
  salud: { icon: 'heart', hint: 'Tu bienestar', c: '#d14343', c2: '#f28080' },
  herramientas: { icon: 'calc', hint: 'Calculadoras y archivos', c: '#d03a6e', c2: '#ff7aa8' },
  integraciones: { icon: 'plug', hint: 'Conecta tus plataformas', c: '#0e7490', c2: '#22d3ee' },
  configuracion: { icon: 'gear', hint: 'Cuenta, empresa y equipo', c: '#55637a', c2: '#94a3b8' },
};

export type MenuEntry = { to: string; label: string; section?: string; soon?: boolean };

export type MenuRow<T> = { item: T; label: string; step: string | null; section: string | null };

/**
 * Filas de un área: los módulos «1 · Nombre» forman «El proceso» (el número pasa al icono),
 * lo que viene después lleva el subtítulo `after` del área y lo que aún no existe queda al final.
 */
export function menuRows<T extends MenuEntry>(groupId: string, items: readonly T[]): MenuRow<T>[] {
  const ordered = [...items.filter((i) => !i.soon), ...items.filter((i) => i.soon)];
  const after = AREA_STYLE[groupId]?.after ?? null;
  let seenStep = false;
  return ordered.map((item) => {
    const m = /^(\d+)\s*·\s*(.+)$/.exec(item.label);
    if (m) {
      seenStep = true;
      return { item, label: m[2], step: m[1], section: 'El proceso' };
    }
    return { item, label: item.label, step: null, section: item.section ?? (seenStep ? after : null) };
  });
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Búsqueda sin tildes ni mayúsculas. */
export function matchesQuery(label: string, query: string): boolean {
  const q = plain(query.trim());
  return !q || plain(label).includes(q);
}

export function isRouteActive(to: string, pathname: string, search: string): boolean {
  const [path, query = ''] = to.split('?');
  if (path !== pathname) return false;
  return !query || search.replace(/^\?/, '') === query;
}

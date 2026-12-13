export type StatusGroup = 'entregado' | 'devuelto' | 'cancelado' | 'camino' | 'pendiente';

/** Mismo criterio que el servidor (dropiFlags) para agrupar los estados de Dropi. */
export function dropiStatusTone(status: string): StatusGroup {
  const s = String(status || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim();
  if (s === 'ENTREGADO') return 'entregado';
  if (/DEVOLUCI/.test(s)) return 'devuelto';
  if (/CANCELAD|RECHAZAD|ANULAD/.test(s)) return 'cancelado';
  if (/GUIA|TRANSPORTADORA|TRANSITO|REPARTO|NOVEDAD|DESPACH|BODEGA|OFICINA|REEXPEDI|RECOGID|EN CAMINO/.test(s)) return 'camino';
  return 'pendiente';
}

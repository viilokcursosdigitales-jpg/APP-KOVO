/** Productos físicos con dropshipping: de «Finanzas» solo se usa «Ganancia diaria». Las demás pantallas no se muestran. */
export const DROPSHIPPING_HIDDEN = [
  '/finanzas/tablero',
  '/finanzas/estado-resultados',
  '/finanzas/gastos-fijos',
  '/finanzas/comparativo',
  '/finanzas/gastos-mes',
  '/finanzas/costos',
  '/analisis-producto',
  '/comision-ventas',
];

export const hiddenForDropshipping = (pathname: string) => DROPSHIPPING_HIDDEN.some((p) => pathname === p || pathname.startsWith(`${p}/`));

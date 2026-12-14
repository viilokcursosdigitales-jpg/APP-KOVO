/**
 * Pantallas de «Finanzas» que no se muestran en productos físicos. Solo queda «Ganancia diaria»:
 * dropshipping la ve en «Finanzas» y producto propio en «Control de gestión».
 */
import { normalizeBusinessModel } from './businessModels';

const HIDDEN = [
  '/finanzas/tablero',
  '/finanzas/estado-resultados',
  '/finanzas/gastos-fijos',
  '/finanzas/comparativo',
  '/finanzas/gastos-mes',
  '/finanzas/costos',
  '/analisis-producto',
  '/comision-ventas',
];

type Org = { business_model?: string | null } | null | undefined;

export function financeHidden(org: Org, pathname: string): boolean {
  if (normalizeBusinessModel(org?.business_model) !== 'fisico') return false;
  return HIDDEN.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * A dónde mandar a quien abre una pantalla oculta. Sin el permiso de finanzas va a «Cuenta»,
 * que no tiene restricción: así nunca se queda saltando entre dos pantallas que no puede ver.
 */
export function financeFallback(canSeeFinance: boolean): string {
  return canSeeFinance ? '/ganancia-diaria' : '/profile';
}

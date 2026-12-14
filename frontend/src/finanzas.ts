/**
 * Qué pantallas de «Finanzas» se ocultan en productos físicos, según el tipo de empresa:
 * dropshipping conserva solo «Ganancia diaria»; producto propio no tiene «Finanzas» (usa «Control de gestión»).
 */
import { normalizeBusinessModel, normalizePhysicalVariant } from './businessModels';

const EXCEPT_DAILY = [
  '/finanzas/tablero',
  '/finanzas/estado-resultados',
  '/finanzas/gastos-fijos',
  '/finanzas/comparativo',
  '/finanzas/gastos-mes',
  '/finanzas/costos',
  '/analisis-producto',
  '/comision-ventas',
];
const DAILY = '/ganancia-diaria';

type Org = { business_model?: string | null; physical_variant?: string | null } | null | undefined;

export function financeHidden(org: Org, pathname: string): boolean {
  if (normalizeBusinessModel(org?.business_model) !== 'fisico') return false;
  const list = normalizePhysicalVariant(org?.physical_variant) === 'dropshipping' ? EXCEPT_DAILY : [...EXCEPT_DAILY, DAILY];
  return list.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * A dónde mandar a quien abre una pantalla oculta. Sin el permiso de finanzas va a «Cuenta»,
 * que no tiene restricción: así nunca se queda saltando entre dos pantallas que no puede ver.
 */
export function financeFallback(org: Org, canSeeFinance: boolean): string {
  if (!canSeeFinance) return '/profile';
  return normalizePhysicalVariant(org?.physical_variant) === 'dropshipping' ? DAILY : '/control/avance';
}

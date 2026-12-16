/** Ids alineados con el backend (CONFIGURABLE_MODULE_IDS). */
export const APP_MODULE_IDS = [
  'dashboard',
  'analisis_producto',
  'pedidos',
  'relacion_pagos_motico',
  'inventario',
  'meta_ads',
  'ads_funnel',
  'finanza',
  'indicadores_marketing',
  'gasto_publicitario',
  'canales',
  'ganancia_diaria',
  'calculadora_cod',
  'planeacion_ventas',
  'comision_ventas',
  'estado_resultado_motico',
  'kips',
  'gasto_publicitario_por_mes',
  'gasto_publicitario_por_producto',
  'reporte_2_dropi',
  'embudo_whatsapp',
  'embudos_venta',
] as const;

export type AppModuleId = (typeof APP_MODULE_IDS)[number];

export const APP_MODULE_CATALOG: { id: AppModuleId; label: string; group: string }[] = [
  { id: 'dashboard', label: 'Inicio', group: 'Principal' },
  { id: 'analisis_producto', label: 'Análisis de productos', group: 'Principal' },
  { id: 'pedidos', label: 'Pedidos', group: 'Principal' },
  { id: 'relacion_pagos_motico', label: 'Relación de Pagos Motico', group: 'Principal' },
  { id: 'inventario', label: 'Inventario', group: 'Principal' },
  { id: 'meta_ads', label: 'Campañas Meta', group: 'Marketing' },
  { id: 'ads_funnel', label: 'Embudo de anuncios', group: 'Marketing' },
  { id: 'finanza', label: 'Finanzas', group: 'Marketing' },
  { id: 'indicadores_marketing', label: 'Indicadores', group: 'Marketing' },
  { id: 'gasto_publicitario', label: 'Gasto publicitario', group: 'Marketing' },
  { id: 'canales', label: 'Canales', group: 'Marketing' },
  { id: 'ganancia_diaria', label: 'Utilidad diaria estimada', group: 'Marketing' },
  { id: 'calculadora_cod', label: 'Calculadora COD', group: 'Marketing' },
  { id: 'planeacion_ventas', label: 'Planeación de Ventas', group: 'Marketing' },
  { id: 'comision_ventas', label: 'Comisión por venta', group: 'Marketing' },
  { id: 'estado_resultado_motico', label: 'Estado de resultado Motico', group: 'Marketing' },
  { id: 'kips', label: 'Análisis de Campaña', group: 'Marketing' },
  { id: 'gasto_publicitario_por_mes', label: 'Gasto publicitario por mes', group: 'Marketing' },
  { id: 'gasto_publicitario_por_producto', label: 'Gasto publicitario por producto', group: 'Marketing' },
  { id: 'reporte_2_dropi', label: 'Reporte 2 Dropi', group: 'Logística' },
  { id: 'embudo_whatsapp', label: 'Ciclo de venta WhatsApp (Pancake)', group: 'Marketing' },
  { id: 'embudos_venta', label: 'Ciclos de venta', group: 'Marketing' },
];

const PATH_TO_MODULE: Record<string, AppModuleId> = {
  '/inicio': 'dashboard',
  '/dashboard': 'dashboard',
  '/analisis-producto': 'analisis_producto',
  '/pedidos': 'pedidos',
  '/relacion-pagos-motico': 'relacion_pagos_motico',
  '/inventario': 'inventario',
  '/meta-ads': 'meta_ads',
  '/conexion-meta': 'meta_ads',
  '/ads-funnel': 'ads_funnel',
  '/finanza': 'finanza',
  '/indicadores-marketing': 'indicadores_marketing',
  '/gasto-publicitario': 'gasto_publicitario',
  '/canales': 'canales',
  '/ganancia-diaria': 'ganancia_diaria',
  '/calculadora-cod': 'calculadora_cod',
  '/planeacion-ventas': 'planeacion_ventas',
  '/comision-ventas': 'comision_ventas',
  '/estado-resultado-motico': 'estado_resultado_motico',
  '/kips': 'kips',
  '/gasto-publicitario-por-mes': 'gasto_publicitario_por_mes',
  '/gasto-publicitario-por-producto': 'gasto_publicitario_por_producto',
  '/reporte-2-dropi': 'reporte_2_dropi',
  '/embudo-whatsapp': 'embudo_whatsapp',
  '/conexion-pancake': 'embudo_whatsapp',
  '/conexion-pancake-crm': 'embudo_whatsapp',
  '/embudos': 'embudos_venta',
  '/ciclo-venta': 'embudos_venta',
  '/panel-ceo': 'dashboard',
  '/marketing/tablero': 'embudos_venta',
  '/logistica/tablero': 'reporte_2_dropi',
  '/logistica/manual': 'reporte_2_dropi',
  '/logistica/complementario': 'reporte_2_dropi',
  '/finanzas/estado-resultados': 'ganancia_diaria',
  '/finanzas/gastos-fijos': 'ganancia_diaria',
  '/finanzas/costos': 'ganancia_diaria',
  '/finanzas/gastos-mes': 'ganancia_diaria',
  '/finanzas/tablero': 'ganancia_diaria',
  '/finanzas/comparativo': 'ganancia_diaria',
  '/control/plan': 'ganancia_diaria',
  '/control/equilibrio': 'ganancia_diaria',
  '/control/gastos': 'ganancia_diaria',
  '/control/avance': 'ganancia_diaria',
  '/control/resultados': 'ganancia_diaria',
  '/control/margen': 'ganancia_diaria',
  '/control/costeo': 'ganancia_diaria',
  '/control/pedidos': 'ganancia_diaria',
  '/control/costos': 'ganancia_diaria',
  '/control/reglas': 'ganancia_diaria',
  '/control/precio-flete': 'ganancia_diaria',
  '/control/campanas': 'ganancia_diaria',
};

const MODULE_TO_PATH: Record<AppModuleId, string> = {
  dashboard: '/inicio',
  analisis_producto: '/analisis-producto',
  pedidos: '/pedidos',
  relacion_pagos_motico: '/relacion-pagos-motico',
  inventario: '/inventario',
  meta_ads: '/meta-ads',
  ads_funnel: '/ads-funnel',
  finanza: '/finanza',
  indicadores_marketing: '/indicadores-marketing',
  gasto_publicitario: '/gasto-publicitario',
  canales: '/canales',
  ganancia_diaria: '/ganancia-diaria',
  calculadora_cod: '/calculadora-cod',
  planeacion_ventas: '/planeacion-ventas',
  comision_ventas: '/comision-ventas',
  estado_resultado_motico: '/estado-resultado-motico',
  kips: '/kips',
  gasto_publicitario_por_mes: '/gasto-publicitario-por-mes',
  gasto_publicitario_por_producto: '/gasto-publicitario-por-producto',
  reporte_2_dropi: '/reporte-2-dropi',
  embudo_whatsapp: '/embudo-whatsapp',
  embudos_venta: '/embudos',
};

/** Orden para “primera pantalla” tras login o al bloquear una ruta. */
export const APP_MODULE_PATH_ORDER = APP_MODULE_IDS.map((id) => MODULE_TO_PATH[id]);

export function pathToModuleId(pathname: string): AppModuleId | null {
  const p = pathname.replace(/\/$/, '') || '/';
  const direct = PATH_TO_MODULE[p];
  if (direct) return direct;
  // Detalle bajo la misma ruta base (React Router nested).
  if (p === '/planeacion-ventas' || p.startsWith('/planeacion-ventas/')) return 'planeacion_ventas';
  if (p.startsWith('/pedidos/')) return 'pedidos';
  if (p === '/marketing/servicios' || p.startsWith('/marketing/servicios/')) return 'embudos_venta';
  if (p === '/venta/servicios' || p.startsWith('/venta/servicios/')) return 'embudos_venta';
  if (p === '/embudo/servicios') return 'embudos_venta';
  return null;
}

export function firstAllowedPath(moduleAccess: string[] | null): string {
  if (moduleAccess === null) return '/dashboard';
  for (const path of APP_MODULE_PATH_ORDER) {
    const id = pathToModuleId(path);
    if (id && moduleAccess.includes(id)) return path;
  }
  return '/profile';
}

export function canAccessPath(moduleAccess: string[] | null, pathname: string): boolean {
  const id = pathToModuleId(pathname);
  if (!id) return true;
  if (moduleAccess === null) return true;
  return moduleAccess.includes(id);
}

export function postLoginPath(
  moduleAccess: string[] | null,
  fromPath: string | undefined,
): string {
  if (fromPath && fromPath.startsWith('/') && fromPath !== '/login') {
    if (canAccessPath(moduleAccess, fromPath)) return fromPath;
  }
  return firstAllowedPath(moduleAccess);
}

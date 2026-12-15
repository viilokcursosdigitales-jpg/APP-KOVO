/**
 * Modelos de negocio de KOVO. Cada empresa elige uno (Configuración → Modelo de negocio)
 * y el menú lateral muestra solo los módulos de ese modelo.
 * Ids alineados con el backend (BUSINESS_MODELS en server.js).
 */
export const BUSINESS_MODEL_IDS = ['fisico', 'servicio', 'plataforma', 'coaching'] as const;
export type CompanyModelId = (typeof BUSINESS_MODEL_IDS)[number];
/** Espacio personal (Finanzas, más adelante Salud): no es una empresa y no sale al crear una. */
export const PERSONAL_MODEL = 'personal' as const;
export type BusinessModelId = CompanyModelId | typeof PERSONAL_MODEL;

export const DEFAULT_BUSINESS_MODEL: BusinessModelId = 'fisico';
export const ALL_MODELS: readonly BusinessModelId[] = BUSINESS_MODEL_IDS;

export const BUSINESS_MODELS: Record<
  BusinessModelId,
  { label: string; description: string; starMetric: string }
> = {
  fisico: {
    label: 'Productos físicos',
    description: 'Tiendas online con inventario propio, importado, fabricado o dropshipping.',
    starMetric: 'Utilidad por pedido entregado',
  },
  servicio: {
    label: 'Servicios',
    description: 'Clínicas, despachos, agencias y profesionales que venden citas o proyectos.',
    starMetric: 'Tasa de cierre',
  },
  plataforma: {
    label: 'Plataformas',
    description: 'Apps y software que cobran por suscripción o por plan.',
    starMetric: 'Ingreso recurrente mensual y cancelaciones',
  },
  coaching: {
    label: 'Coaching y cursos',
    description: 'Infoproductos, mentorías y programas que se venden por lanzamiento o por llamada.',
    starMetric: 'Ingreso por lanzamiento o por llamada',
  },
  personal: {
    label: 'Espacio personal',
    description: 'Tus finanzas personales y, más adelante, tu salud.',
    starMetric: 'Lo que te queda cada mes',
  },
};

/** Dentro de productos físicos. Ids alineados con PHYSICAL_VARIANTS en server.js. */
export const PHYSICAL_VARIANT_IDS = ['dropshipping', 'propio'] as const;
export type PhysicalVariantId = (typeof PHYSICAL_VARIANT_IDS)[number];

export const PHYSICAL_VARIANTS: Record<PhysicalVariantId, { label: string; description: string }> = {
  dropshipping: {
    label: 'Dropshipping',
    description: 'El proveedor guarda y envía el producto. Tú vendes.',
  },
  propio: {
    label: 'Producto propio',
    description: 'Importas o fabricas, y guardas tu inventario.',
  },
};

/** Las empresas antiguas no tienen variante: se tratan como producto propio (ven todos sus módulos). */
export function normalizePhysicalVariant(value: unknown): PhysicalVariantId {
  return value === 'dropshipping' ? 'dropshipping' : 'propio';
}

export type BusinessModelChoice = { model: BusinessModelId; variant: PhysicalVariantId | null };

/** true si la elección está completa (en productos físicos hace falta la variante). */
export function isBusinessModelChoiceComplete(choice: BusinessModelChoice | null): boolean {
  if (!choice) return false;
  return choice.model !== 'fisico' || choice.variant !== null;
}

export function normalizeBusinessModel(value: unknown): BusinessModelId {
  if (value === PERSONAL_MODEL) return PERSONAL_MODEL;
  return (BUSINESS_MODEL_IDS as readonly string[]).includes(String(value))
    ? (value as BusinessModelId)
    : DEFAULT_BUSINESS_MODEL;
}

/** Módulos que aún no existen: salen en el menú con la etiqueta «Pronto» y abren /pronto/:slug. */
export type UpcomingModule = { slug: string; label: string; description: string; shows: string[] };

export const UPCOMING_MODULES: Record<string, UpcomingModule> = {
  agenda: {
    slug: 'agenda',
    label: 'Agenda de citas',
    description: 'Citas agendadas, asistidas y perdidas, conectadas con tu calendario.',
    shows: ['Citas por día y por profesional', '% de citas que no llegan', 'Recordatorios enviados'],
  },
  propuestas: {
    slug: 'propuestas',
    label: 'Propuestas y cotizaciones',
    description: 'Cada cotización enviada y en qué estado está.',
    shows: ['Propuestas enviadas, aceptadas y sin respuesta', 'Tasa de cierre', 'Valor medio por proyecto'],
  },
  proyectos: {
    slug: 'proyectos',
    label: 'Proyectos en curso',
    description: 'Lo que ya vendiste y estás entregando.',
    shows: ['Proyectos activos y fechas de entrega', 'Horas dedicadas por proyecto', 'Pagos pendientes'],
  },
  suscripciones: {
    slug: 'suscripciones',
    label: 'Suscripciones e ingresos',
    description: 'Ingreso recurrente de tu app, plan por plan.',
    shows: ['MRR y crecimiento mensual', 'Pruebas que pasan a pago', 'Mejoras y bajadas de plan'],
  },
  adquisicion: {
    slug: 'adquisicion',
    label: 'Adquisición',
    description: 'De dónde llegan los registros y cuánto cuesta cada cliente de pago.',
    shows: ['Registros por canal', 'Costo por registro', 'Costo por cliente de pago (CAC)'],
  },
  activacion: {
    slug: 'activacion',
    label: 'Activación',
    description: 'Cuántos registros llegan a usar de verdad la app.',
    shows: ['% que completa el inicio', '% que llega a la acción clave', 'Tiempo hasta la primera acción'],
  },
  'usuarios-activos': {
    slug: 'usuarios-activos',
    label: 'Usuarios activos',
    description: 'Uso diario y mensual, y cuántos siguen con el tiempo.',
    shows: ['Usuarios activos por día y por mes', 'Retención por mes de registro'],
  },
  cancelaciones: {
    slug: 'cancelaciones',
    label: 'Cancelaciones y pagos fallidos',
    description: 'Quién se va, por qué y cuánto se recupera.',
    shows: ['Churn mensual', 'Motivos de cancelación', 'Tarjetas rechazadas y recuperadas'],
  },
  soporte: {
    slug: 'soporte',
    label: 'Soporte',
    description: 'Lo que preguntan y reclaman tus usuarios.',
    shows: ['Tickets abiertos', 'Tiempo de respuesta', 'Temas más repetidos'],
  },
  inscripciones: {
    slug: 'inscripciones',
    label: 'Inscripciones',
    description: 'Ventas de tus programas y cursos.',
    shows: ['Inscripciones por programa', 'Pagos completos y en cuotas', 'Reembolsos'],
  },
  'llamadas-venta': {
    slug: 'llamadas-venta',
    label: 'Llamadas de venta',
    description: 'De la llamada agendada al cierre.',
    shows: ['Llamadas agendadas, asistidas y cerradas', 'Cierre por vendedor', 'Ingreso por llamada'],
  },
  lanzamientos: {
    slug: 'lanzamientos',
    label: 'Lanzamientos',
    description: 'Cada lanzamiento con su inversión y su resultado.',
    shows: ['Registros, asistentes y compradores', 'Inversión en anuncios', 'Utilidad del lanzamiento'],
  },
  alumnos: {
    slug: 'alumnos',
    label: 'Alumnos',
    description: 'Avance, renovaciones y resultados de tus alumnos.',
    shows: ['Alumnos activos', '% que termina el programa', 'Renovaciones y testimonios'],
  },
  importaciones: {
    slug: 'importaciones',
    label: 'Importaciones en curso',
    description: 'Cada pedido a proveedor, del pago a la llegada a bodega.',
    shows: ['Proveedor, pago, tránsito, aduana y llegada', 'Dinero pagado que aún no llega', 'Costo puesto en bodega'],
  },
  recompra: {
    slug: 'recompra',
    label: 'Sugerencia de recompra',
    description: 'Qué pedir y cuándo, antes de quedarte sin stock.',
    shows: ['Días de stock por producto', 'Productos que rotan y productos parados', 'Fecha límite para pedir'],
  },
  'estado-resultados': {
    slug: 'estado-resultados',
    label: 'Estado de resultados',
    description: 'Ingresos, gastos y utilidad neta del mes.',
    shows: ['Utilidad neta y margen', 'Gastos fijos y variables', 'Comparación con el mes anterior'],
  },
  'calculadora-precio': {
    slug: 'calculadora-precio',
    label: 'Calculadora de precio',
    description: 'Cuánto cobrar por hora o por proyecto para llegar a tu margen.',
    shows: ['Costo por hora', 'Precio mínimo por proyecto', 'Margen objetivo'],
  },
  'calculadora-ltv': {
    slug: 'calculadora-ltv',
    label: 'Calculadora LTV / CAC',
    description: 'Cuánto deja un cliente frente a lo que cuesta conseguirlo.',
    shows: ['Valor de vida del cliente', 'Costo de adquisición', 'Meses para recuperar la inversión'],
  },
  salud: {
    slug: 'salud',
    label: 'Salud',
    description: 'Tus hábitos, sueño, entrenos y chequeos en un solo lugar.',
    shows: ['Hábitos del día', 'Sueño y entrenos', 'Citas y chequeos médicos'],
  },
  'calculadora-lanzamiento': {
    slug: 'calculadora-lanzamiento',
    label: 'Punto de equilibrio del lanzamiento',
    description: 'Cuántas ventas necesitas para cubrir la inversión.',
    shows: ['Inversión total', 'Ventas para no perder', 'Utilidad según conversión'],
  },
};

/** Área (color e icono), título y frase del encabezado delgado de cada módulo. */

export type ModuleHeaderMeta = { area: string; title: string; sub: string };

const m = (area: string, title: string, sub: string): ModuleHeaderMeta => ({ area, title, sub });

const ROUTES: Record<string, ModuleHeaderMeta> = {
  '/inicio': m('control', 'Resumen del panel', 'Cómo va tu negocio'),
  '/dashboard': m('control', 'Resumen del panel', 'Cómo va tu negocio'),

  '/marketing/tablero': m('marketing', 'Tablero de marketing', 'De tus anuncios a tus ventas'),
  '/marketing/servicios': m('marketing', 'Marketing', 'El ciclo de cada mes y qué toca hacer hoy'),
  '/marketing/servicios/resultados': m('marketing', 'Resultados', 'Qué trajo tu marketing'),
  '/embudo/servicios': m('marketing', 'Embudo completo', 'Del dinero invertido al dinero cobrado'),
  '/meta-ads': m('marketing', 'Campañas Meta', 'Tus campañas y lo que cuestan'),
  '/embudos': m('marketing', 'Ciclos de venta', 'Cada embudo, paso a paso'),
  '/ads-funnel': m('marketing', 'Embudo de anuncios', 'Gasto, mejores anuncios y tendencias desde Meta'),
  '/estrategia-creativa': m('marketing', 'Estrategia creativa', 'Tu tablero de ideas'),
  '/indicadores-marketing': m('marketing', 'Indicadores de marketing', 'Los números de tu marketing'),
  '/gasto-publicitario': m('marketing', 'Gasto publicitario', 'Lo que inviertes en anuncios'),
  '/gasto-publicitario-por-mes': m('marketing', 'Gasto publicitario por mes', 'Lo que inviertes en anuncios, mes a mes'),
  '/gasto-publicitario-por-producto': m('marketing', 'Gasto publicitario por producto', 'Lo que inviertes en cada producto'),

  '/pedidos': m('ventas', 'Pedidos', 'Tus pedidos y su estado'),
  '/pedidos/orden-manual': m('ventas', 'Orden manual', 'Registra un pedido a mano'),
  '/venta/servicios': m('ventas', 'Venta', 'Qué oportunidades hay y cuánto dinero está en juego'),
  '/venta/servicios/pipeline': m('ventas', 'Pipeline', 'Cada oportunidad, etapa por etapa'),
  '/venta/servicios/seguimiento': m('ventas', 'Seguimiento', 'Nadie se queda sin respuesta'),
  '/venta/servicios/propuestas': m('ventas', 'Propuestas y cierre', 'Arma, envía y cierra'),
  '/venta/servicios/objeciones': m('ventas', 'Objeciones y guion', 'Tu guion y tus mejores respuestas'),
  '/venta/servicios/resultados': m('ventas', 'Resultados de venta', 'Cuánto vendiste y de dónde salió'),
  '/cobros-proyectos': m('ventas', 'Cobros de proyectos', 'Anticipos y pagos finales'),
  '/suscripciones': m('ventas', 'Suscripciones e ingresos', 'Lo que entra cada mes'),
  '/ventas-cursos': m('ventas', 'Ventas de cursos', 'Ventas, alumnos y reembolsos'),
  '/embudo-whatsapp': m('ventas', 'Ciclo WhatsApp', 'De la conversación a la venta'),
  '/relacion-pagos-motico': m('ventas', 'Relación de pagos', 'Los pagos de tus pedidos'),

  '/logistica/tablero': m('logistica', 'Tablero de logística', 'Despachos y entregas'),
  '/logistica/manual': m('logistica', 'Registro manual', 'Tus envíos anotados a mano'),
  '/logistica/complementario': m('logistica', 'Complementario', 'Datos que completan tu logística'),
  '/reporte-2-dropi': m('logistica', 'Reporte Dropi', 'Cómo van tus envíos'),

  '/inventario': m('inventario', 'Inventario', 'Productos y existencias'),
  '/kips': m('inventario', 'Kits', 'Productos que se venden juntos'),

  '/proyectos-en-curso': m('operacion', 'Proyectos en curso', 'Lo que estás entregando'),

  '/control/plan': m('control', 'Meta y presupuesto', 'Cuánto quieres ganar y cómo lograrlo'),
  '/control/costeo': m('control', 'Costeo de productos', 'Lo que te cuesta y lo que te deja cada producto'),
  '/control/equilibrio': m('control', 'Punto de equilibrio', 'Cuánto tienes que vender para no perder'),
  '/control/gastos': m('control', 'Gastos fijos y administración', 'Lo que cuesta mantener el negocio'),
  '/control/pedidos': m('control', 'Base de pedidos', 'Todos tus pedidos en un solo lugar'),
  '/control/avance': m('control', 'Avance y rentabilidad', 'Cómo vas y qué producto te deja'),
  '/control/resultados': m('control', 'Estado de resultados', 'Lo planeado contra lo real'),
  '/control/precio-flete': m('control', 'Precio y flete por producto', 'Lo que te cuesta cada producto y cada envío'),
  '/control/reglas': m('control', 'Reglas de cálculo', 'Con qué reglas se calculan tus números'),
  '/control/campanas': m('control', 'Campañas de Meta', 'A qué canal y producto va cada campaña'),
  '/planeacion-ventas': m('control', 'Planeación de ventas', 'Tu plan de ventas por mes'),

  '/finanzas/tablero': m('finanzas', 'Operación y rentabilidad', 'Cómo va tu dinero'),
  '/finanzas/estado-resultados': m('finanzas', 'Estado de resultado', 'Lo que entra, lo que sale y lo que queda'),
  '/finanzas/gastos-fijos': m('finanzas', 'Gastos fijos', 'Lo que pagas aunque no vendas'),
  '/finanzas/comparativo': m('finanzas', 'Comparativo por fuente', 'Qué fuente te deja más'),
  '/finanzas/gastos-mes': m('finanzas', 'Gastos del mes', 'En qué se fue el dinero'),
  '/finanzas/costos': m('finanzas', 'Costos y pasarelas', 'Lo que te cobran por vender'),
  '/finanza': m('finanzas', 'Finanzas', 'Cómo va tu dinero'),
  '/analisis-producto': m('finanzas', 'Utilidad por producto', 'Qué productos te dejan dinero'),
  '/analisis-producto/pedidos-por-variante': m('finanzas', 'Pedidos por variante', 'Qué variantes se venden'),
  '/comision-ventas': m('finanzas', 'Comisiones', 'Lo que gana cada persona por vender'),
  '/ganancia-diaria': m('finanzas', 'Utilidad diaria estimada', 'El rendimiento diario de tus productos'),
  '/estado-resultado-motico': m('finanzas', 'Estado de resultado', 'Lo que entra, lo que sale y lo que queda'),

  '/personal/resumen': m('finanzas', 'Resumen', 'Lo que entra, lo que sale y lo que te queda'),
  '/personal/movimientos': m('finanzas', 'Movimientos', 'Tus ingresos y gastos'),
  '/personal/presupuesto': m('finanzas', 'Presupuesto', 'Cuánto quieres gastar este mes'),
  '/personal/suscripciones': m('finanzas', 'Gastos fijos y suscripciones', 'Cobros que se repiten cada mes'),
  '/personal/plantillas': m('finanzas', 'Plantillas de análisis', 'Se llenan solas con tus movimientos'),
  '/personal/cuentas': m('finanzas', 'Cuentas e integraciones', 'Añade tus cuentas y trae sus movimientos'),
  '/personal/reglas': m('finanzas', 'Categorías y reglas', 'Tus categorías y cómo se asignan'),

  '/calculadora-cod': m('herramientas', 'Calculadora contra entrega', 'Haz cuentas antes de vender'),

  '/integraciones': m('integraciones', 'Integraciones', 'Conecta tus plataformas'),
  '/canales': m('integraciones', 'Conexión Shopify', 'Tu tienda conectada a KOVO'),
  '/conexion-meta': m('integraciones', 'Conexión con Meta', 'Tus cuentas publicitarias'),
  '/conexion-pancake': m('integraciones', 'Conexión Pancake', 'Tus conversaciones de venta'),
  '/conexion-pancake-crm': m('integraciones', 'Conexión CRM de Pancake', 'Los estados de tus prospectos'),
  '/conexion-claude': m('integraciones', 'Conexión con Claude', 'Tu Claude trabajando con esta empresa'),
  '/conexion-kie': m('integraciones', 'KIE.ai', 'Imágenes y videos con tu llave'),
  '/conexion-claude-api': m('integraciones', 'Claude API', 'La llave de IA de esta empresa'),
  '/conexion-whop': m('integraciones', 'Conexión con Whop', 'Tus cobros conectados a KOVO'),

  '/profile': m('configuracion', 'Cuenta', 'Tus datos, tu sesión y tu seguridad'),
  '/settings': m('configuracion', 'Empresa', 'Los datos y el plan de tu empresa'),
  '/configuracion': m('configuracion', 'Empresa', 'Los datos y el plan de tu empresa'),
  '/permisos': m('configuracion', 'Permisos', 'Quién entra y qué ve'),
  '/sistema': m('configuracion', 'Estado del sistema', 'Que todo esté funcionando'),
  '/admin/users': m('configuracion', 'Usuarios registrados', 'Usuarios, estados y vencimientos'),
  '/admin/dashboard-content': m('configuracion', 'Contenido inicio', 'Banners, alertas y novedades'),
  '/admin/meta-connect': m('configuracion', 'Conexión con Meta', 'Administración de la conexión'),
};

/** Pantallas con encabezado propio o que no llevan: se quedan como están. */
const OWN_HEADER = ['/admin/comprobantes', '/automatizacion/crm-pancake', '/automatizacion/correos', '/marketing/servicios/cerebro', '/marketing/servicios/recomiendame', '/marketing/servicios/agentes', '/marketing/servicios/agentico', '/marketing/servicios/agentico/agentes', '/marketing/servicios/agentico/ejecucion', '/marketing/servicios/agentico/revision', '/conexion-claude-api', '/conexion-kie', '/marketing/servicios/creativos', '/marketing/servicios/motor', '/marketing/servicios/produccion', '/organigrama', '/archivos', '/panel', '/conexion-dominio', '/conexion-drive', '/reporte-dropi'];

const clean = (pathname: string) => pathname.replace(/\/+$/, '') || '/';

export function hasOwnHeader(pathname: string): boolean {
  return OWN_HEADER.includes(clean(pathname));
}

export function moduleHeaderMeta(pathname: string): ModuleHeaderMeta | null {
  const p = clean(pathname);
  if (hasOwnHeader(p)) return null;
  return ROUTES[p] ?? null;
}

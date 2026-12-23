import { useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { financeFallback, financeHidden } from '../finanzas';
import { apiFetch, getStoredToken } from '../auth/api';
import SystemBell from '../components/SystemBell';
import SubscriptionBanner, { type SubscriptionStatusPayload } from '../components/SubscriptionBanner';
import { BusinessSetup, NEW_COMPANY_KEY } from '../components/BusinessSetup';
import { CompanyCreated } from '../components/CompanyCreated';
import { ActivateCompany } from '../components/ActivateCompany';
import { CHOOSE_COMPANY_KEY, EntryGate } from '../components/EntryGate';
import { FullScreen } from '../components/FullScreen';
import { AccountHeader, MyOrganizationsSection } from '../components/OrgSwitcher';
import { useOrgBranding } from '../utils/orgBranding';
import { ds } from '../design-system/ds';
import { SideMenu, type SideMenuGroup } from './SideMenu';
import { ModuleHeaderContext, type ModuleHeaderText } from '../design-system/moduleHeaderContext';
import { ModuleHeaderBar } from './ModuleHeaderBar';
import { hasOwnHeader, moduleHeaderMeta } from './moduleHeaderMeta';
import { applyTheme, getStoredTheme } from '../theme/themeMode';
import {
  IconCalculadora,
  IconCalendar,
  IconCart,
  IconFunnel,
  IconLayout,
  IconMegaphone,
  IconPackage,
  IconPencil,
  IconProduct,
  IconRefresh,
  IconSettings,
  IconShare,
  IconTruck,
  IconTarget,
  IconTrendingUp,
  IconUser,
  IconUsers,
  IconShield,
} from '../design-system/icons';
import {
  normalizeBusinessModel,
  normalizePhysicalVariant,
  UPCOMING_MODULES,
  type BusinessModelId,
  type PhysicalVariantId,
} from '../businessModels';

type NavItem = {
  to: string;
  label: string;
  icon: React.ReactNode;
  moduleId: string | null;
  /** Modelos de negocio que ven este ítem. Sin valor: todos. */
  models?: readonly BusinessModelId[];
  /** Módulo aún no construido: se marca «Pronto». */
  soon?: boolean;
  /** Subtítulo dentro del grupo: se muestra antes del primer ítem que lo lleva. */
  section?: string;
  /** En productos físicos: variantes que lo ven. Sin valor: las dos. */
  variants?: readonly PhysicalVariantId[];
  /** Solo lo ve el dueño de la herramienta (cavimo25@gmail.com) dentro de su empresa Raizko. */
  founderOnly?: boolean;
  /** Administración de Kovo: solo el dueño de la herramienta, y solo dentro de la empresa Kovo. */
  kovoOrgOnly?: boolean;
};

/** Empresa «Kovo» (id 14): ahí viven los usuarios registrados y el contenido del inicio de la plataforma. */
const KOVO_ORG_ID = 14;
const FISICO: readonly BusinessModelId[] = ['fisico'];
const NO_FISICO: readonly BusinessModelId[] = ['servicio', 'plataforma', 'coaching'];
/** Las empresas de cualquier modelo (no el espacio personal): integraciones y equipo son de empresa. */
const EMPRESA: readonly BusinessModelId[] = ['fisico', 'servicio', 'plataforma', 'coaching'];
const PERSONAL: readonly BusinessModelId[] = ['personal'];

/** Ítem de un módulo que aún no existe: abre /pronto/:slug. */
function soonItem(slug: string, icon: React.ReactNode, models: readonly BusinessModelId[]): NavItem {
  const mod = UPCOMING_MODULES[slug];
  return { to: `/pronto/${slug}`, label: mod ? mod.label : slug, icon, moduleId: null, models, soon: true };
}

/** Nombre del grupo de operación según el modelo (en físicos no se usa: tienen Logística e Inventario). */
const OPERACION_LABEL: Record<BusinessModelId, string> = {
  fisico: 'Operación',
  servicio: 'Operación',
  plataforma: 'Usuarios',
  coaching: 'Alumnos',
  personal: 'Operación',
};

const SIDEBAR_MINI_KEY = 'kovo_menu_contraido';

const MODEL_SUBTITLE: Record<BusinessModelId, string> = {
  fisico: 'Productos físicos',
  servicio: 'Servicios',
  plataforma: 'Plataforma',
  coaching: 'Cursos y coaching',
  personal: 'Espacio personal',
};

/** Encabezado del Panel, de lado a lado. */
function PanelHeader() {
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '14px 24px',
        background: ds.bgCard,
        borderBottom: `1px solid ${ds.borderSide}`,
      }}
    >
      <img src="/brand/kovo-icon-512.png" alt="" width={42} height={42} />
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, lineHeight: 1.1, color: ds.textPrimary }}>Kovo</h1>
        <p style={{ margin: '3px 0 0', fontSize: 14, color: ds.textSecondary }}>Controla tus empresas en un solo lugar.</p>
      </div>
    </header>
  );
}

function SidebarNav({ mobile }: { mobile: boolean }) {
  const { canManageOrg, canAccessModule, user, organization } = useAuth();
  const branding = useOrgBranding(organization?.id);
  const location = useLocation();
  const canViewRegisteredUsers = String(user?.email || '').trim().toLowerCase() === 'cavimo25@gmail.com';
  const isKovoOrg = canViewRegisteredUsers && Number(organization?.id) === KOVO_ORG_ID;
  const isRaizkoOrg = canViewRegisteredUsers && Number(organization?.id) === 13;
  const [collapsed, setCollapsed] = useState(
    () => typeof localStorage !== 'undefined' && localStorage.getItem(SIDEBAR_MINI_KEY) === '1',
  );
  const businessModel = normalizeBusinessModel(organization?.business_model);
  const physicalVariant = normalizePhysicalVariant(organization?.physical_variant);
  const isDropshipping = businessModel === 'fisico' && physicalVariant === 'dropshipping';

  const group1: NavItem[] = [
    // Productos físicos: sin pantalla de inicio; al abrir la app se entra al Tablero de marketing.
    { to: '/inicio', label: 'Inicio', icon: <IconLayout />, moduleId: 'dashboard', models: NO_FISICO },
  ];

  const ventas: NavItem[] = [
    { to: '/pedidos', label: 'Pedidos', icon: <IconCart />, moduleId: 'pedidos', models: FISICO },
    soonItem('agenda', <IconCalendar />, ['servicio']),
    { to: '/venta/servicios', label: 'Venta · Inicio', icon: <IconLayout />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/venta/servicios/pipeline', label: '1 · Pipeline', icon: <IconFunnel />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/venta/servicios/seguimiento', label: '2 · Seguimiento', icon: <IconCalendar />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/venta/servicios/propuestas', label: '3 · Propuestas y cierre', icon: <IconPencil />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/venta/servicios/objeciones', label: '4 · Objeciones y guion', icon: <IconUsers />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/venta/servicios/resultados', label: '5 · Resultados de venta', icon: <IconTrendingUp />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/cobros-proyectos', label: 'Cobros de proyectos', icon: <IconTrendingUp />, moduleId: null, models: ['servicio'] },
    { to: '/suscripciones', label: 'Suscripciones e ingresos', icon: <IconRefresh />, moduleId: null, models: ['plataforma'] },
    { to: '/ventas-cursos', label: 'Ventas de cursos', icon: <IconUsers />, moduleId: null, models: ['coaching'] },
    soonItem('llamadas-venta', <IconCalendar />, ['coaching']),
    // Productos físicos: el ciclo de WhatsApp se mide en el tablero de marketing.
    { to: '/embudo-whatsapp', label: 'Ciclo WhatsApp', icon: <IconFunnel />, moduleId: 'embudo_whatsapp', models: NO_FISICO },
  ];
  // Productos físicos: un tablero por canal de venta; el detalle (campañas, ciclos de venta, productos) se abre desde ahí.
  const marketing: NavItem[] = [
    { to: '/marketing/tablero', label: 'Tablero', icon: <IconLayout />, moduleId: 'embudos_venta', models: FISICO },
    { to: '/marketing/servicios/cerebro', label: 'ADN de marca', icon: <IconLayout />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/marketing/servicios/recomiendame', label: 'Recomiéndame todo', icon: <IconTrendingUp />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/marketing/servicios/agentico', label: 'Inicio', icon: <IconLayout />, moduleId: 'embudos_venta', models: ['servicio'], section: 'Sistema agéntico' },
    { to: '/marketing/servicios/agentico/agentes', label: 'Agentes', icon: <IconShield />, moduleId: 'embudos_venta', models: ['servicio'], section: 'Sistema agéntico' },
    { to: '/marketing/servicios/agentico/ejecucion', label: 'Ejecución', icon: <IconRefresh />, moduleId: 'embudos_venta', models: ['servicio'], section: 'Sistema agéntico' },
    { to: '/marketing/servicios/agentico/revision', label: 'Revisión técnica', icon: <IconSettings />, moduleId: 'embudos_venta', models: ['servicio'], section: 'Sistema agéntico' },
    { to: '/marketing/servicios/creativos', label: 'Creativos', icon: <IconMegaphone />, moduleId: 'embudos_venta', models: ['servicio'], section: 'Creativo' },
    { to: '/marketing/servicios/motor', label: 'Motor creativo', icon: <IconTarget />, moduleId: 'embudos_venta', models: ['servicio'], section: 'Creativo' },
    { to: '/marketing/servicios/produccion', label: 'Producción creativa', icon: <IconPencil />, moduleId: 'embudos_venta', models: ['servicio'], section: 'Creativo' },
    { to: '/meta-ads', label: 'Campañas Meta', icon: <IconMegaphone />, moduleId: 'meta_ads', models: ['plataforma', 'coaching'] },
    { to: '/embudos', label: 'Ciclos de venta', icon: <IconTrendingUp />, moduleId: 'embudos_venta', models: ['plataforma', 'coaching'] },
    soonItem('adquisicion', <IconTarget />, ['plataforma']),
    soonItem('lanzamientos', <IconTrendingUp />, ['coaching']),
  ];
  // Productos físicos: se abre directo el reporte de Dropi.
  const logistica: NavItem[] = [
    { to: '/reporte-2-dropi', label: 'Reporte Dropi', icon: <IconTruck />, moduleId: 'reporte_2_dropi', models: FISICO },
  ];
  // Dropshipping: productos con sus costos. Producto propio: el stock que lleva Shopify.
  const inventario: NavItem[] = [
    {
      to: '/inventario',
      label: isDropshipping ? 'Productos y costos' : 'Stock Shopify',
      icon: <IconPackage />,
      moduleId: 'inventario',
      models: FISICO,
    },
  ];
  // Servicios: automatizaciones entre la agenda, el CRM y el correo.
  const automatizacion: NavItem[] = [
    { to: '/automatizacion/crm-pancake', label: 'Conectar CRM Pancake', icon: <IconRefresh />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/automatizacion/correos', label: 'Correos automáticos', icon: <IconRefresh />, moduleId: 'embudos_venta', models: ['servicio'] },
  ];
  const operacion: NavItem[] = [
    { to: '/proyectos-en-curso', label: 'Proyectos en curso', icon: <IconLayout />, moduleId: null, models: ['servicio'] },
    { to: '/organigrama', label: 'Organigrama', icon: <IconUsers />, moduleId: null, models: NO_FISICO },
    soonItem('activacion', <IconTarget />, ['plataforma']),
    soonItem('usuarios-activos', <IconUsers />, ['plataforma']),
    soonItem('cancelaciones', <IconRefresh />, ['plataforma']),
    soonItem('soporte', <IconUser />, ['plataforma']),
    soonItem('alumnos', <IconUsers />, ['coaching']),
  ];
  const finanzas: NavItem[] = [
    { to: '/finanzas/tablero', label: 'Operación y rentabilidad', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO },
    { to: '/finanzas/estado-resultados', label: 'Estado de resultado', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO },
    { to: '/analisis-producto', label: 'Utilidad por producto', icon: <IconProduct />, moduleId: 'analisis_producto', models: FISICO },
    { to: '/finanzas/gastos-fijos', label: 'Gastos fijos', icon: <IconCalendar />, moduleId: 'ganancia_diaria', models: FISICO },
    { to: '/finanzas/comparativo', label: 'Comparativo por fuente', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO },
    { to: '/finanzas/gastos-mes', label: 'Gastos del mes', icon: <IconCalendar />, moduleId: 'ganancia_diaria', models: FISICO },
    { to: '/finanzas/costos', label: 'Costos y pasarelas', icon: <IconCalculadora />, moduleId: 'ganancia_diaria', models: FISICO },
    { to: '/comision-ventas', label: 'Comisiones', icon: <IconUsers />, moduleId: 'comision_ventas', models: FISICO },
    { to: '/ganancia-diaria', label: 'Utilidad diaria estimada', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['dropshipping'] },
    soonItem('estado-resultados', <IconTrendingUp />, NO_FISICO),
    // Espacio personal: el módulo Finanzas de «Carlos Viloria».
    { to: '/personal/resumen', label: 'Resumen', icon: <IconLayout />, moduleId: null, models: PERSONAL, section: 'Panorama' },
    { to: '/personal/movimientos', label: 'Movimientos', icon: <IconCart />, moduleId: null, models: PERSONAL, section: 'Panorama' },
    { to: '/personal/presupuesto', label: 'Presupuesto', icon: <IconTarget />, moduleId: null, models: PERSONAL, section: 'Planeación' },
    { to: '/personal/suscripciones', label: 'Gastos fijos y suscripciones', icon: <IconRefresh />, moduleId: null, models: PERSONAL, section: 'Planeación' },
    { to: '/personal/plantillas', label: 'Plantillas de análisis', icon: <IconTrendingUp />, moduleId: null, models: PERSONAL, section: 'Análisis' },
    { to: '/personal/cuentas', label: 'Cuentas e integraciones', icon: <IconShare />, moduleId: null, models: PERSONAL, section: 'Ajustes' },
    { to: '/personal/reglas', label: 'Categorías y reglas', icon: <IconSettings />, moduleId: null, models: PERSONAL, section: 'Ajustes' },
  ];
  // Espacio personal: Salud llegará como otro módulo, con su propio grupo.
  const salud: NavItem[] = [soonItem('salud', <IconUser />, PERSONAL)];
  // En producto propio solo se ven Base de pedidos y Utilidad diaria estimada.
  const control: NavItem[] = [
    { to: '/control/plan', label: 'Meta y presupuesto', icon: <IconTarget />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['dropshipping'], section: 'Planeación y presupuesto' },
    { to: '/control/costeo', label: 'Costeo de productos', icon: <IconCalculadora />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['dropshipping'], section: 'Planeación y presupuesto' },
    { to: '/control/equilibrio', label: 'Punto de equilibrio', icon: <IconTarget />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['dropshipping'], section: 'Planeación y presupuesto' },
    { to: '/control/gastos', label: 'Gastos fijos y administración', icon: <IconCalculadora />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['dropshipping'], section: 'Planeación y presupuesto' },
    { to: '/control/pedidos', label: 'Base de pedidos', icon: <IconCart />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Registro de operaciones' },
    { to: '/control/precio-flete', label: 'Precio y flete por producto', icon: <IconCalculadora />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['propio'], section: 'Costos' },
    { to: '/control/avance', label: 'Avance y rentabilidad', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['dropshipping'], section: 'Control presupuestal' },
    { to: '/control/resultados', label: 'Estado de resultados', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['dropshipping'], section: 'Análisis de resultados' },
    { to: '/ganancia-diaria', label: 'Utilidad diaria estimada', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['propio'], section: 'Análisis de resultados' },
    { to: '/control/reglas', label: 'Reglas de cálculo', icon: <IconSettings />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['dropshipping'], section: 'Ajustes' },
  ];
  const herramientas: NavItem[] = [
    // En producto propio no se muestra Herramientas: la calculadora es solo para dropshipping.
    { to: '/calculadora-cod', label: 'Calculadora contra entrega', icon: <IconCalculadora />, moduleId: 'calculadora_cod', models: FISICO, variants: ['dropshipping'] },
    soonItem('calculadora-precio', <IconCalculadora />, ['servicio']),
    soonItem('calculadora-ltv', <IconCalculadora />, ['plataforma']),
    soonItem('calculadora-lanzamiento', <IconCalculadora />, ['coaching']),
    { to: '/archivos', label: 'Archivos', icon: <IconLayout />, moduleId: null, founderOnly: true },
  ];
  const integraciones: NavItem[] = [
    { to: '/canales?tab=shopify', label: 'Conexión Shopify', icon: <IconShare />, moduleId: 'canales', models: EMPRESA },
    { to: '/conexion-meta', label: 'Conexión con Meta', icon: <IconMegaphone />, moduleId: 'meta_ads', models: EMPRESA },
    { to: '/conexion-pancake', label: 'Conexión Pancake', icon: <IconShare />, moduleId: 'embudo_whatsapp', models: EMPRESA },
  ];
  const configuracion: NavItem[] = [
    { to: '/profile', label: 'Cuenta', icon: <IconUser />, moduleId: null },
    { to: '/settings', label: 'Empresa', icon: <IconSettings />, moduleId: null, models: EMPRESA },
    { to: '/permisos', label: 'Permisos', icon: <IconShield />, moduleId: null, models: EMPRESA },
    { to: '/sistema', label: 'Estado del sistema', icon: <IconShield />, moduleId: null, kovoOrgOnly: true },
    { to: '/admin/dashboard-content', label: 'Contenido inicio', icon: <IconLayout />, moduleId: null, kovoOrgOnly: true },
    { to: '/admin/comprobantes', label: 'Comprobantes de acceso', icon: <IconShield />, moduleId: null, kovoOrgOnly: true },
  ];

  const visibleByAccess = (items: NavItem[]) =>
    items.filter(
      (it) =>
        (!it.founderOnly || isRaizkoOrg) &&
        (!it.kovoOrgOnly || isKovoOrg) &&
        !financeHidden(organization, it.to) &&
        (!it.models || it.models.includes(businessModel)) &&
        (!it.variants || (businessModel === 'fisico' && it.variants.includes(physicalVariant))) &&
        (it.moduleId === null || canAccessModule(it.moduleId)),
    );
  const group1Visible = visibleByAccess(group1);
  const ventasVisible = visibleByAccess(ventas);
  const marketingVisible = visibleByAccess(marketing);
  const finanzasVisible = visibleByAccess(finanzas);
  const controlVisible = visibleByAccess(control);
  const logisticaVisible = visibleByAccess(logistica);
  const inventarioVisible = visibleByAccess(inventario);
  const operacionVisible = visibleByAccess(operacion);
  const automatizacionVisible = visibleByAccess(automatizacion);
  const herramientasVisible = visibleByAccess(herramientas);
  const saludVisible = visibleByAccess(salud);
  const integracionesVisible = visibleByAccess(integraciones);
  const configuracionVisible = visibleByAccess(configuracion);

  // Empresa y Equipo y permisos son solo para el dueño y los administradores.
  if (!canManageOrg) {
    for (const path of ['/settings', '/permisos']) {
      const idx = configuracionVisible.findIndex((x) => x.to === path);
      if (idx >= 0) configuracionVisible.splice(idx, 1);
    }
  }

  const linkStyle = (isActive: boolean): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    margin: '0 10px',
    padding: '8px 10px',
    borderRadius: 8,
    border: 'none',
    cursor: 'pointer',
    textAlign: 'left',
    fontSize: 13,
    textDecoration: 'none',
    fontWeight: isActive ? 600 : 500,
    background: isActive ? ds.brandBg : 'transparent',
    color: isActive ? ds.brand : ds.textSecondary,
  });

  const renderItem = (item: NavItem) => {
    const [targetPath, targetSearch = ''] = item.to.split('?');
    const currentSearch = String(location.search || '').replace(/^\?/, '');
    const isPathActive = location.pathname === targetPath || (targetPath === '/marketing/servicios/agentico' && location.pathname.startsWith('/marketing/servicios/agentico/flujo'));
    const isActive = targetSearch ? isPathActive && currentSearch === targetSearch : isPathActive;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        className="kovo-sidebar-link"
        end
        style={linkStyle(isActive)}
      >
        <span style={{ color: 'inherit', display: 'flex' }}>{item.icon}</span>
        <span style={{ flex: 1 }}>{item.label}</span>
        {item.soon ? (
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: ds.textMuted,
              border: `1px solid ${ds.borderSide}`,
              borderRadius: 999,
              padding: '1px 7px',
              flexShrink: 0,
            }}
          >
            Pronto
          </span>
        ) : null}
      </NavLink>
    );
  };

  if (mobile) {
    const mobileNav: NavItem[] = [
      group1Visible[0],
      ventasVisible.find((it) => !it.soon),
      marketingVisible[0],
      finanzasVisible[0],
      { to: '/panel', label: 'Panel', icon: <IconLayout />, moduleId: null },
      { to: '/profile', label: 'Cuenta', icon: <IconUser />, moduleId: null },
    ].filter((it): it is NavItem => Boolean(it));
    return (
      <nav
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 50,
          background: ds.bgCard,
          borderTop: `1px solid ${ds.borderSide}`,
          display: 'flex',
          justifyContent: 'space-around',
          padding: '8px 4px calc(8px + env(safe-area-inset-bottom))',
        }}
      >
        {mobileNav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/inicio'}
            style={({ isActive }) => ({
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              fontSize: 10,
              fontWeight: isActive ? 600 : 500,
              color: isActive ? ds.brand : ds.textMuted,
              textDecoration: 'none',
              padding: '4px 8px',
            })}
          >
            <span style={{ display: 'flex' }}>{item.icon}</span>
            <span style={{ maxWidth: 56, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {item.label}
            </span>
          </NavLink>
        ))}
      </nav>
    );
  }

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      try {
        localStorage.setItem(SIDEBAR_MINI_KEY, v ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !v;
    });
  };

  // En el Panel no hay módulos (son de una empresa): solo «Panel» y la cuenta.
  if (location.pathname === '/panel') {
    return (
      <aside
        style={{
          width: 'var(--sidebar-width)',
          flexShrink: 0,
          background: ds.bgApp,
          borderRight: `1px solid ${ds.borderSide}`,
          padding: '20px 0 32px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', marginBottom: 4 }}>
          {renderItem({ to: '/panel', label: 'Panel', icon: <IconLayout />, moduleId: null })}
        </div>
        <div style={{ marginTop: 16, paddingTop: 20, borderTop: `1px solid ${ds.borderSide}` }}>
          <AccountHeader />
        </div>
      </aside>
    );
  }

  const business: SideMenuGroup[] = [
    { id: 'marketing', label: 'Marketing', items: marketingVisible },
    { id: 'ventas', label: 'Ventas', items: ventasVisible },
    { id: 'automatizacion', label: 'Automatización de procesos', items: automatizacionVisible },
    { id: 'logistica', label: 'Logística', items: logisticaVisible },
    { id: 'inventario', label: isDropshipping ? 'Productos' : 'Inventario', items: inventarioVisible },
    { id: 'operacion', label: OPERACION_LABEL[businessModel], items: operacionVisible },
    { id: 'control', label: 'Control de gestión', items: controlVisible },
    { id: 'finanzas', label: 'Finanzas', items: finanzasVisible },
    { id: 'salud', label: 'Salud', items: saludVisible },
  ];
  const system: SideMenuGroup[] = [
    { id: 'herramientas', label: 'Herramientas', items: herramientasVisible },
    {
      id: 'integraciones',
      label: 'Integraciones',
      items: integracionesVisible.length
        // Cada conexión se abre desde esa pantalla: en el menú solo va la entrada general.
        ? [{ to: '/integraciones', label: 'Todas las integraciones', icon: <IconShare />, moduleId: null } as NavItem]
        : [],
    },
    { id: 'configuracion', label: 'Configuración', items: configuracionVisible },
  ];

  return (
    <SideMenu
      orgName={organization?.name}
      orgSubtitle={MODEL_SUBTITLE[businessModel]}
      logo={branding?.logo_data_url}
      photo={organization?.business_model === 'personal' ? { hasPhoto: Boolean(branding?.has_own_logo) } : null}
      top={[{ to: '/panel', label: 'Panel', icon: <IconLayout />, moduleId: null } as NavItem, ...group1Visible]}
      sections={[
        { label: businessModel === 'personal' ? 'Mi espacio' : 'El negocio', groups: business },
        { label: 'Sistema', groups: system },
      ]}
      collapsed={collapsed}
      onToggle={toggleCollapsed}
    />
  );
}

export function AppShell() {
  const [mobile, setMobile] = useState(false);
  const [subscription, setSubscription] = useState<SubscriptionStatusPayload | null>(null);
  const [choosing, setChoosing] = useState(() => sessionStorage.getItem(CHOOSE_COMPANY_KEY) === '1');
  const location = useLocation();
  const { user, organization, canManageOrg, canAccessModule } = useAuth();
  const [subscriptionTick, setSubscriptionTick] = useState(0);
  const [newCompanySeen, setNewCompanySeen] = useState(false);
  const [headerText, setHeaderText] = useState<ModuleHeaderText | null>(null);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const ownHeader = hasOwnHeader(location.pathname);
  const headerApi = useMemo(
    () => (ownHeader ? null : { slot: headerSlot, register: setHeaderText }),
    [ownHeader, headerSlot],
  );

  // El modo oscuro solo vale dentro de la app; las páginas públicas (login, precios…) van siempre en claro.
  useEffect(() => {
    applyTheme(getStoredTheme());
    return () => applyTheme('light');
  }, []);
  const isBypassUser = String(user?.email || '').trim().toLowerCase() === 'cavimo25@gmail.com';

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const fn = () => setMobile(mq.matches);
    fn();
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const isPersonalSpace = organization?.business_model === 'personal';
  useEffect(() => {
    // El espacio personal no tiene Meta ni utilidad de empresa: no hay nada que precargar.
    if (!getStoredToken() || isPersonalSpace) return;
    // Priorizar dato crítico para Inicio (utilidad / KPIs) desde el arranque.
    void apiFetch('/api/ganancia-diaria/series?meta_period=3d').catch(() => {
      /* warmup best-effort */
    });
    const runWarmup = () => {
      const warmupPaths = [
        '/api/meta/ctr-compare?period=ayer',
        '/api/meta/insights?period=ayer&level=campaigns',
        '/api/meta/selected-ad-accounts',
      ];
      for (const path of warmupPaths) {
        void apiFetch(path).catch(() => {
          /* prefetch best-effort */
        });
      }
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(runWarmup, { timeout: 1800 });
      return () => window.cancelIdleCallback(id);
    }
    const t = window.setTimeout(runWarmup, 900);
    return () => window.clearTimeout(t);
  }, [isPersonalSpace]);

  useEffect(() => {
    if (!getStoredToken()) return;
    let cancelled = false;
    const refreshSubscription = async () => {
      try {
        const nonce = Date.now();
        const res = await apiFetch(`/api/subscription/status?path=${encodeURIComponent(location.pathname)}&t=${nonce}`);
        if (!res.ok) return;
        const data = (await res.json()) as SubscriptionStatusPayload;
        if (!cancelled) setSubscription(data);
      } catch {
        /* ignore subscription transient errors */
      }
    };
    void refreshSubscription();
    return () => {
      cancelled = true;
    };
  }, [location.pathname, subscriptionTick]);

  // Avisos de capacidad y fallos: solo el dueño de la herramienta, dentro de su empresa Kovo.
  const showSystemBell = isBypassUser && Number(organization?.id) === KOVO_ORG_ID;

  // Empresa recién registrada: primero se configura (no en el Panel ni en la cuenta).
  const needsSetup = Boolean(organization?.needs_setup) && !['/panel', '/profile'].includes(location.pathname);

  const inCompany = !['/panel', '/profile'].includes(location.pathname);
  // Paso 2: empresa que nunca se ha pagado. No se sigue sin el método de pago.
  const needsActivation =
    inCompany &&
    canManageOrg &&
    subscription != null &&
    (subscription.paymentPending === true ||
      (!isBypassUser && !subscription.canAccess && !subscription.trialEndsAt && !subscription.subscriptionExpiresAt));
  // Paso 4: al confirmar Whop, felicitación y conexiones.
  const showCreated =
    !needsSetup &&
    inCompany &&
    !newCompanySeen &&
    subscription?.canAccess === true &&
    organization != null &&
    localStorage.getItem(NEW_COMPANY_KEY) === String(organization.id);

  const isExpired =
    !isBypassUser && subscription != null && (!subscription.canAccess || subscription.status === 'expired');

  // Tras iniciar sesión, primero el panel de empresas.
  if (choosing) return <EntryGate onDone={() => setChoosing(false)} />;
  if (needsActivation) return <ActivateCompany onRefresh={() => setSubscriptionTick((n) => n + 1)} />;
  // Paso 3, ya pagado. Mientras llega el estado del plan, pantalla en negro para no parpadear.
  if (needsSetup && subscription == null) return <FullScreen />;
  if (needsSetup && subscription?.canAccess) return <BusinessSetup paid={!isBypassUser} />;

  const onPanel = location.pathname === '/panel';
  const headerMeta = moduleHeaderMeta(location.pathname);
  const showModuleHeader = !ownHeader && !showCreated && !isExpired && Boolean(headerMeta || headerText);

  return (
    <ModuleHeaderContext.Provider value={headerApi}>
    <div className="kovo-app" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', width: '100%' }}>
      {onPanel ? <PanelHeader /> : null}
      <div style={{ display: 'flex', flex: 1 }}>
      {!mobile ? <SidebarNav mobile={false} /> : null}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          paddingBottom: mobile ? 72 : 0,
        }}
      >
        {showModuleHeader ? (
          <ModuleHeaderBar meta={headerMeta} text={headerText} mobile={mobile} slotRef={setHeaderSlot} />
        ) : null}
        <main
          style={{
            flex: 1,
            background: ds.bgApp,
            padding: mobile ? '24px 16px 24px' : 'var(--main-padding-y) var(--main-padding-x)',
            overflow: 'auto',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: '100%' }}>
            {showSystemBell ? <SystemBell /> : null}
            {showCreated ? null : <SubscriptionBanner subscription={subscription} userEmail={user?.email} />}
            {showCreated ? (
              <CompanyCreated
                onDone={() => {
                  localStorage.removeItem(NEW_COMPANY_KEY);
                  setNewCompanySeen(true);
                }}
              />
            ) : isExpired && location.pathname !== '/panel' ? (
              <div
                style={{
                  flex: 1,
                  border: `1px solid ${ds.borderCard}`,
                  borderRadius: 12,
                  background: ds.bgCard,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 20,
                  color: ds.textSecondary,
                  fontSize: 14,
                  textAlign: 'center',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 520, width: '100%' }}>
                  <span>Esta empresa no tiene un plan activo. Actívalo con el botón de arriba o entra en otra de tus empresas.</span>
                  <div style={{ textAlign: 'left' }}>
                    <MyOrganizationsSection />
                  </div>
                </div>
              </div>
            ) : (
              financeHidden(organization, location.pathname) ? (
                <Navigate to={financeFallback(canAccessModule('ganancia_diaria'))} replace />
              ) : (
                <Outlet />
              )
            )}
          </div>
        </main>
      </div>
      </div>
      {mobile ? <SidebarNav mobile /> : null}
    </div>
    </ModuleHeaderContext.Provider>
  );
}

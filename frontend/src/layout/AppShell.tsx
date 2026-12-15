import { Fragment, useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { financeFallback, financeHidden } from '../finanzas';
import { apiFetch, getStoredToken } from '../auth/api';
import SystemBell from '../components/SystemBell';
import SubscriptionBanner, { type SubscriptionStatusPayload } from '../components/SubscriptionBanner';
import { OrgAvatar, PhotoBadge } from '../components/OrgLogo';
import { BusinessSetup, NEW_COMPANY_KEY } from '../components/BusinessSetup';
import { CompanyCreated } from '../components/CompanyCreated';
import { ActivateCompany } from '../components/ActivateCompany';
import { CHOOSE_COMPANY_KEY, EntryGate } from '../components/EntryGate';
import { FullScreen } from '../components/FullScreen';
import { AccountHeader, MyOrganizationsSection } from '../components/OrgSwitcher';
import { useOrgBranding } from '../utils/orgBranding';
import { ds } from '../design-system/ds';
import { applyTheme, getStoredTheme } from '../theme/themeMode';
import {
  IconCalculadora,
  IconCalendar,
  IconCart,
  IconChevronDown,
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
type CollapsibleGroupId =
  | 'ventas'
  | 'marketing'
  | 'logistica'
  | 'inventario'
  | 'operacion'
  | 'control'
  | 'finanzas'
  | 'herramientas'
  | 'salud'
  | 'integraciones'
  | 'configuracion'
  | 'kovo';
type CollapseState = Record<CollapsibleGroupId, boolean>;
const SIDEBAR_COLLAPSE_KEY = 'kovo_sidebar_collapsed_v1';
/** Rutas que se marcan como «Integraciones» en el menú (tablero + pantallas de cada conexión). */
const INTEGRATION_PATHS = ['/integraciones', '/canales', '/conexion-meta', '/conexion-pancake', '/conexion-pancake-crm', '/conexion-dominio'];
const defaultExpandedState: CollapseState = {
  ventas: true,
  marketing: true,
  logistica: true,
  inventario: true,
  operacion: true,
  control: true,
  finanzas: true,
  herramientas: true,
  salud: true,
  integraciones: true,
  configuracion: true,
  kovo: true,
};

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

function readCollapseState(): CollapseState {
  try {
    const raw = localStorage.getItem(SIDEBAR_COLLAPSE_KEY);
    if (!raw) return { ...defaultExpandedState };
    const parsed = JSON.parse(raw) as Partial<CollapseState>;
    return { ...defaultExpandedState, ...parsed };
  } catch {
    return { ...defaultExpandedState };
  }
}

const SIDEBAR_MINI_KEY = 'kovo_menu_contraido';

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
  const [expanded, setExpanded] = useState<CollapseState>(() =>
    typeof localStorage !== 'undefined' ? readCollapseState() : { ...defaultExpandedState },
  );

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, JSON.stringify(expanded));
    } catch {
      /* ignore */
    }
  }, [expanded]);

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
    { to: '/marketing/servicios', label: 'Marketing · Inicio', icon: <IconLayout />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/marketing/servicios/estrategia', label: '1 · Estrategia', icon: <IconTarget />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/marketing/servicios/inteligencia', label: '2 · Inteligencia de mercado', icon: <IconFunnel />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/marketing/servicios/produccion', label: '3 · Producción creativa', icon: <IconPencil />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/marketing/servicios/resultados', label: '4 · Resultados', icon: <IconTrendingUp />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/marketing/servicios/pruebas', label: '5 · Pruebas y aprendizajes', icon: <IconRefresh />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/marketing/servicios/traspaso', label: '6 · Traspaso a Venta', icon: <IconUsers />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/embudo/servicios', label: 'Embudo completo', icon: <IconFunnel />, moduleId: 'embudos_venta', models: ['servicio'] },
    { to: '/meta-ads', label: 'Campañas Meta', icon: <IconMegaphone />, moduleId: 'meta_ads', models: NO_FISICO },
    { to: '/embudos', label: 'Ciclos de venta', icon: <IconTrendingUp />, moduleId: 'embudos_venta', models: NO_FISICO },
    soonItem('adquisicion', <IconTarget />, ['plataforma']),
    soonItem('lanzamientos', <IconTrendingUp />, ['coaching']),
  ];
  // Productos físicos: tablero con plataformas conectadas, registro manual y complementario.
  const logistica: NavItem[] = [
    { to: '/logistica/tablero', label: 'Tablero', icon: <IconTruck />, moduleId: 'reporte_2_dropi', models: FISICO },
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
  const control: NavItem[] = [
    { to: '/control/plan', label: 'Meta y presupuesto', icon: <IconTarget />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Planeación y presupuesto' },
    { to: '/control/costeo', label: 'Costeo de productos', icon: <IconCalculadora />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Planeación y presupuesto' },
    { to: '/control/equilibrio', label: 'Punto de equilibrio', icon: <IconTarget />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Planeación y presupuesto' },
    { to: '/control/gastos', label: 'Gastos fijos y administración', icon: <IconCalculadora />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Planeación y presupuesto' },
    { to: '/control/pedidos', label: 'Base de pedidos', icon: <IconCart />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Registro de operaciones' },
    { to: '/control/avance', label: 'Avance y rentabilidad', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Control presupuestal' },
    { to: '/control/resultados', label: 'Estado de resultados', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Análisis de resultados' },
    { to: '/ganancia-diaria', label: 'Utilidad diaria estimada', icon: <IconTrendingUp />, moduleId: 'ganancia_diaria', models: FISICO, variants: ['propio'], section: 'Análisis de resultados' },
    { to: '/control/reglas', label: 'Reglas de cálculo', icon: <IconSettings />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Ajustes' },
    { to: '/control/campanas', label: 'Campañas de Meta', icon: <IconMegaphone />, moduleId: 'ganancia_diaria', models: FISICO, section: 'Ajustes' },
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

  const divider = (
    <hr
      style={{
        border: 'none',
        borderTop: `0.5px solid ${ds.borderSide}`,
        margin: '12px 12px 10px',
        opacity: 0.75,
      }}
    />
  );

  const toggleGroup = (id: CollapsibleGroupId) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderItem = (item: NavItem) => {
    const [targetPath, targetSearch = ''] = item.to.split('?');
    const currentSearch = String(location.search || '').replace(/^\?/, '');
    const isPathActive = location.pathname === targetPath;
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

  const renderCollapsibleGroup = (
    id: CollapsibleGroupId,
    label: string,
    icon: React.ReactNode,
    items: NavItem[],
    opts?: { adminBadge?: boolean },
  ) => {
    if (!items.length) return null;
    return (
      <div key={id} style={{ marginTop: 2 }}>
        <button
          type="button"
          onClick={() => toggleGroup(id)}
          style={{
            width: 'calc(100% - 20px)',
            margin: '0 10px',
            border: 'none',
            borderRadius: 8,
            background: 'transparent',
            color: ds.textSecondary,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '9px 10px',
            cursor: 'pointer',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span style={{ display: 'inline-flex' }}>{icon}</span>
            {label}
            {opts?.adminBadge ? (
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: ds.brand,
                  background: ds.brandBg,
                  borderRadius: 999,
                  padding: '2px 7px',
                  letterSpacing: 0.2,
                  textTransform: 'lowercase',
                }}
              >
                admin
              </span>
            ) : null}
          </span>
          <span
            style={{
              display: 'inline-flex',
              transform: expanded[id] ? 'rotate(0deg)' : 'rotate(-90deg)',
              transition: 'transform 160ms ease',
            }}
          >
            <IconChevronDown size={14} />
          </span>
        </button>
        <div
          style={{
            display: 'grid',
            gridTemplateRows: expanded[id] ? '1fr' : '0fr',
            opacity: expanded[id] ? 1 : 0,
            transform: expanded[id] ? 'translateY(0)' : 'translateY(-4px)',
            transition: 'grid-template-rows 180ms ease, opacity 160ms ease, transform 180ms ease',
          }}
        >
          <div style={{ overflow: 'hidden' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {items.map((item, i) => (
                <Fragment key={item.to}>
                  {item.section && item.section !== items[i - 1]?.section ? (
                    <span style={{ margin: '8px 20px 2px', fontSize: 11, fontWeight: 600, color: ds.textMuted }}>{item.section}</span>
                  ) : null}
                  {renderItem(item)}
                </Fragment>
              ))}
            </div>
          </div>
        </div>
      </div>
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

  const onPanel = location.pathname === '/panel';

  const groups = (
    [
      ['ventas', 'Ventas', <IconCart />, ventasVisible],
      ['marketing', 'Marketing', <IconMegaphone />, marketingVisible],
      ['logistica', 'Logística', <IconTruck />, logisticaVisible],
      ['inventario', isDropshipping ? 'Productos' : 'Inventario', <IconPackage />, inventarioVisible],
      ['operacion', OPERACION_LABEL[businessModel], <IconUsers />, operacionVisible],
      ['control', 'Control de gestión', <IconTarget />, controlVisible],
      ['finanzas', 'Finanzas', <IconTrendingUp />, finanzasVisible],
      ['herramientas', 'Herramientas', <IconCalculadora />, herramientasVisible],
      ['salud', 'Salud', <IconUser />, saludVisible],
    ]
  ) as [CollapsibleGroupId, string, React.ReactNode, NavItem[]][];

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
  const toggleBtn: React.CSSProperties = {
    width: 32,
    height: 32,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    border: `1px solid ${ds.borderCard}`,
    background: ds.bgCard,
    color: ds.textPrimary,
    fontSize: 16,
    cursor: 'pointer',
  };

  // Menú contraído: solo iconos. Un grupo se abre al tocar su icono.
  if (collapsed && !onPanel) {
    const miniStyle = (active: boolean): React.CSSProperties => ({
      width: 44,
      height: 40,
      padding: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      border: 'none',
      background: active ? ds.brandBg : 'transparent',
      color: active ? ds.brand : ds.textSecondary,
      textDecoration: 'none',
      cursor: 'pointer',
    });
    const isAt = (to: string) => location.pathname === to.split('?')[0];
    const mini = (item: NavItem, active = isAt(item.to)) => (
      <NavLink key={item.to} to={item.to} title={item.label} aria-label={item.label} style={miniStyle(active)}>
        {item.icon}
      </NavLink>
    );
    return (
      <aside
        style={{
          width: 72,
          flexShrink: 0,
          background: ds.bgApp,
          borderRight: `1px solid ${ds.borderSide}`,
          padding: '14px 0 32px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 4,
          minHeight: '100vh',
        }}
      >
        <button type="button" onClick={toggleCollapsed} title="Abrir menú" aria-label="Abrir menú" style={toggleBtn}>
          »
        </button>
        <div style={{ position: 'relative', margin: '10px 0 12px' }}>
          <NavLink to="/inicio" title={organization?.name || 'Inicio'} style={{ textDecoration: 'none', display: 'block' }}>
            <OrgAvatar logo={branding?.logo_data_url} name={organization?.name} size={44} />
          </NavLink>
          {organization?.business_model === 'personal' ? <PhotoBadge hasPhoto={Boolean(branding?.has_own_logo)} style={{ right: -10, bottom: -10 }} /> : null}
        </div>
        {mini({ to: '/panel', label: 'Panel', icon: <IconLayout />, moduleId: null })}
        {group1Visible.map((it) => mini(it))}
        {groups
          .filter(([, , , items]) => items.length > 0)
          .map(([id, label, icon, items]) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              style={miniStyle(items.some((it) => isAt(it.to)))}
              onClick={() => {
                setExpanded((prev) => ({ ...prev, [id]: true }));
                toggleCollapsed();
              }}
            >
              {icon}
            </button>
          ))}
        {integracionesVisible.length
          ? mini({ to: '/integraciones', label: 'Integraciones', icon: <IconShare />, moduleId: null }, INTEGRATION_PATHS.includes(location.pathname))
          : null}
        {configuracionVisible.length ? (
          <button
            type="button"
            title="Configuración"
            aria-label="Configuración"
            style={miniStyle(configuracionVisible.some((it) => isAt(it.to)))}
            onClick={() => {
              setExpanded((prev) => ({ ...prev, configuracion: true }));
              toggleCollapsed();
            }}
          >
            <IconSettings />
          </button>
        ) : null}
      </aside>
    );
  }

  const panelLink = (
    <div style={{ display: 'flex', flexDirection: 'column', marginBottom: 4 }}>
      {renderItem({ to: '/panel', label: 'Panel', icon: <IconLayout />, moduleId: null })}
    </div>
  );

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
        // En el Panel el encabezado va encima: la barra solo ocupa el alto que queda.
        minHeight: onPanel ? undefined : '100vh',
      }}
    >
      {/* En el Panel la cuenta va debajo de «Panel»; dentro de una empresa manda la empresa. */}
      {onPanel ? (
        <>
          {panelLink}
          <div style={{ marginTop: 16, paddingTop: 20, borderTop: `1px solid ${ds.borderSide}` }}>
            <AccountHeader />
          </div>
        </>
      ) : (
      <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 10px', marginTop: -8 }}>
        <button type="button" onClick={toggleCollapsed} title="Contraer menú" aria-label="Contraer menú" style={toggleBtn}>
          «
        </button>
      </div>
      <div style={{ position: 'relative' }}>
        <NavLink
          to="/inicio"
          title={organization?.name || 'Inicio'}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
            padding: '4px 14px 20px',
            textDecoration: 'none',
          }}
        >
          <OrgAvatar logo={branding?.logo_data_url} name={organization?.name} size={64} />
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: ds.textPrimary,
              textAlign: 'center',
              lineHeight: 1.3,
              wordBreak: 'break-word',
            }}
          >
            {organization?.name || 'Mi empresa'}
          </span>
        </NavLink>
        {organization?.business_model === 'personal' ? <PhotoBadge hasPhoto={Boolean(branding?.has_own_logo)} style={{ top: 50, left: 'calc(50% + 18px)' }} /> : null}
      </div>
      {panelLink}
      </>
      )}
      {/* Los módulos son de una empresa: en el Panel no se muestran. */}
      {onPanel ? null : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {group1Visible.map(renderItem)}
        {groups
          .filter(([, , , items]) => items.length > 0)
          .map(([id, label, icon, items]) => (
            <div key={id}>
              {divider}
              {renderCollapsibleGroup(id, label, icon, items)}
            </div>
          ))}
        {divider}
        {integracionesVisible.length ? (
          <NavLink
            to="/integraciones"
            className="kovo-sidebar-link"
            style={linkStyle(INTEGRATION_PATHS.includes(location.pathname))}
          >
            <span style={{ color: 'inherit', display: 'flex' }}>
              <IconShare />
            </span>
            Integraciones
          </NavLink>
        ) : null}
        {divider}
        {renderCollapsibleGroup('configuracion', 'Configuración', <IconSettings />, configuracionVisible)}
      </div>
      )}
    </aside>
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

  return (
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
  );
}

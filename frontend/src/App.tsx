import { Component, Suspense, lazy, type ErrorInfo, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminRoute } from './auth/AdminRoute';
import { useAuth } from './auth/AuthContext';
import { canAccessPath } from './appModules';
import { normalizeBusinessModel } from './businessModels';
import { ModuleGuard } from './auth/ModuleGuard';
import { PrivateRoute } from './auth/PrivateRoute';
import { AppShell } from './layout/AppShell';
import PedidosOrderEditPage from './pages/PedidosOrderEditPage';

import { CHOOSE_COMPANY_KEY } from './components/EntryGate';
const CanalesPage = lazy(() => import('./pages/CanalesPage'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const InicioPage = lazy(() => import('./pages/InicioEditorialPage'));
const InventarioPage = lazy(() => import('./pages/InventarioPage'));
const AuthLandingPage = lazy(() => import('./pages/AuthLandingPage'));
const HomePage = lazy(() => import('./pages/HomePage'));
const PreciosPage = lazy(() => import('./pages/PreciosPage'));
const MarketingIndicatorsPage = lazy(() => import('./pages/MarketingIndicatorsPage'));
const GastoPublicitarioPage = lazy(() => import('./pages/GastoPublicitarioPage'));
const GananciaDiariaPage = lazy(() => import('./pages/GananciaDiariaPage'));
const CalculadoraCodPage = lazy(() => import('./calculadora-cod/CalculadoraCodPage'));
const PlaneacionVentasLayout = lazy(() => import('./pages/PlaneacionVentas/PlaneacionVentasLayout'));
const ListaMensualPlaneacion = lazy(() => import('./pages/PlaneacionVentas/ListaMensual'));
const DetallePlanPlaneacion = lazy(() => import('./pages/PlaneacionVentas/DetallePlan'));
const ComisionVentasPage = lazy(() => import('./pages/ComisionVentasPage'));
const EstadoResultadoMoticoPage = lazy(() => import('./pages/EstadoResultadoMoticoPage'));
const MetaAdsPage = lazy(() => import('./pages/MetaAdsPage'));
const ConexionMetaPage = lazy(() => import('./pages/ConexionMetaPage'));
const MoticoPage = lazy(() => import('./pages/MoticoPage'));

/** Productos físicos: al abrir la app se entra al Tablero de marketing. Otros modelos: la bienvenida. */
function InicioPorModelo() {
  const { organization, moduleAccess } = useAuth();
  // Sin acceso a Marketing se queda en la bienvenida (evita un bucle con el guardián de módulos).
  if (normalizeBusinessModel(organization?.business_model) === 'personal') {
    return <Navigate to="/personal/resumen" replace />;
  }
  if (normalizeBusinessModel(organization?.business_model) === 'fisico' && canAccessPath(moduleAccess, '/marketing/tablero')) {
    return <Navigate to="/marketing/tablero" replace />;
  }
  return <InicioPage />;
}
const EstadoResultadosPage = lazy(() => import('./pages/fisico/EstadoResultadosPage'));
const GastosFijosPage = lazy(() => import('./pages/fisico/GastosFijosPage'));
const FinanzasCostosPage = lazy(() => import('./pages/fisico/FinanzasCostosPage'));
const GastosMesPage = lazy(() => import('./pages/fisico/GastosMesPage'));
const FinanzasTableroPage = lazy(() => import('./pages/fisico/FinanzasTableroPage'));
const CosteoPage = lazy(() => import('./pages/control/CosteoPage'));
const PrecioFletePage = lazy(() => import('./pages/control/PrecioFletePage'));
const PlanPage = lazy(() => import('./pages/control/PlanPage'));
const EquilibrioPage = lazy(() => import('./pages/control/EquilibrioPage'));
const CreativosPage = lazy(() => import('./pages/marketing/CreativosPage'));
const MkProduccionPage = lazy(() => import('./pages/marketing/MkProduccionPage'));
const MkResultadosPage = lazy(() => import('./pages/marketing/MkResultadosPage'));
const CerebroPage = lazy(() => import('./pages/marketing/CerebroPage'));
const RecomiendamePage = lazy(() => import('./pages/marketing/RecomiendamePage'));
const InicioAgenticoPage = lazy(() => import('./pages/marketing/InicioPage'));
const AgentesPage = lazy(() => import('./pages/marketing/AgentesPage'));
const EjecucionPage = lazy(() => import('./pages/marketing/EjecucionPage'));
const RevisionTecnicaPage = lazy(() => import('./pages/marketing/RevisionTecnicaPage'));
const FlujoLienzoPage = lazy(() => import('./pages/marketing/FlujoLienzoPage'));
const MotorCreativoPage = lazy(() => import('./pages/marketing/MotorCreativoPage'));
const ConexionClaudePage = lazy(() => import('./pages/ConexionClaudePage'));
const ConexionClaudeApiPage = lazy(() => import('./pages/ConexionClaudeApiPage'));
const ConexionKiePage = lazy(() => import('./pages/ConexionKiePage'));
const ConectarClaudePage = lazy(() => import('./pages/ConectarClaudePage'));
const VtInicioPage = lazy(() => import('./pages/venta/VtInicioPage'));
const VtPipelinePage = lazy(() => import('./pages/venta/VtPipelinePage'));
const VtSeguimientoPage = lazy(() => import('./pages/venta/VtSeguimientoPage'));
const VtPropuestasPage = lazy(() => import('./pages/venta/VtPropuestasPage'));
const VtObjecionesPage = lazy(() => import('./pages/venta/VtObjecionesPage'));
const VtResultadosPage = lazy(() => import('./pages/venta/VtResultadosPage'));
const EmbudoCompletoPage = lazy(() => import('./pages/venta/EmbudoCompletoPage'));
const GastosPage = lazy(() => import('./pages/control/GastosPage'));
const AvancePage = lazy(() => import('./pages/control/AvancePage'));
const ResultadosPage = lazy(() => import('./pages/control/ResultadosPage'));
const BasePedidosPage = lazy(() => import('./pages/control/BasePedidosPage'));
const ReglasPage = lazy(() => import('./pages/control/ReglasPage'));
const CampanasPage = lazy(() => import('./pages/control/CampanasPage'));
const FinanzasComparativoPage = lazy(() => import('./pages/fisico/FinanzasComparativoPage'));
const MarketingTableroPage = lazy(() => import('./pages/fisico/MarketingTableroPage'));
const LogisticaManualPage = lazy(() => import('./pages/fisico/LogisticaManualPage'));
const SuscripcionesPage = lazy(() => import('./pages/plataforma/SuscripcionesPage'));
const ConexionWhopPage = lazy(() => import('./pages/plataforma/ConexionWhopPage'));
const CobrosProyectosPage = lazy(() => import('./pages/servicio/CobrosProyectosPage'));
const ProyectosPage = lazy(() => import('./pages/servicio/ProyectosPage'));
const OrganigramaPage = lazy(() => import('./pages/organigrama/OrganigramaPage'));
const VentasCursosPage = lazy(() => import('./pages/coaching/VentasCursosPage'));
const LogisticaComplementarioPage = lazy(() => import('./pages/fisico/LogisticaComplementarioPage'));
const PedidosPage = lazy(() => import('./pages/PedidosPage'));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'));
const TermsPage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.TermsPage })));
const RefundsPage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.RefundsPage })));
const ComprobantesPage = lazy(() => import('./pages/ComprobantesPage'));
const RelacionPagosMoticoPage = lazy(() => import('./pages/RelacionPagosMoticoPage'));
const Profile = lazy(() => import('./pages/Profile'));
const AcceptInvitation = lazy(() => import('./pages/AcceptInvitation'));
const AnalisisProductoPage = lazy(() => import('./pages/AnalisisProductoPage'));
const PedidosPorVariantePage = lazy(() => import('./pages/PedidosPorVariantePage'));
const AdminUsersPage = lazy(() => import('./pages/AdminUsersPage'));
const AdminDashboardContentPage = lazy(() => import('./pages/AdminDashboardContentPage'));
const ReporteDropiPage = lazy(() => import('./pages/ReporteDropiPage'));
const Reporte2DropiPage = lazy(() => import('./pages/Reporte2DropiPage'));
const AdsFunnelPage = lazy(() => import('./pages/AdsFunnelPage'));
const ConexionPancakePage = lazy(() => import('./pages/ConexionPancakePage'));
const ConexionPancakeCrmPage = lazy(() => import('./pages/ConexionPancakeCrmPage'));
const AutomatizacionCrmPage = lazy(() => import('./pages/servicio/AutomatizacionCrmPage'));
const AutomatizacionCorreosPage = lazy(() => import('./pages/servicio/AutomatizacionCorreosPage'));
const IntegracionesPage = lazy(() => import('./pages/IntegracionesPage'));
const ArchivosPage = lazy(() => import('./pages/ArchivosPage'));
const SistemaPage = lazy(() => import('./pages/SistemaPage'));
const ConexionDominioPage = lazy(() => import('./pages/ConexionDominioPage'));
const ConexionDrivePage = lazy(() => import('./pages/ConexionDrivePage'));
const EmbudoWhatsappPage = lazy(() => import('./pages/EmbudoWhatsappPage'));
const EmbudosVentaPage = lazy(() => import('./pages/EmbudosVentaPage'));
const CicloVentaPage = lazy(() => import('./pages/fisico/CicloVentaPage'));
const EstrategiaCreativaPage = lazy(() => import('./pages/EstrategiaCreativaPage'));
const FinanzaPage = lazy(() => import('./pages/FinanzaPage'));
const KipsPage = lazy(() => import('./pages/KipsPage'));
const GastoPublicitarioPorMesPage = lazy(() => import('./pages/GastoPublicitarioPorMesPage'));
const GastoPublicitarioPorProductoPage = lazy(() => import('./pages/GastoPublicitarioPorProductoPage'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const ProximamentePage = lazy(() => import('./pages/ProximamentePage'));
const Settings = lazy(() => import('./pages/Settings'));
const PermisosPage = lazy(() => import('./pages/PermisosPage'));
const UnirsePage = lazy(() => import('./pages/UnirsePage'));
const PanelPage = lazy(() => import('./pages/PanelPage'));
// Espacio personal (Finanzas): cada pantalla se carga solo cuando se abre.
const personalPage = (name: 'ResumenPage' | 'MovimientosPage' | 'PresupuestoPage' | 'SuscripcionesPage' | 'PlantillasPage' | 'CuentasPage' | 'ReglasPage') =>
  lazy(() => import('./pages/personal/PersonalPages').then((m) => ({ default: m[name] })));
const PersonalResumenPage = personalPage('ResumenPage');
const PersonalMovimientosPage = personalPage('MovimientosPage');
const PersonalPresupuestoPage = personalPage('PresupuestoPage');
const PersonalSuscripcionesPage = personalPage('SuscripcionesPage');
const PersonalPlantillasPage = personalPage('PlantillasPage');
const PersonalCuentasPage = personalPage('CuentasPage');
const PersonalReglasPage = personalPage('ReglasPage');
const AdminMetaConnectPage = lazy(() => import('./pages/AdminMetaConnectPage'));

function RootLandingRoute() {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <div style={{ padding: 20 }}>Cargando…</div>;
  if (isAuthenticated) {
    // Abrir Kovo: con dos o más empresas, lo primero es el Panel.
    sessionStorage.setItem(CHOOSE_COMPANY_KEY, '1');
    return <Navigate to="/inicio" replace />;
  }
  return <HomePage />;
}

class RouteErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    console.error('[route-error-boundary]', error, errorInfo);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div style={{ maxWidth: 640, margin: '40px auto', padding: 16 }}>
        <h2 style={{ margin: '0 0 8px' }}>No se pudo cargar esta vista</h2>
        <p style={{ margin: '0 0 12px', color: '#475569' }}>
          Ocurrió un error inesperado. Puedes recargar la página o volver al inicio.
        </p>
        <div style={{ display: 'flex', gap: 12 }}>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ color: '#2563eb', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
          >
            Recargar
          </button>
          <a href="/inicio" style={{ color: '#2563eb', fontWeight: 600 }}>
            Volver al inicio
          </a>
        </div>
      </div>
    );
  }
}

export default function App() {
  return (
    <Suspense fallback={<div style={{ padding: 20 }}>Cargando…</div>}>
      <Routes>
        <Route path="/" element={<RootLandingRoute />} />
        <Route path="/precios" element={<PreciosPage />} />
        <Route path="/login" element={<AuthLandingPage />} />
        <Route path="/register" element={<AuthLandingPage />} />
        <Route path="/aceptar-invitacion" element={<AcceptInvitation />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terminos" element={<TermsPage />} />
        <Route path="/reembolsos" element={<RefundsPage />} />

        <Route element={<PrivateRoute />}>
          <Route path="/conectar-claude/:id" element={<RouteErrorBoundary><ConectarClaudePage /></RouteErrorBoundary>} />
          <Route element={<AppShell />}>
            <Route element={<ModuleGuard />}>
              <Route path="/inicio" element={<InicioPorModelo />} />
              <Route path="/personal/resumen" element={<RouteErrorBoundary><PersonalResumenPage /></RouteErrorBoundary>} />
              <Route path="/personal/movimientos" element={<RouteErrorBoundary><PersonalMovimientosPage /></RouteErrorBoundary>} />
              <Route path="/personal/presupuesto" element={<RouteErrorBoundary><PersonalPresupuestoPage /></RouteErrorBoundary>} />
              <Route path="/personal/suscripciones" element={<RouteErrorBoundary><PersonalSuscripcionesPage /></RouteErrorBoundary>} />
              <Route path="/personal/plantillas" element={<RouteErrorBoundary><PersonalPlantillasPage /></RouteErrorBoundary>} />
              <Route path="/personal/cuentas" element={<RouteErrorBoundary><PersonalCuentasPage /></RouteErrorBoundary>} />
              <Route path="/personal/reglas" element={<RouteErrorBoundary><PersonalReglasPage /></RouteErrorBoundary>} />
              <Route path="/dashboard" element={<InicioPorModelo />} />
              <Route path="/analisis-producto" element={<AnalisisProductoPage />} />
              <Route path="/analisis-producto/pedidos-por-variante" element={<PedidosPorVariantePage />} />
              <Route path="/pedidos" element={<PedidosPage />} />
              <Route path="/relacion-pagos-motico" element={<RelacionPagosMoticoPage />} />
              <Route
                path="/pedidos/editar/:orderId"
                element={
                  <RouteErrorBoundary>
                    <PedidosOrderEditPage />
                  </RouteErrorBoundary>
                }
              />
              <Route path="/pedidos/orden-manual" element={<MoticoPage />} />
              <Route path="/inventario" element={<InventarioPage />} />
              <Route path="/meta-ads" element={<MetaAdsPage />} />
              <Route path="/conexion-meta" element={<ConexionMetaPage />} />
              <Route path="/ads-funnel" element={<AdsFunnelPage />} />
              <Route path="/conexion-pancake" element={<ConexionPancakePage />} />
              <Route path="/conexion-pancake-crm" element={<ConexionPancakeCrmPage />} />
              <Route path="/integraciones" element={<IntegracionesPage />} />
              <Route path="/sistema" element={<RouteErrorBoundary><SistemaPage /></RouteErrorBoundary>} />
              <Route path="/archivos" element={<RouteErrorBoundary><ArchivosPage /></RouteErrorBoundary>} />
              <Route path="/presentaciones" element={<Navigate to="/archivos" replace />} />
              <Route path="/conexion-dominio" element={<RouteErrorBoundary><ConexionDominioPage /></RouteErrorBoundary>} />
              <Route path="/conexion-drive" element={<RouteErrorBoundary><ConexionDrivePage /></RouteErrorBoundary>} />
              <Route path="/embudo-whatsapp" element={<EmbudoWhatsappPage />} />
              <Route path="/embudos" element={<EmbudosVentaPage />} />
              <Route path="/ciclo-venta" element={<CicloVentaPage />} />
              <Route path="/estrategia-creativa" element={<EstrategiaCreativaPage />} />
              <Route path="/finanza" element={<FinanzaPage />} />
              <Route path="/indicadores-marketing" element={<MarketingIndicatorsPage />} />
              <Route path="/gasto-publicitario" element={<GastoPublicitarioPage />} />
              <Route path="/canales" element={<CanalesPage />} />
              <Route path="/ganancia-diaria" element={
                <RouteErrorBoundary>
                  <GananciaDiariaPage />
                </RouteErrorBoundary>
              } />
              <Route path="/kips" element={<KipsPage />} />
              <Route path="/gasto-publicitario-por-mes" element={<GastoPublicitarioPorMesPage />} />
              <Route path="/gasto-publicitario-por-producto" element={<GastoPublicitarioPorProductoPage />} />
              <Route path="/calculadora-cod" element={<CalculadoraCodPage />} />
              <Route path="/comision-ventas" element={<ComisionVentasPage />} />
              <Route path="/estado-resultado-motico" element={<EstadoResultadoMoticoPage />} />
              <Route path="/planeacion-ventas" element={<PlaneacionVentasLayout />}>
                <Route index element={<ListaMensualPlaneacion />} />
                <Route path=":id" element={<DetallePlanPlaneacion />} />
              </Route>
              <Route path="/reporte-2-dropi" element={<Reporte2DropiPage />} />
              <Route path="/panel-ceo" element={<Navigate to="/inicio" replace />} />
              <Route path="/marketing/tablero" element={<RouteErrorBoundary><MarketingTableroPage /></RouteErrorBoundary>} />
              <Route path="/logistica/tablero" element={<Navigate to="/reporte-2-dropi" replace />} />
              <Route path="/logistica/manual" element={<RouteErrorBoundary><LogisticaManualPage /></RouteErrorBoundary>} />
              <Route path="/suscripciones" element={<RouteErrorBoundary><SuscripcionesPage /></RouteErrorBoundary>} />
              <Route path="/conexion-whop" element={<RouteErrorBoundary><ConexionWhopPage /></RouteErrorBoundary>} />
              <Route path="/cobros-proyectos" element={<RouteErrorBoundary><CobrosProyectosPage /></RouteErrorBoundary>} />
              <Route path="/proyectos-en-curso" element={<RouteErrorBoundary><ProyectosPage /></RouteErrorBoundary>} />
              <Route path="/organigrama" element={<RouteErrorBoundary><OrganigramaPage /></RouteErrorBoundary>} />
              <Route path="/ventas-cursos" element={<RouteErrorBoundary><VentasCursosPage /></RouteErrorBoundary>} />
              <Route path="/logistica/complementario" element={<RouteErrorBoundary><LogisticaComplementarioPage /></RouteErrorBoundary>} />
              <Route path="/finanzas/estado-resultados" element={<RouteErrorBoundary><EstadoResultadosPage /></RouteErrorBoundary>} />
              <Route path="/finanzas/gastos-fijos" element={<RouteErrorBoundary><GastosFijosPage /></RouteErrorBoundary>} />
              <Route path="/finanzas/costos" element={<RouteErrorBoundary><FinanzasCostosPage /></RouteErrorBoundary>} />
              <Route path="/finanzas/gastos-mes" element={<RouteErrorBoundary><GastosMesPage /></RouteErrorBoundary>} />
              <Route path="/finanzas/tablero" element={<RouteErrorBoundary><FinanzasTableroPage /></RouteErrorBoundary>} />
              <Route path="/control/plan" element={<RouteErrorBoundary><PlanPage /></RouteErrorBoundary>} />
              <Route path="/control/equilibrio" element={<RouteErrorBoundary><EquilibrioPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios" element={<Navigate to="/marketing/servicios/motor" replace />} />
              <Route path="/marketing/servicios/cerebro" element={<RouteErrorBoundary><CerebroPage /></RouteErrorBoundary>} />
              <Route path="/automatizacion/crm-pancake" element={<RouteErrorBoundary><AutomatizacionCrmPage /></RouteErrorBoundary>} />
              <Route path="/automatizacion/correos" element={<RouteErrorBoundary><AutomatizacionCorreosPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/recomiendame" element={<RouteErrorBoundary><RecomiendamePage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/agentes" element={<Navigate to="/marketing/servicios/agentico/agentes" replace />} />
              <Route path="/marketing/servicios/agentico" element={<RouteErrorBoundary><InicioAgenticoPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/agentico/agentes" element={<RouteErrorBoundary><AgentesPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/agentico/ejecucion" element={<RouteErrorBoundary><EjecucionPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/agentico/revision" element={<RouteErrorBoundary><RevisionTecnicaPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/agentico/flujo/:id" element={<RouteErrorBoundary><FlujoLienzoPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/creativos" element={<RouteErrorBoundary><CreativosPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/motor" element={<RouteErrorBoundary><MotorCreativoPage /></RouteErrorBoundary>} />
              <Route path="/conexion-claude" element={<RouteErrorBoundary><ConexionClaudePage /></RouteErrorBoundary>} />
              <Route path="/conexion-kie" element={<RouteErrorBoundary><ConexionKiePage /></RouteErrorBoundary>} />
              <Route path="/conexion-claude-api" element={<RouteErrorBoundary><ConexionClaudeApiPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/estrategia" element={<Navigate to="/marketing/servicios/motor" replace />} />
              <Route path="/marketing/servicios/inteligencia" element={<Navigate to="/marketing/servicios/motor" replace />} />
              <Route path="/marketing/servicios/produccion" element={<RouteErrorBoundary><MkProduccionPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/resultados" element={<RouteErrorBoundary><MkResultadosPage /></RouteErrorBoundary>} />
              <Route path="/marketing/servicios/pruebas" element={<Navigate to="/marketing/servicios/motor" replace />} />
              <Route path="/marketing/servicios/traspaso" element={<Navigate to="/marketing/servicios/motor" replace />} />
              <Route path="/venta/servicios" element={<RouteErrorBoundary><VtInicioPage /></RouteErrorBoundary>} />
              <Route path="/venta/servicios/pipeline" element={<RouteErrorBoundary><VtPipelinePage /></RouteErrorBoundary>} />
              <Route path="/venta/servicios/seguimiento" element={<RouteErrorBoundary><VtSeguimientoPage /></RouteErrorBoundary>} />
              <Route path="/venta/servicios/propuestas" element={<RouteErrorBoundary><VtPropuestasPage /></RouteErrorBoundary>} />
              <Route path="/venta/servicios/objeciones" element={<RouteErrorBoundary><VtObjecionesPage /></RouteErrorBoundary>} />
              <Route path="/venta/servicios/resultados" element={<RouteErrorBoundary><VtResultadosPage /></RouteErrorBoundary>} />
              <Route path="/embudo/servicios" element={<RouteErrorBoundary><EmbudoCompletoPage /></RouteErrorBoundary>} />
              <Route path="/control/gastos" element={<RouteErrorBoundary><GastosPage /></RouteErrorBoundary>} />
              <Route path="/control/avance" element={<RouteErrorBoundary><AvancePage /></RouteErrorBoundary>} />
              <Route path="/control/resultados" element={<RouteErrorBoundary><ResultadosPage /></RouteErrorBoundary>} />
              <Route path="/control/margen" element={<Navigate to="/control/resultados" replace />} />
              <Route path="/control/costeo" element={<RouteErrorBoundary><CosteoPage /></RouteErrorBoundary>} />
              <Route path="/control/pedidos" element={<RouteErrorBoundary><BasePedidosPage /></RouteErrorBoundary>} />
              <Route path="/control/costos" element={<Navigate to="/control/costeo" replace />} />
              <Route path="/control/precio-flete" element={<RouteErrorBoundary><PrecioFletePage /></RouteErrorBoundary>} />
              <Route path="/control/reglas" element={<RouteErrorBoundary><ReglasPage /></RouteErrorBoundary>} />
              <Route path="/control/campanas" element={<RouteErrorBoundary><CampanasPage /></RouteErrorBoundary>} />
              <Route path="/finanzas/comparativo" element={<RouteErrorBoundary><FinanzasComparativoPage /></RouteErrorBoundary>} />
            </Route>
            <Route path="/panel" element={<PanelPage />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/unirse" element={<UnirsePage />} />
            <Route path="/unirse/:codigo" element={<UnirsePage />} />
            <Route path="/pronto/:slug" element={<ProximamentePage />} />
            <Route path="/reporte-dropi" element={<ReporteDropiPage />} />
            <Route path="/admin/users" element={<AdminUsersPage />} />
            <Route path="/admin/dashboard-content" element={<AdminDashboardContentPage />} />
            <Route path="/admin/comprobantes" element={<ComprobantesPage />} />
            <Route element={<AdminRoute />}>
              <Route path="/settings" element={<Settings />} />
              <Route path="/configuracion" element={<Settings />} />
              <Route path="/equipo-permisos" element={<Navigate to="/permisos" replace />} />
              <Route path="/permisos" element={<PermisosPage />} />
              <Route path="/admin/meta-connect" element={<AdminMetaConnectPage />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

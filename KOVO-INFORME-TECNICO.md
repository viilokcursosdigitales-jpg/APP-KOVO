# Informe técnico — Kovo

Documento de lectura del repositorio (sin cambios de código). Sirve para conectar Kovo con Pancake (chat de WhatsApp + Pancake POS) y para diseñar un dashboard de embudo de marketing.

Fecha de revisión: 30 de noviembre de 2026.  
Comprobación en vivo: `GET https://kovo.services/api/health` respondió `200` con `{"ok":true,"database":true}`.

Pancake no está integrado. No hay cliente, webhook ni tabla de WhatsApp o POS.

---

## 1. Stack

Monorepo npm. El frontend es una SPA que, en producción, la sirve el mismo proceso Node que la API.

| Capa | Tecnología | Versión declarada |
| --- | --- | --- |
| Frontend | React + React DOM | `^19.2.4` |
| Bundler | Vite (`@vitejs/plugin-react`) | Vite `^8.0.4` |
| Lenguaje frontend | TypeScript | `~6.0.2` |
| Routing | `react-router-dom` | `^7.14.0` |
| Backend | Node.js + Express | Express `^5.2.1` |
| Lenguaje backend | JavaScript (CommonJS: `require`) | Node 18+ recomendado en `DEPLOY.md`. No hay `engines` en `package.json`. |
| Base de datos | PostgreSQL vía `pg` | `pg` `^8.14.1` |
| Gestor de paquetes | npm | `package-lock.json` en la raíz, en `frontend/` y en `backend/` |
| UI | Sistema propio en `frontend/src/design-system/` (`ds.ts`, `tokens.css`, `DataTable`, `KpiCard`, `PageHeader`) | No hay MUI, Chakra, Ant ni Tailwind |
| Iconos | `lucide-react` `^1.28.0` y `@tabler/icons-react` `^3.31.0` | |
| Gráficos | `chart.js` `^4.5.1` + `react-chartjs-2` `^5.3.1` | Solo el reporte Dropi registra Chart.js (`Bar`, `Doughnut`). El resto de “gráficos” son barras y embudos en CSS/SVG |

Otras dependencias relevantes del backend: `jsonwebtoken`, `bcryptjs`, `cors`, `dotenv`, `node-cron`, `nodemailer`.  
Otras del frontend: `exceljs`, `xlsx`, `jspdf`, `html2canvas`.

No hay ORM (ni Prisma, ni Knex, ni TypeORM). Las consultas son SQL con un `Pool` de `pg` (`backend/db/pool.js`).

---

## 2. Ruta local y estructura

Ruta en disco:

`d:\Proyecto Codigo APP KOVO\App kovo clean`

```
App kovo clean/
├── package.json              # scripts build y start del monorepo
├── DEPLOY.md
├── shopify.app.toml
├── .env.example
├── deploy/
│   ├── ecosystem.config.cjs  # PM2
│   ├── nginx-site.conf.example
│   └── set-env-shopify.sh
├── docs/
│   └── SHOPIFY_APP_PROXY.md
├── backend/
│   ├── server.js             # Express: casi toda la API
│   ├── loadEnv.js
│   ├── db/
│   │   ├── schema.sql
│   │   ├── initDb.js
│   │   ├── pool.js
│   │   ├── dashboard_content_migration.sql
│   │   └── subscription_trial_migration.sql
│   ├── routes/
│   │   ├── shopifyV2.js
│   │   └── shopify-compliance.js
│   └── scripts/
│       ├── migrate-sqlite-to-pg.js
│       └── register-gdpr-webhooks.js
└── frontend/
    ├── index.html
    ├── vite.config.ts
    ├── vitest.config.ts
    └── src/
        ├── App.tsx
        ├── main.tsx
        ├── auth/
        ├── layout/
        ├── design-system/
        ├── pages/
        ├── meta/
        ├── calculadora-cod/
        ├── components/
        ├── hooks/
        └── utils/
```

El build de Vite sale en `frontend/dist`. Express lo sirve si esa carpeta existe (`STATIC_DIR` opcional).

---

## 3. Despliegue

Modelo documentado en `DEPLOY.md` y plantillas de `deploy/`:

- **App (API + SPA):** VPS con Node, proceso largo bajo **PM2** (`deploy/ecosystem.config.cjs`), **Nginx** como proxy inverso a `127.0.0.1:3000`, HTTPS con **Certbot / Let’s Encrypt**. DNS previsto en **GoDaddy**. **Cloudflare** es opcional.
- **Postgres:** **Supabase** solo como hosting de PostgreSQL (URI en `DATABASE_URL`). No usa Supabase Auth, Storage ni Edge Functions.
- **Vercel:** descrito como opción desaconsejada si se separa el front. No hay `vercel.json` ni proyecto Netlify en el repo.
- **Render:** mencionado solo como caso alternativo (estático + web service). El callback de Shopify del repo apunta al dominio propio, no a `onrender.com`.

**URL pública de producción:** `https://kovo.services`

Evidencia en el repo: `shopify.app.toml` (`application_url`, redirect OAuth y App Proxy), `backend/.env.example` (`PUBLIC_APP_URL`, callbacks Meta y Shopify) y el health check en vivo citado arriba.

**Entorno de pruebas:** no hay URL de staging, preview ni segundo proyecto en el repositorio. El entorno de prueba es local (Vite + Express). Shopify tiene dos apps OAuth (App 1 y App 2 / `kovo-2-publica`); eso es multi-app de Partners, no un entorno de pruebas de Kovo.

Arranque de producción, desde la raíz: `npm run build` y luego `npm start` (equivale a `node backend/server.js`). PM2: `pm2 start deploy/ecosystem.config.cjs`.

---

## 4. Base de datos

- **Motor:** PostgreSQL. En producción, Supabase (conexión directa `db.<ref>.supabase.co:5432` o pooler `*.pooler.supabase.com`; el puerto `6543` recibe `pgbouncer=true` en `backend/db/pool.js`).
- **Cliente:** `pg.Pool`. SSL activo salvo `DB_SSL=false` (Postgres local).
- **ORM:** ninguno.
- **Multi-tenant:** casi todas las tablas cuelgan de `organizations.id`.

### Dónde está el esquema

No hay un runner de migraciones versionadas. Al arrancar, `initDb` (`backend/db/initDb.js`) ejecuta `backend/db/schema.sql` partido por `;` (compatible con el transaction pooler de Supabase) y después aplica `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.

Archivos:

| Archivo | Uso |
| --- | --- |
| `backend/db/schema.sql` | Esquema canónico, aplicado en cada arranque |
| `backend/db/initDb.js` | Columnas extra e índices idempotentes, datos semilla |
| `backend/db/dashboard_content_migration.sql` | SQL suelto de `dashboard_content` |
| `backend/db/subscription_trial_migration.sql` | SQL suelto de suscripción |
| `backend/scripts/migrate-sqlite-to-pg.js` | Una sola vez, si existía `backend/data/kovo.sqlite` (`npm run migrate:sqlite --prefix backend`) |

### Tablas

Relación padre: `organizations` 1—N `users` y el resto de datos de negocio. `users.organization_id` puede ser NULL (`ON DELETE SET NULL`). El resto de FKs a `organizations` son `ON DELETE CASCADE`, salvo donde se indica.

**organizations**  
`id`, `name`, `slug` (único), `plan` (`free` \| `pro` \| `enterprise`), `created_at`, `hotmart_email`, `plan_activated_at`, `trial_started_at`, `subscription_status` (`trial` \| `active` \| `expired`), `subscription_expires_at`, `last_payment_at`, `shopify_form_ingest_token_hash`, `shopify_form_ingest_token_rotated_at`, `shopify_shop_domain`.

**users** → `organizations`  
`id`, `name`, `email` (único), `password_hash`, `created_at`, `reset_token`, `reset_token_expires`, `organization_id`, `role` (texto; valores de producto `owner`, `admin`, `member` o slug de rol custom), `is_active`.

**invitations** → `organizations`, `invited_by` → `users`  
`id`, `organization_id`, `email`, `role`, `token` (único), `expires_at`, `invited_by`, `created_at`, `accepted_at`.

**orders** → `organizations`  
Pedidos demo locales, no son pedidos Shopify. `id`, `organization_id`, `cliente`, `total`, `estado`.

**shopify_connections** → `organizations`  
Único `(organization_id, shop_domain)`. `id`, `shop_domain`, `access_token`, `scope`, `status`, `installed_at`, `updated_at`.

**shopify_oauth_states** → `organizations`  
`state` (PK), `organization_id`, `shop_domain`, `expires_at`, `oauth_client_id`.

**shopify_order_local_fields** → `organizations`, `updated_by` → `users`  
Único `(organization_id, shopify_order_id)`. Overrides locales de un pedido que vive en Shopify: `internal_status`, `price_override`, `quantity_override`, `mensajero`, `motico_status`, `payment_status_override`, `pago_al_recibir_override`, `anticipo_kovo_explicit`, `pagado_al_recibir_override`, `total_a_pagar_override`, `shipping_address_override` (JSONB), `line_items_override_json` (JSONB), `last_despachado_at`, `updated_at`.

**meta_connections** → `organizations`, `created_by` → `users`  
`id`, `app_id`, `app_secret` (el esquema dice que el secret de app vive en env; la columna existe), `access_token`, `token_expires_at`, `token_type` (default `evaluator`), `disconnect_reason`, `status` (`connected` \| `disconnected` \| `error`), `connected_at`, `updated_at`, `account_name`, `label`, `selected_ad_account_ids` (JSONB).

**meta_daily_snapshots** → `organizations`  
Único `(organization_id, snapshot_date)`. Métricas diarias de Meta Ads: `impressions`, `clicks`, `spend`, `purchases`, `revenue`, `cpm`, `cpc`, `ctr`, `roas`, `cpa`, `currency`, `ad_account_ids`, `partial_errors`, `source` (default `meta_cron`), `fetched_at`, `updated_at`.

**meta_campaign_product_links** → `organizations`  
Único `(organization_id, meta_campaign_id)`. `product_ids` y `complementary_product_ids` (JSONB de IDs de producto Shopify).

**shopify_product_marketing_targets** → `organizations`  
Único `(organization_id, shopify_product_id)`. Objetivos `cpm_target`, `ctr_target`, `cpc_target`, `roas_target`, `cpa_target`.

**marketing_ad_spend_entries** → `organizations`  
Gasto manual. `spend_date`, `platform` (`meta` \| `tiktok` \| `google` \| `otros`), `shopify_product_id`, `product_title`, `amount`, `currency` (default `COP`), `notes`.

**shopify_product_manual_pricing** → `organizations`  
Único `(organization_id, shopify_product_id)`. Precios y flete manuales (normal y Motico) y `delivery_effectiveness_pct`.

**motico_org_settings** → `organizations` (PK = `organization_id`)  
`logo_data_url`, `default_currency` (default `COP`).

**motico_manual_orders** → `organizations`, `created_by` → `users`  
Pedidos creados en Kovo, no en Shopify. `order_name`, cliente, totales, `shipping_json`, `line_items_json`, overrides de precio/cantidad/estado Motico, `last_despachado_at`.

**motico_relacion_pago_estado** → `organizations`, `updated_by` → `users`  
Único `(organization_id, order_ref)`. `order_ref` es `shopify:<id>` o `motico_manual:<id>`. `estado_pago` (`pendiente_pago` \| `pagado` \| `cancelado` \| `devolucion`), `pagos_por_nequi`.

**order_change_logs** → `organizations`, `user_id` → `users`  
`order_source` (`shopify` \| `motico_manual`), `order_id`, `action`, datos desnormalizados del usuario, `payload` JSONB.

**organization_custom_roles** → `organizations`  
Único `(organization_id, slug)`. `label`, `base_role` (`admin` \| `member`).

**organization_role_modules** → `organizations`  
PK `(organization_id, role_slug)`. `full_access`, `modules` JSONB.

**organization_role_commissions** → `organizations`, `updated_by` → `users`  
PK `(organization_id, role_slug)`. `commission_percent`.

**commission_payment_cuts** → `organizations`  
Único `(organization_id, period_start, period_end)`. Cortes de comisión: `cut_kind`, totales, `payment_status`, `paid_at`, `payment_proof_rel_path`.

**calculadora_cod_calculos** → `users` (no a la organización)  
`product_name`, `inputs_json`, `kpis_json`, `currency`, `notes`.

**dashboard_content** (global, sin `organization_id`)  
Banners/alertas/noticias del inicio: `type` (`banner` \| `alert` \| `news`), `title`, `description`, `image_url`, `link_url`, `link_text`, `color`, `active`, `order_index`.

Los pedidos y productos de Shopify **no se replican** como tablas. Se leen en vivo con la Admin API y solo se persisten overrides, precios manuales y vínculos de campaña.

---

## 5. Backend / API

Un solo proceso Express (`backend/server.js`). No es Next.js ni un conjunto de funciones serverless.

Cómo se añade una ruta: `app.get/post/put/patch/delete('/api/...', middlewares, handler)` en `server.js`, o `express.Router()` montado con `app.use`.

Routers ya extraídos:

- `app.use('/api/shopify-v2', …)` → `backend/routes/shopifyV2.js`
- `app.use('/webhooks', …)` → `backend/routes/shopify-compliance.js` (cuerpo raw JSON, máx. 1 MB)

Middlewares habituales: `verifyToken` (Bearer JWT), `scopeToOrganization` (fija `req.organizationId`), `requireRole('owner', 'admin', …)`.

El JSON normal admite hasta **6 MB** (`express.json`). Los POST a `/api/shopify/webhooks/` guardan el body crudo para validar el HMAC.

Si existe `frontend/dist`, Express sirve los estáticos y, para cualquier GET que no empiece por `/api`, devuelve `index.html` (SPA).

### Ejemplo real: health

```javascript
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1 AS ok');
    res.json({ ok: true, database: true });
  } catch (err) {
    res.status(503).json({
      ok: false,
      database: false,
      code: err.code || '',
      message: err.message ? String(err.message).slice(0, 240) : 'unknown',
    });
  }
});
```

Archivo: `backend/server.js`. Público, sin JWT. En producción: `https://kovo.services/api/health`.

### Mapa corto de endpoints

| Grupo | Rutas |
| --- | --- |
| Auth | `POST /api/auth/register`, `login`, `forgot-password`, `reset-password`, `accept-invitation`; `GET /api/auth/me`; `PUT /api/auth/profile`; `GET /api/invitations/accept-info` |
| Org y roles | `GET /api/organization`; invitaciones, roles custom, módulos y comisiones por rol (owner/admin) |
| Suscripción | `GET /api/subscription/status`; `POST /api/hotmart/webhook` (público, token) |
| Contenido inicio | `GET /api/dashboard-content`; CRUD admin en `/api/admin/dashboard-content` |
| Admin | `GET /api/admin/users` |
| Meta | `GET /api/meta/callback` (OAuth público); CRUD `/api/meta/connections`; `GET /api/meta/insights`, `funnel`, `ads-funnel-panel`, `ctr-compare`, `ad-accounts`, `campaign-product-links` |
| Shopify | `GET /api/shopify/auth`, `callback`; `GET/DELETE /api/shopify/connection`; `GET /api/shopify/orders`, `products`, `dashboard`; campos locales y auditoría; `POST /api/shopify/webhooks/uninstalled`; `POST /api/shopify-proxy/form`; `POST /api/ingest/shopify-form`; prefijo `/api/shopify-v2` |
| Cumplimiento Shopify | `POST /webhooks/customers/redact`, `/webhooks/shop/redact`, `/webhooks/customers/data_request` |
| Analítica propia | `GET /api/ganancia-diaria`, `/api/ganancia-diaria/series`, `/api/product-analytics/meta-spend`, `/api/marketing/ad-spend` |
| Motico | `/api/motico/settings`, `manual-orders`, `relacion-pagos/*` |
| Comisiones | `/api/comision-ventas/cuts`, `/api/comision-ventas/roles` |
| Calculadora COD | rutas bajo la API de calculadora usadas por `frontend/src/calculadora-cod/api.ts` |
| Legado | `GET /orders` (tabla demo `orders`, con JWT) |

El front llama a la API con `apiFetch` (`frontend/src/auth/api.ts`). La base es `import.meta.env.VITE_API_URL` (vacía si front y API comparten dominio) y el proxy de Vite reenvía `/api` a `http://localhost:3000`.

---

## 6. Tareas programadas

Sí hay cron, dentro del proceso Node, con **`node-cron` `^3.0.3`**. No hay cola (Bull, SQS, etc.), ni Vercel Cron, ni `pg_cron`.

Zona horaria: `META_SNAPSHOT_TZ` o, si no existe, `CRON_TZ`; por defecto `Europe/Madrid`.

| Expresión | Qué hace |
| --- | --- |
| `0 7 * * *` | `runMetaDailySnapshotCron`: guarda en `meta_daily_snapshots` las métricas Meta del día anterior |
| `0 9 * * *` | `runEvaluatorTokenRefreshCron`: renueva tokens Meta de tipo `evaluator` |
| `0 8 1 * *` | Recordatorio en log de revisar deprecaciones de Graph API (no llama a Meta) |

Además, ~12 s después del arranque corre un backfill histórico de snapshots (`META_SNAPSHOT_BACKFILL_ON_START`, default activo; `META_SNAPSHOT_BACKFILL_FROM` opcional).

Encaja con el hosting actual porque el proceso es largo (PM2). Esos cron solo corren si hay **una** instancia; dos procesos PM2 duplicarían el trabajo. Si más adelante el cron debe vivir en Supabase, `pg_cron` sería la alternativa, pero hoy no está usado.

---

## 7. Variables de entorno

Carga en `backend/loadEnv.js`:

1. `.env` de la **raíz** del monorepo (si existe).
2. `backend/.env` solo rellena claves que aún no estén definidas. La raíz gana en duplicados.

En el VPS se edita `backend/.env` (o el entorno de PM2). El front de Vite solo ve variables `VITE_*` en el momento del build (`frontend/.env`, `.env.production` o el panel, si el front se separara). En este checkout no hay `.env` en la raíz ni `frontend/.env`; sí existe `backend/.env`.

**Nombres presentes en `backend/.env` (sin valores):**

`CORS_ORIGINS`, `DATABASE_URL`, `HOST`, `JWT_SECRET`, `MAIL_FROM`, `PORT`, `PUBLIC_APP_URL`, `SHOPIFY_API_KEY`, `SHOPIFY_API_KEY_2`, `SHOPIFY_API_SECRET`, `SHOPIFY_API_SECRET_2`, `SHOPIFY_APP_URL`, `SHOPIFY_REDIRECT_URI`, `SHOPIFY_SCOPES`, `SMTP_HOST`, `SMTP_PASS`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `TRUST_PROXY`.

**Nombres documentados en `.env.example`, `backend/.env.example` y `frontend/.env.production.example` que el código también entiende:**

`DB_URL`, `DB_SSL`, `DB_POOL_MAX`, `RESEND_API_KEY`, `RESEND_FROM`, `HOTMART_WEBHOOK_TOKEN`, `INGEST_TOKEN_PEPPER`, `SHOPIFY_PROXY_TIMESTAMP_MAX_SKEW_SEC`, `LOG_ENV_DEBUG`, `STATIC_DIR`, `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`, `META_GRAPH_VERSION`, `META_TOKEN_ENCRYPTION_KEY`, `CRON_TZ`, `SHOPIFY_API_VERSION`, `VITE_API_URL`, `VITE_HOTMART_CHECKOUT_URL`.

**Nombres leídos en código y no listados en los example:**

`META_SNAPSHOT_TZ`, `META_SNAPSHOT_BACKFILL_FROM`, `META_SNAPSHOT_BACKFILL_ON_START`, `RESPONSE_CACHE_TTL_MS`, `SHOPIFY_TOKEN_ENCRYPTION_KEY`, `SHOPIFY_API_VERSTON` (alias con typo de `SHOPIFY_API_VERSION`), `SHOPIFY_PARTNER_ACCESS_TOKEN`, `SHOPIFY_PARTNER_APP_ID`, `SHOPIFY_PARTNER_API_VERSION`, `DB_CONNECTION_TIMEOUT_MS`, `DB_IDLE_TIMEOUT_MS`, `FRONTEND_URL`, `VITE_APP_URL` (fallbacks de la URL pública de correo), `NODE_ENV`.

`JWT_SECRET` tiene un fallback de desarrollo dentro del código si no está definido. En producción debe estar definido.

---

## 8. Autenticación

- Login propio. Contraseña con **bcrypt**. Sesión con **JWT** (`Authorization: Bearer`). No hay Supabase Auth, ni OAuth de usuario de Kovo, ni SSO.
- Registro: crea organización + usuario con rol `owner`.
- Invitaciones por token (`/aceptar-invitacion`) y recuperación de contraseña por correo (Resend o SMTP). Sin correo configurado, el enlace se genera pero no se envía.
- **Multitienda y multiusuario.** Cada empresa es una `organization`. Varios `users` comparten `organization_id`. Los datos de Shopify, Meta, pedidos Motico y gasto se filtran por esa organización. Una organización puede tener varias tiendas Shopify (`shopify_connections` único por org + dominio).
- Roles efectivos: `owner`, `admin`, `member`. Hay roles custom por organización que heredan `admin` o `member` (`organization_custom_roles`) y una lista de módulos (`organization_role_modules`, catálogo en `frontend/src/appModules.ts`).
- El front: `PrivateRoute`, `AdminRoute` (settings y conexión Meta admin) y `ModuleGuard`.
- Suscripción por organización: `trial` / `active` / `expired`, activable por webhook de Hotmart. El acceso a pantallas consulta `GET /api/subscription/status`.
- Dos correos de administración están hardcodeados en `backend/server.js` (`SUBSCRIPTION_BYPASS_EMAIL` y `ADMIN_USERS_EMAIL`): bypass de suscripción y acceso a usuarios / contenido del dashboard. No forman parte del modelo de roles de la tabla `users`.

---

## 9. Dashboard: pantallas, gráficos y origen de datos

Rutas React en `frontend/src/App.tsx`. Shell: `frontend/src/layout/AppShell.tsx`.

La librería de gráficos (Chart.js) solo pinta el reporte Dropi. Embudo, donuts de gasto y barras de inicio son componentes propios (SVG/CSS).

| Ruta | Componente | Qué muestra | De dónde sale |
| --- | --- | --- | --- |
| `/` `/login` `/register` | `pages/AuthLandingPage.tsx` | Alta e inicio de sesión | `POST /api/auth/*` |
| `/inicio` y `/dashboard` | `pages/InicioEditorialPage.tsx` (el archivo `InicioPage.tsx` existe pero esta ruta no lo monta) | Banners, alertas y noticias | `GET /api/dashboard-content` |
| `/analisis-producto` | `pages/AnalisisProductoPage.tsx` | Rentabilidad por producto | `/api/ganancia-diaria/series`, `/api/product-analytics/meta-spend`, pedidos Shopify |
| `/analisis-producto/pedidos-por-variante` | `pages/PedidosPorVariantePage.tsx` | Pedidos por variante | Shopify orders + products |
| `/pedidos` | `pages/PedidosPage.tsx` | Listado operativo | Shopify orders, campos locales, ajustes Motico |
| `/pedidos/editar/:orderId` | `pages/PedidosOrderEditPage.tsx` | Edición | Shopify + `local-fields` + audit log |
| `/pedidos/orden-manual` | `pages/MoticoPage.tsx` | Pedidos manuales Motico | `/api/motico/manual-orders` |
| `/relacion-pagos-motico` | `pages/RelacionPagosMoticoPage.tsx` | Cobros, Nequi, estados de pago | Shopify orders + `/api/motico/relacion-pagos/*` |
| `/inventario` | `pages/InventarioPage.tsx` | Stock y precios manuales | Shopify products + `product-manual-pricing` |
| `/meta-ads` | `pages/MetaAdsPage.tsx` + `meta/MetaDemoTabs.tsx` | Creativos y embudo | Si hay cuenta Meta guardada: `MetaInsightsPanel` → `GET /api/meta/insights` y `MetaFunnelPanel` → `GET /api/meta/funnel`. Si no: números de demostración de `meta/demoMetrics.ts` (no salen de la API) |
| `/conexion-meta` | `pages/ConexionMetaPage.tsx`, `ConexionMetaADS.tsx` | OAuth / token y ad accounts | `/api/meta/connections`, `/api/meta/ad-accounts` |
| `/ads-funnel` | `pages/AdsFunnelPage.tsx` | Embudo de anuncios (pantalla real de embudo) | `GET /api/meta/ads-funnel-panel` (Graph API de Meta, cuentas elegidas) |
| `/estrategia-creativa` | `pages/EstrategiaCreativaPage.tsx` | Flujos creativos | Solo `localStorage` de ese navegador |
| `/finanza` | `pages/FinanzaPage.tsx` | Serie financiera | `/api/ganancia-diaria/series` + gasto Meta |
| `/indicadores-marketing` | `pages/MarketingIndicatorsPage.tsx` | Objetivos CPM, CTR, CPC, ROAS, CPA | `/api/shopify/product-marketing-targets` + productos Shopify |
| `/gasto-publicitario` | `pages/GastoPublicitarioPage.tsx` | Gasto manual por día/plataforma/producto | Tabla `marketing_ad_spend_entries` |
| `/gasto-publicitario-por-mes` | `pages/GastoPublicitarioPorMesPage.tsx` | Donut y serie mensual (CSS, no Chart.js) | Ganancia diaria + ad spend |
| `/gasto-publicitario-por-producto` | `pages/GastoPublicitarioPorProductoPage.tsx` | ROAS por producto | Series + `/api/product-analytics/meta-spend` |
| `/ganancia-diaria` | `pages/GananciaDiariaPage.tsx`, `pages/gananciaDiaria/*` | Utilidad diaria | `GET /api/ganancia-diaria/series` (Shopify + Meta). % admin y meta viven en `localStorage` |
| `/kips` | `pages/KipsPage.tsx`, `kips/KipsPygStatement.tsx` | Análisis de campaña / PyG | Misma serie + supuestos en `localStorage` |
| `/canales` | `pages/CanalesPage.tsx`, `components/canales/ShopifyConectarV2.tsx` | Conexión Shopify | `/api/shopify/connection`, OAuth `/api/shopify/auth`, `/api/shopify-v2/iniciar-conexion` |
| `/calculadora-cod` | `calculadora-cod/CalculadoraCodPage.tsx` | Calculadora contra entrega | API de calculadora → `calculadora_cod_calculos` |
| `/planeacion-ventas` | `pages/PlaneacionVentas/*` | Planes mensuales | `localStorage` (`hooks/usePlanesVentas.tsx`), no hay tabla |
| `/comision-ventas` | `pages/ComisionVentasPage.tsx` | Cortes y % por rol | `/api/comision-ventas/*` |
| `/estado-resultado-motico` | `pages/EstadoResultadoMoticoPage.tsx` | Estado de resultados | Pedidos Shopify |
| `/reporte-dropi` | `pages/ReporteDropiPage.tsx`, `reporteDropi/ReporteDropiDashboardView.tsx` | **Únicos gráficos Chart.js** (barras y doughnut): estados, transportadoras, margen | Excel `.xlsx` de Dropi, parseado en el navegador (`utils/dropiExcel.ts`). No hay API Dropi |
| `/reporte-2-dropi` | `pages/Reporte2DropiPage.tsx` | Segundo reporte Dropi | Mismo Excel en cliente |
| `/profile` | `pages/Profile` | Perfil | `/api/auth/me`, `PUT /api/auth/profile` |
| `/settings` `/configuracion` | `pages/Settings.tsx` | Organización, roles, módulos | API de organización (admin) |
| `/admin/users` | `pages/AdminUsersPage.tsx` | Usuarios globales | `/api/admin/users` |
| `/admin/dashboard-content` | `pages/AdminDashboardContentPage.tsx` | CMS del inicio | `/api/admin/dashboard-content` |
| `/admin/meta-connect` | `pages/AdminMetaConnectPage.tsx` | Conexión Meta de admin | Meta OAuth |

`pages/DashboardHome.tsx` consume `GET /api/shopify/dashboard` (ventas Shopify agregadas) pero **no está montado** en `App.tsx`.

Para un embudo de marketing con Pancake, el hueco es claro: el embudo actual (`/ads-funnel` y la pestaña de `/meta-ads`) mide el embudo **de anuncios de Meta** (impresiones → clics → compras de Ads). No hay etapas de conversación de WhatsApp, leads de Pancake ni ventas de Pancake POS.

---

## 10. Integraciones existentes

| Sistema | Cómo entra | Dónde queda la clave | Cómo se sincroniza |
| --- | --- | --- | --- |
| **Shopify** | OAuth (`GET /api/shopify/auth` → Shopify → `GET /api/shopify/callback`). Dos apps: variables `SHOPIFY_API_*` y `SHOPIFY_API_*_2`. También conexión manual y flujo `/api/shopify-v2` | API key/secret en entorno del servidor. Access token en `shopify_connections.access_token`. El flujo v2 cifra con AES-256-GCM si existe `SHOPIFY_TOKEN_ENCRYPTION_KEY` (`backend/shopifyTokenCrypto.js`); hay lectura de tokens legacy en claro (`shpat_…`) | Bajo demanda al abrir pedidos, productos o dashboards (Admin API). Webhook `app/uninstalled`. No hay réplica completa de pedidos |
| **Shopify App Proxy** | `POST /api/shopify-proxy/form` (firma HMAC con `SHOPIFY_API_SECRET`). En `shopify.app.toml`: `https://kovo.services/api/shopify-proxy/form`, subpath `apps/kovo-form` | Secret de la app | El formulario COD entra por el proxy o por `POST /api/ingest/shopify-form` (token de ingesta **hasheado** por organización: `shopify_form_ingest_token_hash`; pepper `INGEST_TOKEN_PEPPER` o `JWT_SECRET`) |
| **Shopify GDPR** | `POST /webhooks/customers/redact`, `/shop/redact`, `/customers/data_request` | HMAC con `SHOPIFY_API_SECRET` | Solo valida firma y responde 200; el handler escribe log |
| **Meta Ads** | OAuth de usuario (`META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`, callback `GET /api/meta/callback`) o system token pegado en la UI | App secret solo en env. User token en `meta_connections.access_token`, cifrado con AES-256-GCM si hay `META_TOKEN_ENCRYPTION_KEY`; si no, se guarda en claro (`backend/metaTokenService.js`). `app_secret` de la fila no es la fuente de verdad | Lectura en vivo a Graph API (`META_GRAPH_VERSION`, default `v21.0`) en insights, embudo y gasto. Cron diario copia el día anterior a `meta_daily_snapshots` y renueva tokens `evaluator` |
| **Hotmart** | `POST /api/hotmart/webhook` | `HOTMART_WEBHOOK_TOKEN` (header). Checkout del front: `VITE_HOTMART_CHECKOUT_URL` | Actualiza `subscription_status` y fechas de la organización. No trae catálogo ni ventas al dashboard |
| **Correo** | Resend (`RESEND_API_KEY`, `RESEND_FROM`) o SMTP (`SMTP_*`, `MAIL_FROM`) | Entorno del servidor | Invitaciones y reset. Enlaces con `PUBLIC_APP_URL` |
| **Dropi** | No hay API | No hay clave | El usuario sube un `.xlsx` y el navegador lo agrega |
| **TikTok / Google Ads** | No hay OAuth | — | Solo se pueden anotar gastos a mano (`platform` `tiktok` o `google` en `marketing_ad_spend_entries`) |
| **Motico** | No es una API externa | — | Módulo interno de pedidos, guías, pagos y estado de resultados sobre datos Shopify + tablas locales |

---

## 11. Límites del hosting que importan para Pancake

Kovo no corre en funciones serverless. Un webhook de Pancake puede pegarle a una URL HTTPS pública del mismo proceso.

| Límite | Valor en este proyecto |
| --- | --- |
| Tiempo máximo de una “función” | No aplica el tope de Vercel (10 s / 60 s). El proceso queda vivo con PM2. Node no fija `server.timeout` en `server.js`. La plantilla Nginx **no** sube `proxy_read_timeout` (el default de Nginx es 60 s). Un handler que tarde más puede cortarse en el proxy aunque Node siga |
| Tamaño de cuerpo | Nginx de ejemplo: `client_max_body_size 10m`. Express JSON: **6 MB**. Webhooks montados en `/webhooks`: **1 MB** raw |
| Webhooks HTTPS públicos | Sí. El mismo host que la app. Ya reciben tráfico externo: Hotmart, Shopify OAuth, Shopify `app/uninstalled`, App Proxy y GDPR. Un webhook de Pancake encaja como `POST /api/pancake/...` detrás del mismo Nginx, con secreto en `backend/.env` |
| CORS | Solo afecta `fetch` del navegador (`CORS_ORIGINS`). Un webhook server-to-server no pasa por CORS |
| Concurrencia | Un proceso Node. El cron de Meta comparte ese proceso con la API |

Para Pancake hace falta una ruta pública nueva, validación de firma o token, e idempotencia. El patrón más cercano ya existente es `POST /api/hotmart/webhook`.

---

## 12. Arranque local y tests

Requisitos: Node 18 o superior, npm, y un Postgres (local con `DB_SSL=false`, o la URI de Supabase).

```bash
cd "d:\Proyecto Codigo APP KOVO\App kovo clean"

# Primera vez: copiar plantilla y rellenar DATABASE_URL y JWT_SECRET
copy backend\.env.example backend\.env

npm install --prefix frontend
npm install --prefix backend

# Terminal 1 — API en http://localhost:3000
npm start --prefix backend

# Terminal 2 — Vite (proxy /api → localhost:3000). Puerto por defecto 5173
npm run dev --prefix frontend
```

Comprobar: `http://localhost:3000/api/health`.

Build de producción local: desde la raíz, `npm run build` (instala front, `vite build`, instala back) y `npm start` (sirve `frontend/dist` y `/api` en el puerto 3000).

### Tests

| Comando | Resultado esperado |
| --- | --- |
| `npm test --prefix frontend` | Vitest. Un archivo: `frontend/src/calculadora-cod/utils/savedInputs.test.ts` |
| `npm run lint --prefix frontend` | ESLint |
| `npm test --prefix backend` | Sale con error a propósito: el script es `echo "Error: no test specified" && exit 1` |

No hay tests de API, de auth ni de integraciones.

---

## Implicación para Pancake y el embudo

Kovo ya es multi-organización, ya acepta webhooks HTTPS en `https://kovo.services`, ya guarda series diarias de Meta y ya tiene una pantalla de embudo de anuncios. No tiene tablas ni endpoints de conversaciones, contactos o ventas de Pancake. Un dashboard de embudo marketing+WhatsApp+POS necesita tablas nuevas (o columnas) por `organization_id`, un webhook o un job de sincronización en este mismo Express, y una ruta React junto a `/ads-funnel`, reutilizando el design system. Los gráficos de ese embudo, si se quieren de librería, hoy solo Chart.js está instalado, y solo lo usa Dropi.

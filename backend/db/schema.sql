-- PostgreSQL (Supabase). Ejecutar con initDb o psql.

CREATE TABLE IF NOT EXISTS organizations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'enterprise')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reset_token TEXT,
  reset_token_expires TIMESTAMPTZ,
  organization_id INTEGER REFERENCES organizations (id) ON DELETE SET NULL,
  role TEXT DEFAULT 'member',
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS invitations (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  invited_by INTEGER NOT NULL REFERENCES users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS meta_connections (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  app_id TEXT NOT NULL,
  app_secret TEXT NOT NULL, -- siempre vacío, el secret vive en .env
  access_token TEXT,
  token_expires_at TIMESTAMPTZ,
  token_type TEXT NOT NULL DEFAULT 'evaluator',
  disconnect_reason TEXT,
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected', 'error')),
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  account_name TEXT,
  label VARCHAR(255),
  selected_ad_account_ids JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  cliente TEXT NOT NULL,
  total DOUBLE PRECISION NOT NULL,
  estado TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_organization_id ON users (organization_id);
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (lower(email));
CREATE INDEX IF NOT EXISTS idx_invitations_organization_id ON invitations (organization_id);
CREATE INDEX IF NOT EXISTS idx_orders_organization_id ON orders (organization_id);

CREATE TABLE IF NOT EXISTS shopify_connections (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  shop_domain VARCHAR(255) NOT NULL,
  access_token TEXT NOT NULL,
  scope TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'connected',
  installed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, shop_domain)
);

CREATE INDEX IF NOT EXISTS idx_shopify_connections_org ON shopify_connections (organization_id);
CREATE INDEX IF NOT EXISTS idx_shopify_connections_shop ON shopify_connections (shop_domain);

CREATE TABLE IF NOT EXISTS shopify_oauth_states (
  state TEXT PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  shop_domain VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  oauth_client_id VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_shopify_oauth_states_expires ON shopify_oauth_states (expires_at);

CREATE TABLE IF NOT EXISTS shopify_order_local_fields (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  shopify_order_id BIGINT NOT NULL,
  internal_status VARCHAR(32) NOT NULL DEFAULT 'sin_revisar',
  price_override NUMERIC(14, 4),
  quantity_override INTEGER,
  mensajero VARCHAR(32),
  motico_status VARCHAR(32) NOT NULL DEFAULT 'sin_revisar',
  payment_status_override VARCHAR(32),
  pago_al_recibir_override NUMERIC(14, 4) NOT NULL DEFAULT 0,
  anticipo_kovo_explicit BOOLEAN NOT NULL DEFAULT FALSE,
  pagado_al_recibir_override NUMERIC(14, 4) NOT NULL DEFAULT 0,
  total_a_pagar_override NUMERIC(14, 4),
  shipping_address_override JSONB,
  line_items_override_json JSONB,
  updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_despachado_at TIMESTAMPTZ,
  UNIQUE (organization_id, shopify_order_id)
);

CREATE INDEX IF NOT EXISTS idx_shopify_order_local_org ON shopify_order_local_fields (organization_id);

CREATE TABLE IF NOT EXISTS meta_campaign_product_links (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  meta_campaign_id TEXT NOT NULL,
  product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  complementary_product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, meta_campaign_id)
);

CREATE INDEX IF NOT EXISTS idx_meta_campaign_links_org ON meta_campaign_product_links (organization_id);

CREATE TABLE IF NOT EXISTS meta_daily_snapshots (
  id BIGSERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  snapshot_date DATE NOT NULL,
  impressions DOUBLE PRECISION NOT NULL DEFAULT 0,
  clicks DOUBLE PRECISION NOT NULL DEFAULT 0,
  spend DOUBLE PRECISION NOT NULL DEFAULT 0,
  purchases DOUBLE PRECISION NOT NULL DEFAULT 0,
  revenue DOUBLE PRECISION NOT NULL DEFAULT 0,
  cpm DOUBLE PRECISION NOT NULL DEFAULT 0,
  cpc DOUBLE PRECISION NOT NULL DEFAULT 0,
  ctr DOUBLE PRECISION NOT NULL DEFAULT 0,
  roas DOUBLE PRECISION NOT NULL DEFAULT 0,
  cpa DOUBLE PRECISION NOT NULL DEFAULT 0,
  currency VARCHAR(16),
  ad_account_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  partial_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  source VARCHAR(32) NOT NULL DEFAULT 'meta_cron',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_meta_daily_snapshots_org_date
  ON meta_daily_snapshots (organization_id, snapshot_date DESC);

CREATE TABLE IF NOT EXISTS organization_custom_roles (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  slug VARCHAR(64) NOT NULL,
  label VARCHAR(120) NOT NULL,
  base_role VARCHAR(16) NOT NULL CHECK (base_role IN ('admin', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_org_custom_roles_org ON organization_custom_roles (organization_id);

CREATE TABLE IF NOT EXISTS organization_role_modules (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  role_slug VARCHAR(64) NOT NULL,
  full_access BOOLEAN NOT NULL DEFAULT true,
  modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, role_slug)
);

CREATE INDEX IF NOT EXISTS idx_org_role_modules_org ON organization_role_modules (organization_id);

CREATE TABLE IF NOT EXISTS shopify_product_marketing_targets (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  shopify_product_id BIGINT NOT NULL,
  cpm_target NUMERIC(14, 4),
  ctr_target NUMERIC(14, 4),
  cpc_target NUMERIC(14, 4),
  roas_target NUMERIC(14, 4),
  cpa_target NUMERIC(14, 4),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, shopify_product_id)
);

CREATE INDEX IF NOT EXISTS idx_shopify_mkt_targets_org ON shopify_product_marketing_targets (organization_id);

CREATE TABLE IF NOT EXISTS marketing_ad_spend_entries (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  spend_date DATE NOT NULL,
  platform VARCHAR(32) NOT NULL CHECK (platform IN ('meta', 'tiktok', 'google', 'otros')),
  shopify_product_id BIGINT NOT NULL,
  product_title VARCHAR(500) NOT NULL,
  amount NUMERIC(14, 2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'COP',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketing_ad_spend_org_date
  ON marketing_ad_spend_entries (organization_id, spend_date DESC);

CREATE TABLE IF NOT EXISTS shopify_product_manual_pricing (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  shopify_product_id BIGINT NOT NULL,
  manual_product_price NUMERIC(14, 4),
  manual_avg_freight_price NUMERIC(14, 4),
  manual_product_price_motico NUMERIC(14, 4),
  manual_avg_freight_price_motico NUMERIC(14, 4),
  delivery_effectiveness_pct NUMERIC(7, 4),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, shopify_product_id)
);

CREATE INDEX IF NOT EXISTS idx_shopify_manual_pricing_org ON shopify_product_manual_pricing (organization_id);

CREATE TABLE IF NOT EXISTS motico_org_settings (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  logo_data_url TEXT,
  default_currency VARCHAR(8) NOT NULL DEFAULT 'COP',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS motico_manual_orders (
  id BIGSERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  order_name VARCHAR(64) NOT NULL,
  client_name VARCHAR(255) NOT NULL DEFAULT '',
  client_email VARCHAR(320) NOT NULL DEFAULT '',
  financial_status VARCHAR(32) NOT NULL DEFAULT 'pending',
  total_price NUMERIC(14, 4) NOT NULL DEFAULT 0,
  total_outstanding NUMERIC(14, 4),
  currency VARCHAR(8) NOT NULL DEFAULT '',
  shipping_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  product_summary VARCHAR(600) NOT NULL DEFAULT '',
  line_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  price_override NUMERIC(14, 4),
  quantity_override INTEGER,
  motico_status VARCHAR(32) NOT NULL DEFAULT 'sin_revisar',
  pago_al_recibir_override NUMERIC(14, 4) NOT NULL DEFAULT 0,
  total_a_pagar_override NUMERIC(14, 4),
  last_despachado_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_motico_manual_org_created ON motico_manual_orders (organization_id, created_at DESC);

/** Estado de cobro/pago (independiente del estado operativo del pedido). Clave order_ref: shopify:<id> o motico_manual:<id>. */
CREATE TABLE IF NOT EXISTS motico_relacion_pago_estado (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  order_ref VARCHAR(96) NOT NULL,
  estado_pago VARCHAR(32) NOT NULL DEFAULT 'pendiente_pago'
    CHECK (estado_pago IN ('pendiente_pago', 'pagado', 'cancelado', 'devolucion')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  pagos_por_nequi NUMERIC(14, 4) NOT NULL DEFAULT 0,
  UNIQUE (organization_id, order_ref)
);

CREATE INDEX IF NOT EXISTS idx_motico_relacion_pago_org ON motico_relacion_pago_estado (organization_id);

CREATE TABLE IF NOT EXISTS order_change_logs (
  id BIGSERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  order_source VARCHAR(32) NOT NULL CHECK (order_source IN ('shopify', 'motico_manual')),
  order_id BIGINT NOT NULL,
  action VARCHAR(64) NOT NULL,
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  user_name TEXT,
  user_email TEXT,
  user_role VARCHAR(64),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_change_logs_org_order
  ON order_change_logs (organization_id, order_source, order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_role_commissions (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  role_slug VARCHAR(64) NOT NULL,
  commission_percent NUMERIC(8, 4) NOT NULL DEFAULT 0,
  updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, role_slug)
);

CREATE INDEX IF NOT EXISTS idx_org_role_commissions_org
  ON organization_role_commissions (organization_id);

CREATE TABLE IF NOT EXISTS commission_payment_cuts (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  cut_kind VARCHAR(20) NOT NULL CHECK (cut_kind IN ('first_half', 'second_half', 'first_partial')),
  commission_total NUMERIC(14, 4) NOT NULL DEFAULT 0,
  ventas_despachadas_total NUMERIC(14, 4) NOT NULL DEFAULT 0,
  payment_status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid')),
  paid_at TIMESTAMPTZ,
  payment_proof_rel_path TEXT,
  updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, period_start, period_end)
);

CREATE INDEX IF NOT EXISTS idx_commission_payment_cuts_org_end
  ON commission_payment_cuts (organization_id, period_end DESC);

CREATE TABLE IF NOT EXISTS calculadora_cod_calculos (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  inputs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  kpis_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  currency VARCHAR(8) NOT NULL DEFAULT 'COP',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calc_cod_user_product ON calculadora_cod_calculos (user_id, product_name);
CREATE INDEX IF NOT EXISTS idx_calc_cod_user_product_created ON calculadora_cod_calculos (user_id, product_name, created_at DESC);

CREATE TABLE IF NOT EXISTS dashboard_content (
  id SERIAL PRIMARY KEY,
  type VARCHAR(20) NOT NULL CHECK (type IN ('banner', 'alert', 'news')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT,
  link_url TEXT,
  link_text TEXT,
  color VARCHAR(20) NOT NULL DEFAULT 'blue' CHECK (color IN ('green', 'yellow', 'red', 'blue')),
  active BOOLEAN NOT NULL DEFAULT true,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dashboard_content_active_order ON dashboard_content (active, order_index, id);

-- Hotmart webhook: optional organization columns (keep no semicolons inside -- lines: initDb splits on ;)
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan TEXT DEFAULT 'free';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS hotmart_email TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_activated_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_status TEXT DEFAULT 'trial';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS last_payment_at TIMESTAMPTZ;
ALTER TABLE organizations DROP CONSTRAINT IF EXISTS organizations_subscription_status_check;
ALTER TABLE organizations
  ADD CONSTRAINT organizations_subscription_status_check
  CHECK (subscription_status IN ('trial', 'active', 'expired'));

-- Pancake (chat WhatsApp + Pancake POS): embudo anuncio, conversacion, pedido, entrega
CREATE TABLE IF NOT EXISTS pancake_connections (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  page_id TEXT NOT NULL,
  page_access_token_enc TEXT NOT NULL,
  pos_shop_id TEXT,
  pos_api_key_enc TEXT,
  default_country_code VARCHAR(4) NOT NULL DEFAULT '57',
  status VARCHAR(20) NOT NULL DEFAULT 'connected',
  last_error TEXT,
  last_sync_at TIMESTAMPTZ,
  last_conversations_sync_at TIMESTAMPTZ,
  last_orders_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id)
);

CREATE TABLE IF NOT EXISTS pancake_conversations (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  conv_type VARCHAR(32),
  phone TEXT,
  alt_phones JSONB NOT NULL DEFAULT '[]'::jsonb,
  customer_name TEXT,
  ad_id TEXT,
  ad_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_phone BOOLEAN NOT NULL DEFAULT false,
  message_count INTEGER NOT NULL DEFAULT 0,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  tag_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  first_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, conversation_id)
);

CREATE INDEX IF NOT EXISTS idx_pancake_conv_org_first ON pancake_conversations (organization_id, first_at DESC);
CREATE INDEX IF NOT EXISTS idx_pancake_conv_org_phone ON pancake_conversations (organization_id, phone);
CREATE INDEX IF NOT EXISTS idx_pancake_conv_org_ad ON pancake_conversations (organization_id, ad_id);

-- Redes sociales extra de la misma empresa en Pancake (Facebook, Instagram, TikTok, otro WhatsApp).
-- La página principal sigue en pancake_connections; aquí van las demás, cada una con su token.
CREATE TABLE IF NOT EXISTS pancake_pages (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  page_id TEXT NOT NULL,
  page_access_token_enc TEXT NOT NULL,
  platform VARCHAR(20),
  name TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'connected',
  last_error TEXT,
  last_conversations_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, page_id)
);

CREATE TABLE IF NOT EXISTS pancake_orders (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  order_id TEXT NOT NULL,
  shop_id TEXT,
  phone TEXT,
  customer_name TEXT,
  source_name TEXT,
  conversation_id TEXT,
  ad_id TEXT,
  utm_source TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  status INTEGER,
  status_name TEXT,
  total_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  currency VARCHAR(16),
  status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  confirmed_at TIMESTAMPTZ,
  shipped_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  returned_at TIMESTAMPTZ,
  canceled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, order_id)
);

CREATE INDEX IF NOT EXISTS idx_pancake_orders_org_created ON pancake_orders (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pancake_orders_org_phone ON pancake_orders (organization_id, phone);

-- Suscripcion con Whop (3 dias de prueba con tarjeta, luego mensualidad)
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS whop_membership_id TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS whop_status TEXT;
-- Cobro fallido en Whop: fecha del primer fallo (cuenta los 7 días de gracia) y motivo que dio Whop
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS payment_failed_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS payment_failure_reason TEXT;
-- Empresas que Whop ya marcó como vencidas antes de guardar el fallo: la gracia de 7 días empieza al publicar esto
UPDATE organizations
   SET payment_failed_at = now(),
       payment_failure_reason = COALESCE(payment_failure_reason, 'El pago fue rechazado'),
       subscription_status = 'active',
       subscription_expires_at = now() + interval '7 days'
 WHERE whop_status = 'past_due' AND payment_failed_at IS NULL AND deleted_at IS NULL;

-- Marca de la empresa: logo que se ve en el menú lateral (data URL PNG/JPEG/WebP, reducido en el navegador)
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_data_url TEXT;
-- Plan de Whop contratado (mensual, 3, 6 o 12 meses)
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS whop_plan_id TEXT;
-- Membresía anterior cancelada al cambiar de plan (p. ej. de la prueba al anual): sus avisos se ignoran
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS whop_previous_membership_id TEXT;

CREATE TABLE IF NOT EXISTS whop_webhook_events (
  webhook_id TEXT PRIMARY KEY,
  event_type TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Varias empresas por cuenta: a qué empresas pertenece cada usuario y con qué rol.
-- users.organization_id queda como la última empresa usada (la que se abre al iniciar sesión).
CREATE TABLE IF NOT EXISTS organization_members (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, organization_id)
);
CREATE INDEX IF NOT EXISTS idx_organization_members_org ON organization_members (organization_id);

-- Empresa eliminada por su propietario (se oculta; los datos no se borran)
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS deleted_reason TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS deleted_by INTEGER;
-- Empresa eliminada cuyo pago pasó a otra empresa nueva del mismo dueño (cupo por empresa).
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS whop_transferred_to INTEGER;
-- Archivar (se puede reactivar tal como estaba) o eliminar (definitivo: los datos se borran en purge_after).
-- Las empresas ocultas antes de existir esta columna (NULL) se tratan como archivadas.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS deletion_kind VARCHAR(10);
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS purge_after TIMESTAMPTZ;
-- Miembros que estaban activos cuando se archivó la empresa: vuelven al reactivarla.
ALTER TABLE organization_members ADD COLUMN IF NOT EXISTS archived_active BOOLEAN NOT NULL DEFAULT false;
-- Empresas borradas del todo: cuentan para que la siguiente empresa no tenga prueba gratis.
ALTER TABLE users ADD COLUMN IF NOT EXISTS purged_organizations INTEGER NOT NULL DEFAULT 0;

-- País y moneda de cada empresa (la moneda se usa en toda la app). Las empresas antiguas quedan sin país
-- y con la moneda que ya tenían en sus plantillas, o COP.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS country_code VARCHAR(2);
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS currency_code VARCHAR(8);
UPDATE organizations o SET currency_code = COALESCE((SELECT UPPER(m.default_currency) FROM motico_org_settings m WHERE m.organization_id = o.id), 'COP') WHERE o.currency_code IS NULL;

-- Verificación en dos pasos con app de autenticación (secreto cifrado, códigos de respaldo como hash)
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_enc TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery_hashes TEXT[];
-- Zona horaria del usuario (IANA). timezone_auto = la toma del dispositivo al entrar
ALTER TABLE users ADD COLUMN IF NOT EXISTS timezone VARCHAR(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS timezone_auto BOOLEAN NOT NULL DEFAULT true;
-- Foto del usuario (data URL pequeña, la reduce el navegador)
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_data_url TEXT;
-- Teléfono con indicativo (+573001234567)
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(24);
-- Empresa recién registrada: falta poner su nombre y qué vende
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS needs_setup BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS model_chosen BOOLEAN NOT NULL DEFAULT false;
-- Permiso para email marketing: fecha en que marcó la casilla (NULL = no aceptó).
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_consent_at TIMESTAMPTZ;

-- Dropi (MCP oficial, OAuth por empresa, solo lectura): pedidos para el Reporte Dropi sin subir el Excel
CREATE TABLE IF NOT EXISTS dropi_oauth_clients (
  redirect_uri TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dropi_oauth_states (
  state TEXT PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id INTEGER,
  code_verifier TEXT NOT NULL,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- Whop como fuente de datos de la empresa (modelo Plataformas): su clave de API, cifrada
CREATE TABLE IF NOT EXISTS whop_data_connections (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  api_key_enc TEXT NOT NULL,
  account_id TEXT,
  account_title TEXT,
  connected_by INTEGER,
  status VARCHAR(20) NOT NULL DEFAULT 'connected',
  last_error TEXT,
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Whop (servicios): tipo de pago que el usuario fija para cada producto y plan
CREATE TABLE IF NOT EXISTS whop_pay_rules (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  product TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT '',
  kind VARCHAR(12) NOT NULL CHECK (kind IN ('anticipo','final','completo')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, product, plan)
);
ALTER TABLE whop_pay_rules ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS dropi_connections (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  access_token_enc TEXT NOT NULL,
  refresh_token_enc TEXT,
  token_expires_at TIMESTAMPTZ,
  scope TEXT,
  connected_by INTEGER,
  status VARCHAR(20) NOT NULL DEFAULT 'connected',
  last_error TEXT,
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dropi_orders (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  order_id TEXT NOT NULL,
  status TEXT,
  customer_name TEXT,
  customer_phone TEXT,
  city TEXT,
  total DOUBLE PRECISION NOT NULL DEFAULT 0,
  currency VARCHAR(16),
  payment_method TEXT,
  carrier TEXT,
  rate_type TEXT,
  tracking_code TEXT,
  order_created_at TIMESTAMP,
  order_updated_at TIMESTAMPTZ,
  items JSONB,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, order_id)
);

CREATE INDEX IF NOT EXISTS idx_dropi_orders_org_created ON dropi_orders (organization_id, order_created_at DESC);

-- Embudos de venta: a qué embudo va cada campaña de Meta cuando el usuario corrige la clasificación automática
CREATE TABLE IF NOT EXISTS embudo_campaign_overrides (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL,
  funnel VARCHAR(16) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, campaign_id)
);

-- Modelo de negocio de la empresa: decide qué módulos ve en el menú.
-- fisico = productos físicos (el de siempre), servicio, plataforma (apps), coaching (coaching y cursos).
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS business_model VARCHAR(20) NOT NULL DEFAULT 'fisico';
-- Dentro de productos físicos: dropshipping o producto propio (inventario importado o fabricado).
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS physical_variant VARCHAR(20);

-- Productos físicos · Finanzas: gastos fijos (arriendo, nómina, software…). mensual = cada mes desde start_date; unico = solo ese día.
CREATE TABLE IF NOT EXISTS fixed_expenses (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT,
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  frequency VARCHAR(10) NOT NULL DEFAULT 'mensual',
  start_date DATE NOT NULL,
  end_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fixed_expenses_org ON fixed_expenses (organization_id);

-- Productos físicos · Logística manual: para quien no tiene plataforma logística conectada.
CREATE TABLE IF NOT EXISTS logistics_manual_entries (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  carrier TEXT,
  despachados INTEGER NOT NULL DEFAULT 0,
  entregados INTEGER NOT NULL DEFAULT 0,
  devueltos INTEGER NOT NULL DEFAULT 0,
  flete_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  recaudo_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_logistics_manual_org_date ON logistics_manual_entries (organization_id, entry_date DESC);

-- Productos físicos · Logística complementario: datos que la conexión no trae (Dropi no trae costo del producto ni flete).
CREATE TABLE IF NOT EXISTS logistics_product_costs (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  source VARCHAR(20) NOT NULL DEFAULT 'dropi',
  product_key TEXT NOT NULL,
  product_name TEXT,
  unit_cost DOUBLE PRECISION,
  avg_freight DOUBLE PRECISION,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, source, product_key)
);

-- Finanzas de ecommerce: ajustes de costos por empresa (recaudo contra entrega, pasarela, 4x1000, flete de devolución).
CREATE TABLE IF NOT EXISTS finance_settings (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  cod_collection_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  gateway_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  gateway_fixed DOUBLE PRECISION NOT NULL DEFAULT 0,
  bank_tax_pct DOUBLE PRECISION NOT NULL DEFAULT 0.4,
  return_freight_pct DOUBLE PRECISION NOT NULL DEFAULT 100,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Mismo producto en Dropi y en Shopify (para compartir costo y flete).
CREATE TABLE IF NOT EXISTS product_links (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  dropi_key TEXT NOT NULL,
  shopify_product_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, dropi_key)
);
ALTER TABLE finance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_links ENABLE ROW LEVEL SECURITY;

-- Gastos del mes: meta de ventas y estado (abierto/cerrado) por mes, y presupuesto contra real por categoría.
CREATE TABLE IF NOT EXISTS month_budgets (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  month CHAR(7) NOT NULL,
  sales_goal DOUBLE PRECISION NOT NULL DEFAULT 0,
  closed BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, month)
);
CREATE TABLE IF NOT EXISTS month_expenses (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  month CHAR(7) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  category TEXT NOT NULL,
  budget DOUBLE PRECISION NOT NULL DEFAULT 0,
  actual DOUBLE PRECISION NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, month, kind, category)
);
-- Vigencia de costos: cada cambio de costo o flete de un producto queda con su fecha (los pedidos usan el costo que valía ese día).
CREATE TABLE IF NOT EXISTS cost_history (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  source VARCHAR(20) NOT NULL DEFAULT 'dropi',
  product_key TEXT NOT NULL,
  valid_from DATE NOT NULL,
  unit_cost DOUBLE PRECISION,
  avg_freight DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, source, product_key, valid_from)
);
ALTER TABLE cost_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE month_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE month_expenses ENABLE ROW LEVEL SECURITY;

-- Presentaciones: páginas HTML propias (diagramas, propuestas) que se comparten con un enlace público.
CREATE TABLE IF NOT EXISTS presentations (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  public_id TEXT NOT NULL UNIQUE,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_presentations_org ON presentations (organization_id, updated_at DESC);

-- Archivos de cada presentación: index.html y sus imágenes.
CREATE TABLE IF NOT EXISTS presentation_files (
  id SERIAL PRIMARY KEY,
  presentation_id INTEGER NOT NULL REFERENCES presentations (id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  data BYTEA NOT NULL,
  UNIQUE (presentation_id, path)
);

-- Dominio propio de la empresa para compartir presentaciones (ej. presentaciones.raizko.com).
CREATE TABLE IF NOT EXISTS org_custom_domains (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  domain TEXT NOT NULL UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  render_domain_id TEXT,
  last_error TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_custom_domains_org ON org_custom_domains (organization_id);

-- Embudo de WhatsApp por etapas: qué etiqueta(s) de Pancake marcan cada etapa (inicio, oferta, link de pago…)
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS stage_tags JSONB NOT NULL DEFAULT '{}'::jsonb;
-- Forma de pago de los pedidos de Pancake POS: anticipado (prepaid) o contra entrega (cod)
ALTER TABLE pancake_orders ADD COLUMN IF NOT EXISTS payment_type VARCHAR(12);
ALTER TABLE pancake_orders ADD COLUMN IF NOT EXISTS prepaid_amount DOUBLE PRECISION;
ALTER TABLE pancake_orders ADD COLUMN IF NOT EXISTS cod_amount DOUBLE PRECISION;
ALTER TABLE pancake_orders ADD COLUMN IF NOT EXISTS payment_raw JSONB;
-- Fases automáticas del embudo de WhatsApp (sin etiquetas): señales detectadas leyendo los mensajes
ALTER TABLE pancake_conversations ADD COLUMN IF NOT EXISTS from_id TEXT;
ALTER TABLE pancake_conversations ADD COLUMN IF NOT EXISTS stage_signals JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE pancake_conversations ADD COLUMN IF NOT EXISTS signals_conv_updated TIMESTAMPTZ;
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS stage_rules JSONB NOT NULL DEFAULT '{}'::jsonb;
-- Etapas del embudo personalizadas por negocio, etiquetas de mayorista y uso de contra entrega (pancakeStageConfig)
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS stage_config JSONB NOT NULL DEFAULT '{}'::jsonb;
-- Etiquetado automático por etapa (pancakeAutoTag): configuración y etapa más alta ya etiquetada
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS stage_autotag JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE pancake_conversations ADD COLUMN IF NOT EXISTS autotag_stage SMALLINT;
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS stage_autotag_status JSONB;
-- Números de prueba (pancakeTestPhones): «Limpiar chat» reinicia el chat como cliente nuevo y saca sus datos previos de las métricas
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS test_phones JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE pancake_conversations ADD COLUMN IF NOT EXISTS reset_at TIMESTAMPTZ;
-- Revisión rápida (cada minuto) de chats recientes de WhatsApp para el etiquetado automático
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS last_quick_sync_at TIMESTAMPTZ;
-- Etapa más alta ya etiquetada en el embudo de 7 etapas (sustituye a autotag_stage, que usaba el orden antiguo de 5)
ALTER TABLE pancake_conversations ADD COLUMN IF NOT EXISTS autotag_rank SMALLINT;
-- Posición más alta ya etiquetada contando las etapas propias del negocio (base × 10; sustituye a autotag_rank)
ALTER TABLE pancake_conversations ADD COLUMN IF NOT EXISTS autotag_pos SMALLINT;
-- Sincronización con Pancake CRM (pancakeCrm): configuración, API key cifrada, último resultado y estado por chat
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS crm_config JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS crm_api_key_enc TEXT;
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS crm_status JSONB;
ALTER TABLE pancake_connections ADD COLUMN IF NOT EXISTS crm_synced_at TIMESTAMPTZ;
ALTER TABLE pancake_conversations ADD COLUMN IF NOT EXISTS crm_state JSONB;
-- Prospectos del CRM para contar el embudo (sin nombres ni teléfonos)
CREATE TABLE IF NOT EXISTS pancake_crm_leads (
  organization_id INTEGER NOT NULL,
  record_id TEXT NOT NULL,
  stage TEXT,
  last_stage TEXT,
  kind TEXT,
  page_id TEXT,
  conversation_id TEXT,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ,
  PRIMARY KEY (organization_id, record_id)
);
ALTER TABLE pancake_crm_leads ADD COLUMN IF NOT EXISTS channel TEXT;
-- Guía generada en el POS (impreso, esperando recogida o enviado) y número de guía de la transportadora
ALTER TABLE pancake_orders ADD COLUMN IF NOT EXISTS guide_at TIMESTAMPTZ;
ALTER TABLE pancake_orders ADD COLUMN IF NOT EXISTS tracking_code TEXT;
ALTER TABLE pancake_orders ADD COLUMN IF NOT EXISTS test_excluded BOOLEAN NOT NULL DEFAULT false;
-- Permisos personales (pantalla Permisos): módulos de un usuario concreto en una empresa. Si hay fila, manda sobre su rol.
CREATE TABLE IF NOT EXISTS organization_member_modules (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  full_access BOOLEAN NOT NULL DEFAULT false,
  modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);
-- Códigos de conexión (pantalla Permisos): quien lo canjea entra en la empresa con ese rol. Caducan a los 30 días.
CREATE TABLE IF NOT EXISTS organization_join_codes (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  uses INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_org_join_codes_org ON organization_join_codes (organization_id);

-- Solicitudes de privacidad de Shopify. Sin datos del comprador: solo tienda, tipo y números de referencia.
CREATE TABLE IF NOT EXISTS shopify_privacy_requests (
  id SERIAL PRIMARY KEY,
  shop_domain TEXT NOT NULL,
  topic TEXT NOT NULL,
  organization_ids INTEGER[] NOT NULL DEFAULT '{}',
  reference TEXT,
  order_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  erased INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE shopify_privacy_requests ENABLE ROW LEVEL SECURITY;

-- Archivos: carpetas y documentos privados de la empresa (PDF, Word, Excel, imágenes).
CREATE TABLE IF NOT EXISTS file_folders (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES file_folders (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS org_files (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  folder_id INTEGER REFERENCES file_folders (id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data BYTEA NOT NULL,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_files_org ON org_files (organization_id, folder_id);
ALTER TABLE presentations ADD COLUMN IF NOT EXISTS folder_id INTEGER REFERENCES file_folders (id) ON DELETE SET NULL;
ALTER TABLE file_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_files ENABLE ROW LEVEL SECURITY;
-- Link público de un PDF (/pdf/<código>): vacío = privado.
ALTER TABLE org_files ADD COLUMN IF NOT EXISTS share_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_files_share_token ON org_files (share_token) WHERE share_token IS NOT NULL;

-- Google Drive de la empresa (solo Raizko por ahora): permiso drive.file, carpeta «KOVO»
CREATE TABLE IF NOT EXISTS drive_oauth_states (
  state TEXT PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id INTEGER,
  code_verifier TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS drive_connections (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  google_email TEXT,
  refresh_token_enc TEXT NOT NULL,
  folder_id TEXT,
  connected_by INTEGER,
  status VARCHAR(20) NOT NULL DEFAULT 'connected',
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE drive_oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE drive_connections ENABLE ROW LEVEL SECURITY;

-- Shopify con app propia: llaves que vencen cada hora y se renuevan solas.
ALTER TABLE IF EXISTS shopify_connections_v2 ADD COLUMN IF NOT EXISTS refresh_token_encrypted TEXT;
ALTER TABLE IF EXISTS shopify_connections_v2 ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS shopify_connections_v2 ADD COLUMN IF NOT EXISTS refresh_expires_at TIMESTAMPTZ;

-- Control de gestión: costeos guardados por producto, reglas y canal de cada campaña; productos de cada pedido de Poscake.
CREATE TABLE IF NOT EXISTS cg_costings (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  product_key TEXT NOT NULL,
  product_name TEXT NOT NULL,
  label TEXT NOT NULL,
  price DOUBLE PRECISION NOT NULL,
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  rates JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cg_costings_org ON cg_costings (organization_id, product_key);
CREATE TABLE IF NOT EXISTS cg_settings (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  campaign_channels JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE cg_costings ENABLE ROW LEVEL SECURITY;
ALTER TABLE cg_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE pancake_orders ADD COLUMN IF NOT EXISTS items JSONB;

-- Control de gestión: presupuesto anual de gastos fijos y plan mensual (meta de EBITDA y pedidos por producto).
CREATE TABLE IF NOT EXISTS cg_fixed_budget (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, year)
);
CREATE TABLE IF NOT EXISTS cg_plans (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  month CHAR(7) NOT NULL,
  ebitda_goal DOUBLE PRECISION NOT NULL DEFAULT 0,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  approved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, month)
);
ALTER TABLE cg_fixed_budget ENABLE ROW LEVEL SECURITY;
ALTER TABLE cg_plans ENABLE ROW LEVEL SECURITY;

-- Espacio personal (Finanzas): cuentas, movimientos, presupuesto y reglas de categoría.
-- Un espacio personal es una fila de organizations con business_model = 'personal'.
CREATE TABLE IF NOT EXISTS pf_accounts (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  bank TEXT NOT NULL DEFAULT 'otro',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pf_transactions (
  id BIGSERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  account_id INTEGER REFERENCES pf_accounts (id) ON DELETE SET NULL,
  occurred_on DATE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  amount NUMERIC(16, 2) NOT NULL,
  category TEXT NOT NULL DEFAULT 'Sin categoría',
  category_manual BOOLEAN NOT NULL DEFAULT false,
  source TEXT NOT NULL DEFAULT 'manual',
  external_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS pf_transactions_dedupe ON pf_transactions (organization_id, external_key) WHERE external_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS pf_transactions_by_date ON pf_transactions (organization_id, occurred_on DESC);
CREATE TABLE IF NOT EXISTS pf_budgets (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  amount NUMERIC(16, 2) NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, category)
);
CREATE TABLE IF NOT EXISTS pf_rules (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  pattern TEXT NOT NULL,
  category TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE pf_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pf_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pf_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE pf_rules ENABLE ROW LEVEL SECURITY;

-- Finanzas personales: el presupuesto es por mes. Los límites que ya existían pasan al mes actual.
ALTER TABLE pf_budgets ADD COLUMN IF NOT EXISTS month CHAR(7);
UPDATE pf_budgets SET month = to_char(now() AT TIME ZONE 'America/Bogota', 'YYYY-MM') WHERE month IS NULL;
ALTER TABLE pf_budgets ALTER COLUMN month SET NOT NULL;
ALTER TABLE pf_budgets DROP CONSTRAINT IF EXISTS pf_budgets_pkey;
CREATE UNIQUE INDEX IF NOT EXISTS pf_budgets_month_category ON pf_budgets (organization_id, month, category);

-- Finanzas personales: categorías de gasto propias (renombrar, añadir, quitar)
CREATE TABLE IF NOT EXISTS pf_categories (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, name)
);
ALTER TABLE pf_categories ENABLE ROW LEVEL SECURITY;

-- Finanzas personales: categorías en dos niveles (categoría → gastos). Cada categoría de siempre pasa a ser
-- un grupo con un gasto del mismo nombre.
CREATE TABLE IF NOT EXISTS pf_category_groups (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, name)
);
ALTER TABLE pf_category_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE pf_categories ADD COLUMN IF NOT EXISTS parent TEXT;
UPDATE pf_categories SET parent = name WHERE parent IS NULL;
INSERT INTO pf_category_groups (organization_id, name, position)
  SELECT organization_id, parent, MIN(position) FROM pf_categories GROUP BY organization_id, parent ON CONFLICT DO NOTHING;

-- Marketing para empresas de servicios: estrategia, piezas de contenido, leads, pruebas, inteligencia de mercado y gasto manual.
CREATE TABLE IF NOT EXISTS mk_strategy (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  step TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, step)
);
CREATE TABLE IF NOT EXISTS mk_pieces (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'reel',
  stage TEXT NOT NULL DEFAULT 'idea',
  segment TEXT NOT NULL DEFAULT '',
  angle TEXT NOT NULL DEFAULT '',
  mk_type TEXT NOT NULL DEFAULT 'organico',
  funnel_stage TEXT NOT NULL DEFAULT 'atraer',
  script TEXT NOT NULL DEFAULT '',
  slides JSONB NOT NULL DEFAULT '[]'::jsonb,
  due_on DATE,
  published_on DATE,
  link TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mk_pieces_by_org ON mk_pieces (organization_id, stage);
CREATE TABLE IF NOT EXISTS mk_leads (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  mk_type TEXT NOT NULL DEFAULT 'pago',
  piece_id INTEGER REFERENCES mk_pieces (id) ON DELETE SET NULL,
  campaign TEXT NOT NULL DEFAULT '',
  service TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'nuevo',
  created_on DATE NOT NULL DEFAULT CURRENT_DATE,
  responded_min INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mk_leads_by_date ON mk_leads (organization_id, created_on DESC);
CREATE TABLE IF NOT EXISTS mk_tests (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  tested_on DATE NOT NULL DEFAULT CURRENT_DATE,
  change_text TEXT NOT NULL,
  expected TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  decision TEXT NOT NULL DEFAULT 'seguir',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mk_intel (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'anuncio',
  competitor TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  days_active INTEGER NOT NULL DEFAULT 0,
  angle TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'prueba',
  offer TEXT NOT NULL DEFAULT '',
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mk_spend (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  month CHAR(7) NOT NULL,
  mk_type TEXT NOT NULL DEFAULT 'hibrido',
  amount NUMERIC(16, 2) NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE mk_strategy ENABLE ROW LEVEL SECURITY;
-- Tarjetas de producción: red social y responsable de cada pieza, y cargo de cada persona del equipo.
ALTER TABLE mk_pieces ADD COLUMN IF NOT EXISTS network TEXT NOT NULL DEFAULT '';
ALTER TABLE mk_pieces ADD COLUMN IF NOT EXISTS owner_user_id INTEGER REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE organization_members ADD COLUMN IF NOT EXISTS job_title TEXT NOT NULL DEFAULT '';
-- Por dónde se va a vender con la pieza (módulo Creativos): social, whatsapp, web o tsl_vsl; vacío si no se ha elegido.
ALTER TABLE mk_pieces ADD COLUMN IF NOT EXISTS destino TEXT NOT NULL DEFAULT '';
ALTER TABLE mk_pieces ENABLE ROW LEVEL SECURITY;
ALTER TABLE mk_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE mk_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE mk_intel ENABLE ROW LEVEL SECURITY;
ALTER TABLE mk_spend ENABLE ROW LEVEL SECURITY;

-- Venta para empresas de servicios: oportunidades, tareas de seguimiento, objeciones y cadencia.
CREATE TABLE IF NOT EXISTS vt_deals (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  service TEXT NOT NULL DEFAULT '',
  amount NUMERIC(16, 2) NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'conversacion',
  reached INTEGER NOT NULL DEFAULT 0,
  lead_id INTEGER REFERENCES mk_leads (id) ON DELETE SET NULL,
  piece_id INTEGER REFERENCES mk_pieces (id) ON DELETE SET NULL,
  mk_type TEXT NOT NULL DEFAULT 'pago',
  angle TEXT NOT NULL DEFAULT '',
  owner TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  valid_until DATE,
  lost_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_on DATE NOT NULL DEFAULT CURRENT_DATE,
  stage_changed_on DATE NOT NULL DEFAULT CURRENT_DATE,
  closed_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vt_deals_by_org ON vt_deals (organization_id, stage);
CREATE TABLE IF NOT EXISTS vt_tasks (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  deal_id INTEGER REFERENCES vt_deals (id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT '',
  due_on DATE NOT NULL DEFAULT CURRENT_DATE,
  done BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vt_tasks_by_org ON vt_tasks (organization_id, done, due_on);
CREATE TABLE IF NOT EXISTS vt_objections (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  times INTEGER NOT NULL DEFAULT 0,
  won INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vt_settings (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  cadence JSONB NOT NULL DEFAULT '[]'::jsonb,
  script TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE vt_deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE vt_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE vt_objections ENABLE ROW LEVEL SECURITY;
ALTER TABLE vt_settings ENABLE ROW LEVEL SECURITY;

-- Proyectos en curso (servicios): lo vendido que se está entregando, en seis etapas
CREATE TABLE IF NOT EXISTS pj_projects (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  service TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  owner TEXT NOT NULL DEFAULT '',
  amount NUMERIC(16, 2) NOT NULL DEFAULT 0,
  stage INTEGER NOT NULL DEFAULT 1 CHECK (stage BETWEEN 1 AND 6),
  due_on DATE,
  hours_est NUMERIC(8, 2) NOT NULL DEFAULT 0,
  deal_id INTEGER REFERENCES vt_deals (id) ON DELETE SET NULL,
  tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  hours JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  stage_changed_on DATE NOT NULL DEFAULT CURRENT_DATE,
  closed_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pj_projects_by_org ON pj_projects (organization_id, stage);
ALTER TABLE pj_projects ENABLE ROW LEVEL SECURITY;

-- Organigrama: áreas (ramas con su color) y puestos con sus funciones. El puesto sin área es la cabeza del organigrama.
CREATE TABLE IF NOT EXISTS og_areas (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#2f6fe4',
  icon TEXT NOT NULL DEFAULT '',
  objective TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS og_areas_by_org ON og_areas (organization_id, position);
ALTER TABLE og_areas ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS og_roles (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  area_id INTEGER REFERENCES og_areas (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  person_name TEXT NOT NULL DEFAULT '',
  mission TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  functions JSONB NOT NULL DEFAULT '[]'::jsonb,
  kpis JSONB NOT NULL DEFAULT '[]'::jsonb,
  tools JSONB NOT NULL DEFAULT '[]'::jsonb,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS og_roles_by_org ON og_roles (organization_id, area_id, position);
ALTER TABLE og_roles ENABLE ROW LEVEL SECURITY;

-- Control de gestión: con qué ID de producto de Dropi se cruza cada producto de Shopify.
CREATE TABLE IF NOT EXISTS shopify_product_dropi_ids (
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  shopify_product_id BIGINT NOT NULL,
  dropi_product_id TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, shopify_product_id)
);
ALTER TABLE shopify_product_dropi_ids ENABLE ROW LEVEL SECURITY;

-- Motor creativo (empresas de servicios) y conector de Claude (OAuth + MCP).
CREATE TABLE IF NOT EXISTS mc_motor (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mc_oauth_clients (
  client_id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL DEFAULT '',
  redirect_uris JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mc_oauth_requests (
  id_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES mc_oauth_clients (client_id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  state TEXT,
  code_challenge TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS mc_grants (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES mc_oauth_clients (client_id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  code_hash TEXT UNIQUE,
  code_challenge TEXT,
  code_expires_at TIMESTAMPTZ,
  access_hash TEXT UNIQUE,
  access_expires_at TIMESTAMPTZ,
  refresh_hash TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS mc_grants_by_org ON mc_grants (organization_id);
ALTER TABLE mc_motor ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc_oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc_oauth_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc_grants ENABLE ROW LEVEL SECURITY;

-- Imágenes de las piezas de Producción creativa, por versiones, con su aprobación.
CREATE TABLE IF NOT EXISTS mk_piece_images (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  piece_id INTEGER NOT NULL REFERENCES mk_pieces (id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente',
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (piece_id, version)
);
CREATE INDEX IF NOT EXISTS mk_piece_images_by_org ON mk_piece_images (organization_id, piece_id);
-- Permisos de un solo uso para que Claude suba una imagen a una pieza.
CREATE TABLE IF NOT EXISTS mc_upload_tickets (
  token_hash TEXT PRIMARY KEY,
  grant_id INTEGER NOT NULL REFERENCES mc_grants (id) ON DELETE CASCADE,
  piece_id INTEGER NOT NULL REFERENCES mk_pieces (id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE mk_piece_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc_upload_tickets ENABLE ROW LEVEL SECURITY;

-- Comprobantes de acceso: prueba de entrega del servicio para la pasarela de pagos.
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_version TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_ip TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS integration_purge_warned_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS access_activated_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS access_email_sent_at TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS access_reminder_sent_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS access_activity_days (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  organization_id INTEGER NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  day DATE NOT NULL,
  sessions INTEGER NOT NULL DEFAULT 1,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip TEXT,
  PRIMARY KEY (user_id, organization_id, day)
);
CREATE INDEX IF NOT EXISTS access_activity_days_by_org ON access_activity_days (organization_id);
ALTER TABLE access_activity_days ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS mk_brain (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE mk_brain ENABLE ROW LEVEL SECURITY;

-- Base de marketing («Recomiéndame todo»): idea, investigación y los puntos que aprueba la persona.
CREATE TABLE IF NOT EXISTS mk_base (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE mk_base ENABLE ROW LEVEL SECURITY;

-- Llave de la API de Anthropic de cada empresa (cifrada) y su tope de gasto; y el gasto de IA por uso.
CREATE TABLE IF NOT EXISTS mk_ai_keys (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  key_enc TEXT,
  last4 TEXT,
  verified_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'ok',
  cap_usd NUMERIC(10,2) NOT NULL DEFAULT 30,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE mk_ai_keys ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS mk_ai_usage (
  id BIGSERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd NUMERIC(10,4) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS mk_ai_usage_org_created ON mk_ai_usage (organization_id, created_at);
ALTER TABLE mk_ai_usage ENABLE ROW LEVEL SECURITY;

-- KIE.ai (imágenes y videos): llave cifrada por empresa y los trabajos pedidos, con su costo estimado.
CREATE TABLE IF NOT EXISTS mk_kie_keys (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  key_enc TEXT,
  last4 TEXT,
  cap_usd NUMERIC(10,2) NOT NULL DEFAULT 20,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE mk_kie_keys ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS mk_kie_jobs (
  id BIGSERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  piece_id INTEGER NOT NULL REFERENCES mk_pieces(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'creando',
  cost_usd NUMERIC(10,4) NOT NULL DEFAULT 0,
  result_url TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mk_kie_jobs_org_created ON mk_kie_jobs (organization_id, created_at);
ALTER TABLE mk_kie_jobs ENABLE ROW LEVEL SECURITY;

-- Sistema agéntico: agentes por empresa, con cerebro, horario y responsable. Todo acotado por organization_id.
CREATE TABLE IF NOT EXISTS ag_config (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  pausado BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE ag_config ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS ag_agentes (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  tecnico BOOLEAN NOT NULL DEFAULT false,
  activo BOOLEAN NOT NULL DEFAULT false,
  autonomia TEXT NOT NULL DEFAULT 'propone',
  horario JSONB NOT NULL DEFAULT '{}'::jsonb,
  cerebro JSONB NOT NULL DEFAULT '{}'::jsonb,
  responsable_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);
ALTER TABLE ag_agentes ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS ag_errores (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  agente_id INTEGER NOT NULL REFERENCES ag_agentes(id) ON DELETE CASCADE,
  que_paso TEXT NOT NULL,
  leccion TEXT NOT NULL DEFAULT '',
  guardada_en TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'abierto',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ag_errores_org ON ag_errores (organization_id, created_at DESC);
ALTER TABLE ag_errores ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS ag_tareas (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  agente_id INTEGER NOT NULL REFERENCES ag_agentes(id) ON DELETE CASCADE,
  titulo TEXT NOT NULL,
  detalle TEXT NOT NULL DEFAULT '',
  objetivo TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'sin',
  progreso INTEGER NOT NULL DEFAULT 0,
  nota TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ag_tareas_org ON ag_tareas (organization_id, estado);
-- Pasos de flujo que hace una persona o el sistema (sin agente) y dependencias entre pasos.
ALTER TABLE ag_tareas ALTER COLUMN agente_id DROP NOT NULL;
ALTER TABLE ag_tareas ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'agente';
ALTER TABLE ag_tareas ADD COLUMN IF NOT EXISTS espera JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE ag_tareas ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS ag_historial (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  agente_id INTEGER REFERENCES ag_agentes(id) ON DELETE SET NULL,
  accion TEXT NOT NULL,
  detalle TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ag_historial_org ON ag_historial (organization_id, created_at DESC);
ALTER TABLE ag_historial ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS ag_informes (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  semaforo TEXT NOT NULL DEFAULT 'verde',
  hallazgos JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ag_informes_org ON ag_informes (organization_id, fecha DESC);
ALTER TABLE ag_informes ENABLE ROW LEVEL SECURITY;

-- Foto del agente (data URL pequeña); vacío = avatar ilustrado por defecto.
ALTER TABLE ag_agentes ADD COLUMN IF NOT EXISTS avatar TEXT;

-- Flujos guardados: una cadena de pasos (agente + texto) que el cliente lanza cuando quiera.
CREATE TABLE IF NOT EXISTS ag_flujos (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  pasos JSONB NOT NULL DEFAULT '[]'::jsonb,
  veces INTEGER NOT NULL DEFAULT 0,
  ultima_vez TIMESTAMPTZ,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE ag_flujos ADD COLUMN IF NOT EXISTS carpeta TEXT NOT NULL DEFAULT 'posicionamiento';
-- Carpetas propias de la empresa (además de las 5 fijas del Inicio del Sistema agéntico).
CREATE TABLE IF NOT EXISTS ag_carpetas (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  nombre TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);
-- Carpetas fijas que la empresa decidió quitar de su Inicio (se pueden restaurar).
CREATE TABLE IF NOT EXISTS ag_carpetas_ocultas (
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  PRIMARY KEY (organization_id, slug)
);
ALTER TABLE ag_carpetas_ocultas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ag_carpetas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ag_flujos ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_ag_flujos_org ON ag_flujos (organization_id);
-- Automatización de procesos (empresas de servicios): reservas de Cal.com → prospectos del CRM de Pancake.
-- token: parte secreta de la dirección del webhook. config: modo, teléfonos de prueba, recetas y campos.
CREATE TABLE IF NOT EXISTS auto_conexiones (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  preguntas JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Registro de todo lo que entra y lo que KOVO hizo. payload solo se guarda mientras hay que reintentar.
CREATE TABLE IF NOT EXISTS auto_actividad (
  id BIGSERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  origen TEXT NOT NULL,
  evento TEXT NOT NULL,
  contacto TEXT,
  accion TEXT,
  resultado TEXT NOT NULL,
  detalle TEXT,
  record_id TEXT,
  intentos INTEGER NOT NULL DEFAULT 0,
  proximo_intento TIMESTAMPTZ,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auto_actividad_org ON auto_actividad (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auto_actividad_reintento ON auto_actividad (proximo_intento) WHERE proximo_intento IS NOT NULL;
ALTER TABLE auto_conexiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE auto_actividad ENABLE ROW LEVEL SECURITY;
-- CRM de Pancake conectado sin la página de Pancake (empresas que aún no tienen su WhatsApp en Pancake).
-- Cuando se conecta Pancake, la clave pasa a pancake_connections.
ALTER TABLE auto_conexiones ADD COLUMN IF NOT EXISTS crm_config JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE auto_conexiones ADD COLUMN IF NOT EXISTS crm_api_key_enc TEXT;
-- Correos automáticos: cuando un prospecto del CRM pasa a una etapa, KOVO le envía una plantilla con el servicio de envío
-- de la empresa (Brevo, Resend o SMTP). token: parte secreta de la dirección que se pega en el CRM. clave_enc: API key o
-- contraseña SMTP cifrada. auto_correo_envios: qué regla ya se envió a qué prospecto (una sola vez).
CREATE TABLE IF NOT EXISTS auto_correo (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  clave_enc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS auto_correo_envios (
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  regla_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, regla_id, record_id)
);
-- Último aviso recibido del CRM: { fecha, detalle }.
ALTER TABLE auto_correo ADD COLUMN IF NOT EXISTS ultimo_aviso JSONB;
ALTER TABLE auto_correo ENABLE ROW LEVEL SECURITY;
ALTER TABLE auto_correo_envios ENABLE ROW LEVEL SECURITY;

-- Estados de WhatsApp: cada imagen de una secuencia tiene su posición; el video de un estado se guarda aparte.
ALTER TABLE mk_piece_images ADD COLUMN IF NOT EXISTS slot INTEGER NOT NULL DEFAULT 1;
ALTER TABLE mk_kie_jobs ADD COLUMN IF NOT EXISTS slot INTEGER NOT NULL DEFAULT 1;
ALTER TABLE mk_kie_jobs ADD COLUMN IF NOT EXISTS prompt TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS mk_piece_videos (
  piece_id INTEGER PRIMARY KEY REFERENCES mk_pieces(id) ON DELETE CASCADE,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE mk_piece_videos ENABLE ROW LEVEL SECURITY;

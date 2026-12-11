'use strict';

/**
 * Solicitudes de privacidad de Shopify.
 *
 *   customers/redact       → borra los datos personales de un comprador
 *   shop/redact            → borra los datos personales de una tienda que desinstaló la app
 *   customers/data_request → queda anotada para que se entregue la información al comerciante
 *
 * Se borra lo que identifica a la persona y se conservan montos y estados, para no dañar las cuentas del negocio.
 */

const ERASED_NAME = 'Dato borrado';

/** SQL compartido con las pruebas, que lo evalúan en modo solo lectura. */
const SQL = {
  /** $1 empresas, $2 correo, $3 últimos 10 dígitos del teléfono. */
  matchBuyer: `organization_id = ANY($1::int[]) AND (
      ($2 <> '' AND lower(trim(client_email)) = $2)
      OR ($3 <> '' AND right(regexp_replace(coalesce(shipping_json->>'phone', ''), '[^0-9]', '', 'g'), 10) = $3))`,
  matchFormOrders: `organization_id = ANY($1::int[]) AND shipping_json->>'ingest_source' LIKE 'shopify_form%'`,
  shipping: `shipping_json || '{"name":"${ERASED_NAME}","phone":"","address1":"","address2":"","zip":""}'::jsonb`,
  summary: `split_part(product_summary, ' · Observación:', 1)`,
  lineItems: `CASE WHEN jsonb_typeof(line_items_json) = 'array'
      THEN coalesce((SELECT jsonb_agg(e || '{"properties":[]}'::jsonb) FROM jsonb_array_elements(line_items_json) e), '[]'::jsonb)
      ELSE line_items_json END`,
  logPayload: `payload - 'client_name' - 'shipping_address_override'`,
};

const eraseManualOrders = (where) => `UPDATE motico_manual_orders
    SET client_name = '${ERASED_NAME}', client_email = '', shipping_json = ${SQL.shipping},
        product_summary = ${SQL.summary}, line_items_json = ${SQL.lineItems}, updated_at = now()
  WHERE ${where}
  RETURNING id`;

const toIds = (list) => (Array.isArray(list) ? list.map((x) => String(x)).filter((x) => /^\d{1,18}$/.test(x)) : []);

function buyerKeys(customer) {
  const email = String(customer?.email || '').trim().toLowerCase();
  const digits = String(customer?.phone || '').replace(/\D/g, '');
  return { email, phone: digits.length >= 7 ? digits.slice(-10) : '' };
}

/** Empresas de KOVO que tuvieron conectada esa tienda. */
async function organizationsForShop(db, shop) {
  const { rows } = await db.query(
    `SELECT organization_id AS id FROM shopify_connections WHERE lower(shop_domain) = lower($1)
     UNION SELECT organization_id FROM shopify_connections_v2 WHERE lower(shop_domain) = lower($1)
     UNION SELECT id FROM organizations WHERE lower(shopify_shop_domain) = lower($1)`,
    [shop],
  );
  return rows.map((r) => Number(r.id));
}

async function clearLogs(db, orgIds, source, orderIds) {
  await db.query(
    `UPDATE order_change_logs SET payload = ${SQL.logPayload}
      WHERE organization_id = ANY($1::int[]) AND order_source = $2 AND ($3::bigint[] IS NULL OR order_id = ANY($3::bigint[]))`,
    [orgIds, source, orderIds],
  );
}

async function redactCustomer(db, orgIds, payload) {
  let erased = 0;
  const orderIds = toIds(payload?.orders_to_redact);
  if (orderIds.length) {
    const r = await db.query(
      `UPDATE shopify_order_local_fields SET shipping_address_override = NULL, updated_at = now()
        WHERE organization_id = ANY($1::int[]) AND shopify_order_id = ANY($2::bigint[]) AND shipping_address_override IS NOT NULL`,
      [orgIds, orderIds],
    );
    erased += r.rowCount;
    await clearLogs(db, orgIds, 'shopify', orderIds);
  }
  const { email, phone } = buyerKeys(payload?.customer);
  if (email || phone) {
    const r = await db.query(eraseManualOrders(SQL.matchBuyer), [orgIds, email, phone]);
    erased += r.rowCount;
    if (r.rowCount) await clearLogs(db, orgIds, 'motico_manual', r.rows.map((x) => x.id));
  }
  return erased;
}

async function redactShop(db, orgIds, shop) {
  // Si la empresa volvió a conectar una tienda, no se puede saber qué dato es de cuál: no se toca.
  const { rows } = await db.query(
    `SELECT organization_id AS id FROM shopify_connections WHERE organization_id = ANY($1::int[]) AND status = 'connected'
     UNION SELECT organization_id FROM shopify_connections_v2 WHERE organization_id = ANY($1::int[]) AND lower(trim(status)) = 'connected'`,
    [orgIds],
  );
  const active = new Set(rows.map((r) => Number(r.id)));
  const gone = orgIds.filter((id) => !active.has(id));
  if (!gone.length) return 0;

  const local = await db.query(
    `UPDATE shopify_order_local_fields SET shipping_address_override = NULL, updated_at = now()
      WHERE organization_id = ANY($1::int[]) AND shipping_address_override IS NOT NULL`,
    [gone],
  );
  await clearLogs(db, gone, 'shopify', null);
  const forms = await db.query(eraseManualOrders(SQL.matchFormOrders), [gone]);
  if (forms.rowCount) await clearLogs(db, gone, 'motico_manual', forms.rows.map((x) => x.id));
  await db.query(
    `UPDATE shopify_connections SET access_token = '', updated_at = now()
      WHERE organization_id = ANY($1::int[]) AND lower(shop_domain) = lower($2) AND status <> 'connected'`,
    [gone, shop],
  );
  return local.rowCount + forms.rowCount;
}

/**
 * Atiende una solicitud ya verificada. Todo en una transacción: si algo falla, Shopify la vuelve a enviar.
 * Del comprador solo se anota el número de la solicitud y de los pedidos, nunca su nombre, correo o teléfono.
 */
async function handlePrivacyRequest(pool, topic, shop, payload) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const orgIds = await organizationsForShop(client, shop);
    let erased = 0;
    if (orgIds.length && topic === 'customers/redact') erased = await redactCustomer(client, orgIds, payload);
    if (orgIds.length && topic === 'shop/redact') erased = await redactShop(client, orgIds, shop);
    const reference = payload?.data_request?.id ?? payload?.customer?.id ?? payload?.shop_id ?? null;
    const orders = toIds(payload?.orders_requested || payload?.orders_to_redact);
    await client.query(
      `INSERT INTO shopify_privacy_requests (shop_domain, topic, organization_ids, reference, order_ids, erased)
       VALUES ($1, $2, $3::int[], $4, $5::jsonb, $6)`,
      [shop, topic, orgIds, reference == null ? null : String(reference), JSON.stringify(orders), erased],
    );
    await client.query('COMMIT');
    return { organizations: orgIds.length, erased };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { handlePrivacyRequest, buyerKeys, SQL, ERASED_NAME };

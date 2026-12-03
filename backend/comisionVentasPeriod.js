const { ymdInZone, zonedDayStartMs } = require('./userTimezone');

/**
 * Pedidos despachados cuya FECHA DE DESPACHO cae en [sinceMs, untilExclusiveMs).
 * Fecha de despacho = last_despachado_at (se marca al pasar a despachado); si falta, updated_at.
 * Así un pedido creado el 25 de noviembre y despachado el 1 de diciembre cuenta el 1 de diciembre.
 * amount = null en Shopify significa «usar el total de Shopify».
 */
async function loadCommissionDespachadosInRange(
  pool,
  organizationId,
  sinceMs,
  untilExclusiveMs,
  normalizeLegacyMoticoEstadoToUnified,
) {
  const since = new Date(sinceMs).toISOString();
  const until = new Date(untilExclusiveMs).toISOString();
  const shopify = [];
  try {
    const sRows = await pool.query(
      `SELECT shopify_order_id, internal_status, price_override, updated_by,
              COALESCE(last_despachado_at, updated_at) AS despachado_at
       FROM shopify_order_local_fields
       WHERE organization_id = $1
         AND COALESCE(last_despachado_at, updated_at) >= $2::timestamptz
         AND COALESCE(last_despachado_at, updated_at) < $3::timestamptz`,
      [organizationId, since, until],
    );
    for (const r of sRows.rows) {
      if (normalizeLegacyMoticoEstadoToUnified(r.internal_status) !== 'despachado') continue;
      const orderId = Number(r.shopify_order_id);
      if (!Number.isFinite(orderId) || orderId <= 0) continue;
      let amount = null;
      if (r.price_override != null && String(r.price_override).trim() !== '') {
        const amountRaw = Number(r.price_override);
        if (Number.isFinite(amountRaw) && amountRaw >= 0) amount = amountRaw;
      }
      const fb = Number(r.updated_by);
      shopify.push({
        orderId,
        amount,
        despachado_at: r.despachado_at,
        fallback_user_id: Number.isFinite(fb) && fb > 0 ? fb : null,
      });
    }
  } catch (e) {
    if (e && e.code !== '42P01') throw e;
  }

  const manual = [];
  try {
    const mRows = await pool.query(
      `SELECT id, motico_status, price_override, total_price, created_by,
              COALESCE(last_despachado_at, updated_at) AS despachado_at
       FROM motico_manual_orders
       WHERE organization_id = $1
         AND COALESCE(last_despachado_at, updated_at) >= $2::timestamptz
         AND COALESCE(last_despachado_at, updated_at) < $3::timestamptz`,
      [organizationId, since, until],
    );
    for (const r of mRows.rows) {
      if (normalizeLegacyMoticoEstadoToUnified(r.motico_status) !== 'despachado') continue;
      const orderId = Number(r.id);
      if (!Number.isFinite(orderId) || orderId <= 0) continue;
      const hasOvr = r.price_override != null && String(r.price_override).trim() !== '';
      const ovr = hasOvr ? Number(r.price_override) : NaN;
      const totalPrice = Number(r.total_price);
      const amount =
        Number.isFinite(ovr) && ovr >= 0 ? ovr : Number.isFinite(totalPrice) && totalPrice >= 0 ? totalPrice : 0;
      const fb = Number(r.created_by);
      manual.push({
        orderId,
        amount,
        despachado_at: r.despachado_at,
        fallback_user_id: Number.isFinite(fb) && fb > 0 ? fb : null,
      });
    }
  } catch (e) {
    if (e && e.code !== '42P01') throw e;
  }
  return { shopify, manual };
}

/**
 * Totales de comisión por ventas (misma lógica que GET /api/comision-ventas/roles) en un rango
 * [sinceMs, untilExclusiveMs) sobre la fecha de despacho.
 */
async function computeOrganizationCommissionPeriodTotals(
  pool,
  organizationId,
  sinceMs,
  untilExclusiveMs,
  {
    listOrganizationRoleRows,
    fetchShopifyTotalsByOrderIds,
    normalizeLegacyMoticoEstadoToUnified,
  },
) {
  const roleRows = await listOrganizationRoleRows(organizationId);
  const commissionBySlug = new Map();
  try {
    const cRows = await pool.query(
      `SELECT role_slug, commission_percent FROM organization_role_commissions WHERE organization_id = $1`,
      [organizationId],
    );
    for (const r of cRows.rows) {
      const slug = String(r.role_slug || '').trim();
      const pct = Number(r.commission_percent);
      if (!slug) continue;
      commissionBySlug.set(slug, Number.isFinite(pct) && pct >= 0 ? pct : 0);
    }
  } catch (e) {
    if (e && e.code !== '42P01') throw e;
  }

  const { shopify: shopifyDespachados, manual: manualDespachados } = await loadCommissionDespachadosInRange(
    pool,
    organizationId,
    sinceMs,
    untilExclusiveMs,
    normalizeLegacyMoticoEstadoToUnified,
  );

  const queryLatestActorMap = async (orderSource, orderIds) => {
    const out = new Map();
    if (!orderIds.length) return out;
    try {
      const q = await pool.query(
        `SELECT DISTINCT ON (order_id) order_id, user_id, user_name, user_email, user_role
         FROM order_change_logs
         WHERE organization_id = $1 AND order_source = $2 AND order_id = ANY($3::bigint[])
         ORDER BY order_id, created_at DESC, id DESC`,
        [organizationId, orderSource, orderIds],
      );
      for (const r of q.rows) {
        const id = Number(r.order_id);
        if (!Number.isFinite(id) || id <= 0) continue;
        const roleSlug = String(r.user_role || '').trim() || 'sin_asignar';
        const userId = Number(r.user_id);
        out.set(id, {
          role_slug: roleSlug,
          user_id: Number.isFinite(userId) && userId > 0 ? userId : null,
          user_name: String(r.user_name || '').trim(),
          user_email: String(r.user_email || '').trim(),
        });
      }
    } catch (e) {
      if (e && e.code === '42P01') return out;
      throw e;
    }
    return out;
  };

  const shopActorMap = await queryLatestActorMap(
    'shopify',
    shopifyDespachados.map((x) => x.orderId),
  );
  const manualActorMap = await queryLatestActorMap(
    'motico_manual',
    manualDespachados.map((x) => x.orderId),
  );

  const missingShopifyTotals = shopifyDespachados.filter((x) => x.amount == null).map((x) => x.orderId);
  const shopifyFetchedTotals = await fetchShopifyTotalsByOrderIds(organizationId, missingShopifyTotals);

  const ventasByRole = new Map();
  const roleLabelBySlug = new Map(roleRows.map((r) => [String(r.slug), String(r.label || r.slug)]));
  const membersByKey = new Map();
  try {
    const um = await pool.query(
      `SELECT u.id, u.name, u.email, m.role
       FROM organization_members m JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1 AND m.is_active = true AND u.is_active = true`,
      [organizationId],
    );
    for (const m of um.rows) {
      const id = Number(m.id);
      if (!Number.isFinite(id) || id <= 0) continue;
      const roleSlug = String(m.role || '').trim() || 'member';
      membersByKey.set(`uid:${id}`, {
        member_id: id,
        role_slug: roleSlug,
        role_label: String(roleLabelBySlug.get(roleSlug) || roleSlug || 'Sin rol'),
      });
    }
  } catch (e) {
    if (e && e.code !== '42P01') throw e;
  }

  const resolveActor = (actorRaw, fallbackUserIdRaw) => {
    const actor = actorRaw && typeof actorRaw === 'object' ? actorRaw : {};
    const actorUserIdRaw = Number(actor.user_id);
    const fallbackUserId = Number(fallbackUserIdRaw);
    const userId =
      Number.isFinite(actorUserIdRaw) && actorUserIdRaw > 0
        ? actorUserIdRaw
        : Number.isFinite(fallbackUserId) && fallbackUserId > 0
          ? fallbackUserId
          : null;
    let roleSlug = String(actor.role_slug || '').trim();
    if (userId != null) {
      const seeded = membersByKey.get(`uid:${userId}`);
      if (seeded) {
        if (!roleSlug) roleSlug = String(seeded.role_slug || '').trim();
      }
    }
    if (!roleSlug) roleSlug = 'sin_asignar';
    return { user_id: userId, role_slug: roleSlug };
  };

  const addToRole = (slugRaw, amountRaw) => {
    const amount = Number(amountRaw);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const slug = String(slugRaw || '').trim() || 'sin_asignar';
    ventasByRole.set(slug, Number(ventasByRole.get(slug) || 0) + amount);
  };

  for (const o of shopifyDespachados) {
    const actor = resolveActor(shopActorMap.get(o.orderId), o.fallback_user_id);
    const roleSlug = String(actor.role_slug || 'sin_asignar');
    const amount = o.amount != null ? o.amount : Number(shopifyFetchedTotals.get(o.orderId) || 0);
    addToRole(roleSlug, amount);
  }
  for (const o of manualDespachados) {
    const actor = resolveActor(manualActorMap.get(o.orderId), o.fallback_user_id);
    const roleSlug = String(actor.role_slug || 'sin_asignar');
    addToRole(roleSlug, o.amount);
  }

  const baseRows = roleRows.map((r) => {
    const slug = String(r.slug);
    const ventas = Number(ventasByRole.get(slug) || 0);
    const percent = Number(commissionBySlug.get(slug) || 0);
    const gain = ventas * (percent / 100);
    return { role_slug: slug, ventas_despachadas_total: ventas, commission_percent: percent, gain };
  });

  if (ventasByRole.has('sin_asignar')) {
    baseRows.push({
      role_slug: 'sin_asignar',
      ventas_despachadas_total: Number(ventasByRole.get('sin_asignar') || 0),
      commission_percent: 0,
      gain: 0,
    });
  }

  const totals = baseRows.reduce(
    (acc, r) => {
      acc.ventas_despachadas_total += Number(r.ventas_despachadas_total || 0);
      acc.commission_percent_total += Number(r.commission_percent || 0);
      acc.gain_total += Number(r.gain || 0);
      return acc;
    },
    { ventas_despachadas_total: 0, commission_percent_total: 0, gain_total: 0 },
  );

  return {
    gain_total: Number(totals.gain_total || 0),
    ventas_total: Number(totals.ventas_despachadas_total || 0),
  };
}

/**
 * Primera fecha (updated_at) de pedidos Shopify o manuales ya en estado despachado (misma regla que comisiones).
 */
async function findMinDespachadoCommissionUpdatedAtMs(pool, organizationId, normalizeLegacyMoticoEstadoToUnified) {
  let min = null;
  try {
    const sRows = await pool.query(
      `SELECT internal_status, COALESCE(last_despachado_at, updated_at) AS updated_at
       FROM shopify_order_local_fields WHERE organization_id = $1`,
      [organizationId],
    );
    for (const r of sRows.rows) {
      if (normalizeLegacyMoticoEstadoToUnified(r.internal_status) !== 'despachado') continue;
      const t = Date.parse(String(r.updated_at || ''));
      if (!Number.isFinite(t)) continue;
      if (min == null || t < min) min = t;
    }
  } catch (e) {
    if (e && e.code !== '42P01') throw e;
  }
  try {
    const mRows = await pool.query(
      `SELECT motico_status, COALESCE(last_despachado_at, updated_at) AS updated_at
       FROM motico_manual_orders WHERE organization_id = $1`,
      [organizationId],
    );
    for (const r of mRows.rows) {
      if (normalizeLegacyMoticoEstadoToUnified(r.motico_status) !== 'despachado') continue;
      const t = Date.parse(String(r.updated_at || ''));
      if (!Number.isFinite(t)) continue;
      if (min == null || t < min) min = t;
    }
  } catch (e) {
    if (e && e.code !== '42P01') throw e;
  }
  return min;
}

function lastDayOfMonth(y, monthIndex) {
  return new Date(Date.UTC(y, monthIndex + 1, 0)).getUTCDate();
}

function ymdStr(y, monthIndex, day) {
  return `${y}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Cortes cerrados: si el primer despacho no es día 1, un corte inicial hasta fin de ese mes;
 * luego quincenas 1–15 y 16–último día de cada mes. Un corte se incluye solo si ya terminó (now >= fin exclusivo).
 * Los días empiezan y terminan a medianoche de la zona horaria `tz` (no en UTC).
 */
function buildClosedCommissionCutSpecs(firstDispatchMs, nowMs, tz = 'UTC') {
  const specs = [];
  const fd = ymdInZone(firstDispatchMs, tz);
  const y0 = fd.y;
  const m0 = fd.m - 1;
  const day0 = fd.d;
  const dayStart = (y, monthIndex, day) => zonedDayStartMs(y, monthIndex + 1, day, tz);

  const pushClosed = (cut_kind, y, monthIndex, startDay, endDay) => {
    const untilExclusiveMs = dayStart(y, monthIndex, endDay + 1);
    if (nowMs < untilExclusiveMs) return false;
    specs.push({
      cut_kind,
      periodStartStr: ymdStr(y, monthIndex, startDay),
      periodEndStr: ymdStr(y, monthIndex, endDay),
      sinceMs: dayStart(y, monthIndex, startDay),
      untilExclusiveMs,
    });
    return true;
  };

  const emitFullMonthsFrom = (startY, startM) => {
    let cy = startY;
    let cm = startM;
    for (let guard = 0; guard < 2400; guard += 1) {
      const uh1 = dayStart(cy, cm, 16);
      if (nowMs < uh1) break;
      specs.push({
        cut_kind: 'first_half',
        periodStartStr: ymdStr(cy, cm, 1),
        periodEndStr: ymdStr(cy, cm, 15),
        sinceMs: dayStart(cy, cm, 1),
        untilExclusiveMs: uh1,
      });
      const ld = lastDayOfMonth(cy, cm);
      const uh2 = dayStart(cy, cm, ld + 1);
      if (nowMs < uh2) break;
      specs.push({
        cut_kind: 'second_half',
        periodStartStr: ymdStr(cy, cm, 16),
        periodEndStr: ymdStr(cy, cm, ld),
        sinceMs: dayStart(cy, cm, 16),
        untilExclusiveMs: uh2,
      });
      cm += 1;
      if (cm > 11) {
        cm = 0;
        cy += 1;
      }
    }
  };

  if (day0 > 1) {
    const ld0 = lastDayOfMonth(y0, m0);
    pushClosed('first_partial', y0, m0, day0, ld0);
    let ny = y0;
    let nm = m0 + 1;
    if (nm > 11) {
      nm = 0;
      ny += 1;
    }
    emitFullMonthsFrom(ny, nm);
  } else {
    emitFullMonthsFrom(y0, m0);
  }

  return specs;
}

module.exports = {
  loadCommissionDespachadosInRange,
  computeOrganizationCommissionPeriodTotals,
  findMinDespachadoCommissionUpdatedAtMs,
  buildClosedCommissionCutSpecs,
};

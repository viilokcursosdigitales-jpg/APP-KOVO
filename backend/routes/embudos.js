'use strict';

const express = require('express');
const { buildEmbudosCached, clearEmbudosCache } = require('../embudos/embudosService');

const ALLOWED_DAYS = new Set([7, 30, 90]);
const ALLOWED_FUNNELS = new Set(['web', 'mensajes', 'ninguno']);

/**
 * @param {{
 *   pool: import('pg').Pool,
 *   verifyToken: Function,
 *   scopeToOrganization: Function,
 *   requireModuleAccess: (id: string) => Function,
 *   requireRole: Function,
 *   getShopContext: (organizationId: number) => Promise<{ connected: boolean, timezone?: string, currency?: string, loadOrders?: Function }>,
 *   getMetaContext: (organizationId: number) => Promise<{ actIds: string[], accessToken: string, run: Function } | null>,
 * }} deps
 */
module.exports = function createEmbudosRouter({ pool, verifyToken, scopeToOrganization, requireModuleAccess, requireRole, getShopContext, getMetaContext }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization, requireModuleAccess('embudos_venta'));

  router.get('/', async (req, res) => {
    try {
      const daysRaw = Number(req.query.days) || 30;
      const days = ALLOWED_DAYS.has(daysRaw) ? daysRaw : 30;
      const organizationId = req.organizationId;
      const [shop, meta] = await Promise.all([
        getShopContext(organizationId).catch((e) => ({ connected: true, error: e.message })),
        getMetaContext(organizationId).catch((e) => ({ connected: true, reason: `Meta: ${e.message}` })),
      ]);
      const loadShopifyOrders = async (minIso, maxIso) => {
        if (!shop.connected || !shop.loadOrders) return { connected: !!shop.connected, ok: !shop.error, error: shop.error, orders: [] };
        const r = await shop.loadOrders(minIso, maxIso);
        return { connected: true, currency: shop.currency, ...r };
      };
      const data = await buildEmbudosCached(
        { pool, organizationId, days, timezone: shop.timezone || 'America/Bogota', meta, loadShopifyOrders },
        { refresh: String(req.query.refresh || '') === '1' },
      );
      res.json(data);
    } catch (e) {
      console.error('[embudos]', e);
      res.status(500).json({ error: 'No se pudieron calcular los embudos' });
    }
  });

  /** Corrige a qué embudo va una campaña de Meta (web, mensajes, ninguno) o vuelve al automático (auto). */
  router.put('/campaigns/:campaignId', requireRole('owner', 'admin'), async (req, res) => {
    try {
      const campaignId = String(req.params.campaignId || '').trim();
      const funnel = String((req.body && req.body.funnel) || '').trim();
      if (!/^\d+$/.test(campaignId)) return res.status(400).json({ error: 'Campaña no válida' });
      if (funnel === 'auto') {
        await pool.query('DELETE FROM embudo_campaign_overrides WHERE organization_id = $1 AND campaign_id = $2', [req.organizationId, campaignId]);
      } else if (ALLOWED_FUNNELS.has(funnel)) {
        await pool.query(
          `INSERT INTO embudo_campaign_overrides (organization_id, campaign_id, funnel, updated_at)
           VALUES ($1, $2, $3, now())
           ON CONFLICT (organization_id, campaign_id) DO UPDATE SET funnel = EXCLUDED.funnel, updated_at = now()`,
          [req.organizationId, campaignId, funnel],
        );
      } else {
        return res.status(400).json({ error: 'Embudo no válido' });
      }
      clearEmbudosCache(req.organizationId);
      res.json({ ok: true });
    } catch (e) {
      console.error('[embudos] override', e);
      res.status(500).json({ error: 'No se pudo guardar el cambio' });
    }
  });

  return router;
};

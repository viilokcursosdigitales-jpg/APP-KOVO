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
      // Rango libre (tablero de marketing): since/until y, para comparar, prevSince/prevUntil.
      let custom = null;
      if (req.query.since || req.query.until) {
        const q = (k) => String(req.query[k] || '');
        const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
        const span = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;
        const since = q('since');
        const until = q('until');
        if (!isYmd(since) || !isYmd(until) || since > until) return res.status(400).json({ error: 'Rango de fechas no válido' });
        if (span(since, until) > 366) return res.status(400).json({ error: 'Elige un rango de hasta 1 año' });
        let prevSince = q('prevSince');
        let prevUntil = q('prevUntil');
        if (!isYmd(prevSince) || !isYmd(prevUntil) || prevSince > prevUntil || prevUntil >= since || span(prevSince, prevUntil) > 366) {
          // Sin comparación válida: el mismo número de días justo antes.
          const n = span(since, until);
          const d = new Date(`${since}T12:00:00Z`);
          d.setUTCDate(d.getUTCDate() - 1);
          prevUntil = d.toISOString().slice(0, 10);
          d.setUTCDate(d.getUTCDate() - (n - 1));
          prevSince = d.toISOString().slice(0, 10);
        }
        custom = { since, until, prevSince, prevUntil };
      }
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
        { pool, organizationId, days, timezone: shop.timezone || 'America/Bogota', meta, loadShopifyOrders, custom },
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

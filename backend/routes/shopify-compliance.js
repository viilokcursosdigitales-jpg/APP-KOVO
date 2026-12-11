const express = require('express');
const { verifyShopifyWebhookHmac } = require('../shopifyService');
const { handlePrivacyRequest } = require('../shopifyPrivacy');

const TOPICS = ['customers/redact', 'shop/redact', 'customers/data_request'];

/** Webhooks de privacidad de Shopify. No se escribe en los registros ningún dato del comprador. */
module.exports = function createShopifyComplianceRouter({ pool }) {
  const router = express.Router();
  const secret = String(process.env.SHOPIFY_API_SECRET || '').trim();

  const handle = (route) => async (req, res) => {
    const rawBody = req.rawBody || (Buffer.isBuffer(req.body) ? req.body : null);
    if (!secret || !rawBody || !verifyShopifyWebhookHmac(rawBody, req.get('X-Shopify-Hmac-Sha256'), secret)) {
      return res.status(401).send('Unauthorized');
    }
    const topic = route || String(req.get('X-Shopify-Topic') || '').trim();
    let payload = null;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).send('Bad request');
    }
    const shop = String(req.get('X-Shopify-Shop-Domain') || payload?.shop_domain || '').trim().toLowerCase();
    if (!TOPICS.includes(topic) || !shop) return res.status(200).send('OK');
    try {
      const result = await handlePrivacyRequest(pool, topic, shop, payload);
      console.log(`[shopify privacidad] ${topic} ${shop}: ${result.organizations} empresa(s), ${result.erased} registro(s) borrados`);
      return res.status(200).send('OK');
    } catch (e) {
      console.error(`[shopify privacidad] ${topic} ${shop}:`, e.message);
      return res.status(500).send('Error');
    }
  };

  for (const topic of TOPICS) router.post(`/${topic}`, handle(topic));
  router.post('/', handle(null));
  return router;
};

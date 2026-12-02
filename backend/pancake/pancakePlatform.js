'use strict';

/**
 * Red social de una página de Pancake según su ID:
 *   waba_123… → WhatsApp · igo_123… → Instagram · tt_123… → TikTok · 123… (solo números) → Facebook.
 */
const PLATFORM_LABELS = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  other: 'Otra red',
};

function platformOf(pageId) {
  const id = String(pageId || '').toLowerCase();
  if (id.startsWith('waba_') || id.startsWith('wa_')) return 'whatsapp';
  if (id.startsWith('igo_') || id.startsWith('ig_')) return 'instagram';
  if (id.startsWith('tt_') || id.startsWith('tiktok_')) return 'tiktok';
  if (/^\d+$/.test(id)) return 'facebook';
  return 'other';
}

module.exports = { PLATFORM_LABELS, platformOf };

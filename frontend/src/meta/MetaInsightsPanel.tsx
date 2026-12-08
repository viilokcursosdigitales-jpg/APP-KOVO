import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, orgScopedKey } from '../auth/api';
import { ds } from '../design-system/ds';
import { MetaDataIssueCard, MetaFetchErrorPanel, MetaLiveDataStrip } from './MetaApiStatusBanner';
import { MetaCampaignProductAssign } from './MetaCampaignProductAssign';
import {
  type CampaignProductLinkDetail,
  campaignLinkHasPrimary,
  campaignLinkIncludesProduct,
  parseCampaignLinkDetailsFromApi,
} from './campaignProductLinks';
import {
  aggregateTargetsForProducts,
  campaignIdForInsightRow,
  evaluateInsightAgainstTargets,
  insightMetricCellBg,
  insightRowBg,
  type ProductMarketingTargets,
} from './marketingTargetEval';
import { formatMetaMoneyWhole } from './formatMetaMoney';
import { resolveMetaDataIssue } from './metaDataIssues';
import { getOrgLocale } from '../utils/orgCurrency';

export type MetaInsightPeriod = 'hoy' | 'ayer' | '3d' | '7d' | '14d' | '30d' | 'este_ano' | 'custom';

const PERIOD_LABELS: Record<MetaInsightPeriod, string> = {
  hoy: 'Hoy',
  ayer: 'Ayer',
  '3d': 'Últimos 3 días',
  '7d': 'Últimos 7 días',
  '14d': 'Últimos 14 días',
  '30d': 'Últimos 30 días',
  este_ano: 'Este año',
  custom: 'Personalizado',
};

function formatNumber(n: number): string {
  return new Intl.NumberFormat('es-ES').format(Math.round(n));
}

const formatMoney2 = formatMetaMoneyWhole;

function formatPct(n: number, decimals = 1): string {
  return `${n.toFixed(decimals)}%`;
}

function readMetaInsightsCache(key: string): MetaInsightsCacheEntry | null {
  try {
    const raw = localStorage.getItem(orgScopedKey(META_INSIGHTS_CACHE_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MetaInsightsCacheStore;
    if (!parsed || typeof parsed !== 'object') return null;
    const hit = parsed[key];
    if (!hit || typeof hit !== 'object') return null;
    if (!Number.isFinite(hit.updatedAt) || Date.now() - hit.updatedAt > META_INSIGHTS_CACHE_TTL_MS) return null;
    return hit;
  } catch {
    return null;
  }
}

function writeMetaInsightsCache(key: string, entry: Omit<MetaInsightsCacheEntry, 'updatedAt'>) {
  try {
    const raw = localStorage.getItem(orgScopedKey(META_INSIGHTS_CACHE_KEY));
    const parsed = raw ? ((JSON.parse(raw) as MetaInsightsCacheStore) ?? {}) : {};
    const next: MetaInsightsCacheStore = {
      ...parsed,
      [key]: {
        updatedAt: Date.now(),
        ...entry,
      },
    };
    const keys = Object.keys(next).sort((a, b) => (next[b]?.updatedAt || 0) - (next[a]?.updatedAt || 0));
    const limited: MetaInsightsCacheStore = {};
    for (const k of keys.slice(0, 12)) limited[k] = next[k];
    localStorage.setItem(orgScopedKey(META_INSIGHTS_CACHE_KEY), JSON.stringify(limited));
  } catch {
    /* noop */
  }
}

/** ROAS como en Meta Ads (decimales, no redondeo entero). */
function formatRoasMeta(n: number) {
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `${n.toLocaleString(getOrgLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 3 })}×`;
}

type InsightLevel = 'campaigns' | 'adsets' | 'ads';

type CampaignActivityFilter = 'active' | 'inactive' | 'all';

type ShopifyProductOption = { id: number; title: string };

type InsightRow = {
  adAccountId: string;
  adAccountName: string;
  id: string;
  name: string;
  status: string;
  campaignId: string;
  adsetId: string;
  impressions: number;
  clicks: number;
  spend: number;
  cpm: number;
  cpc: number;
  ctr: number;
  reach: number;
  purchases: number;
  revenue: number;
  roas: number;
  cpa: number;
  level: string;
};

function isMetaEntityActive(status: string): boolean {
  return String(status || '').trim().toUpperCase() === 'ACTIVE';
}

function rowHasSpend(row: InsightRow): boolean {
  const spendNum = Number(row.spend);
  return Number.isFinite(spendNum) && spendNum > 0;
}

function rowMatchesActivityFilter(row: InsightRow, filter: CampaignActivityFilter): boolean {
  const active = isMetaEntityActive(row.status);
  if (filter === 'active') return active;
  if (filter === 'inactive') return !active;
  return true;
}

function rowPassesActivitySpendGate(
  row: InsightRow,
  filter: CampaignActivityFilter,
  period: MetaInsightPeriod,
): boolean {
  if (!rowMatchesActivityFilter(row, filter)) return false;
  if (filter === 'inactive') return true;
  if (filter === 'active' && period !== 'hoy') {
    // En periodos pasados Meta incluye entidades con gasto aunque hoy estén pausadas.
    return rowHasSpend(row);
  }
  return rowHasSpend(row);
}

const FILTER_PRODUCT_UNASSIGNED = '__unassigned__';

function mergeCampaignCatalogWithPeriodInsights(catalog: InsightRow[], periodRows: InsightRow[]): InsightRow[] {
  const byId = new Map<string, InsightRow>();
  for (const r of catalog) {
    const id = String(r.id || '').trim();
    if (!id) continue;
    byId.set(id, { ...r });
  }
  for (const r of periodRows) {
    const id = String(r.id || '').trim();
    if (!id) continue;
    const prev = byId.get(id);
    byId.set(
      id,
      prev
        ? { ...prev, ...r, name: r.name || prev.name, status: r.status || prev.status, adAccountName: r.adAccountName || prev.adAccountName }
        : r,
    );
  }
  return [...byId.values()];
}

function campaignIdForProductLinkFilter(row: InsightRow, level: InsightLevel): string {
  return level === 'campaigns' ? String(row.id) : String(row.campaignId || '');
}

function rowMatchesProductLinkFilter(
  row: InsightRow,
  level: InsightLevel,
  filterProductId: string,
  campaignLinkDetails: Record<string, CampaignProductLinkDetail>,
  campaignProductLinksReady: boolean,
): boolean {
  if (!filterProductId.trim()) return true;
  const cid = campaignIdForProductLinkFilter(row, level);
  if (!cid) return false;
  const link = campaignLinkDetails[cid];
  if (filterProductId === FILTER_PRODUCT_UNASSIGNED) {
    if (!campaignProductLinksReady) return true;
    return !campaignLinkHasPrimary(link);
  }
  const pid = Number.parseInt(filterProductId, 10);
  if (!Number.isFinite(pid)) return true;
  return campaignLinkIncludesProduct(link, pid);
}

type Totals = {
  impressions: number;
  clicks: number;
  spend: number;
  purchases: number;
  revenue: number;
  cpm: number;
  cpc: number;
  ctr: number;
  roas: number;
  cpa: number;
};
type MetaInsightsCacheEntry = {
  updatedAt: number;
  rows: InsightRow[];
  allCampaignRows?: InsightRow[];
  totals: Totals | null;
  accountTotals: Totals | null;
  partialErrors: { adAccountId: string; error: string }[];
  meta: { datePreset: string; fetchedAt: string } | null;
};
type MetaInsightsCacheStore = Record<string, MetaInsightsCacheEntry>;
const META_INSIGHTS_CACHE_KEY = 'kovo_meta_insights_cache_v1';
const META_INSIGHTS_CACHE_TTL_MS = 1000 * 60 * 10;

/** Fila campaña sin producto Shopify vinculado (Campañas Meta → lista Campañas). */
const CAMPAIGN_ROW_MISSING_PRODUCT_BG = 'rgba(58, 12, 16, 0.42)';

type ShopifyOrderAttribution = {
  productIds?: number[];
  utm?: Record<string, string>;
  landingSite?: string;
  referringSite?: string;
  sourceName?: string;
  total?: string;
  shopifyTotal?: string;
  price_override?: number | null;
};

function normalizeAttributionKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function digitsOnlyKey(s: string): string {
  return String(s || '').replace(/\D/g, '');
}

/** Query params de una URL (igual criterio que backend: landing pisa referrer en claves repetidas). */
function collectQueryParamsFromUrl(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  const s = String(raw || '').trim();
  if (!s) return out;
  try {
    const href =
      s.startsWith('http://') || s.startsWith('https://')
        ? s
        : `https://shop.local${s.startsWith('/') ? '' : '/'}${s}`;
    const u = new URL(href);
    u.searchParams.forEach((v, k) => {
      const lk = k.toLowerCase();
      try {
        out[lk] = decodeURIComponent(String(v).replace(/\+/g, ' '));
      } catch {
        out[lk] = String(v);
      }
    });
  } catch {
    /* ignore */
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Texto amplio donde puede aparecer el id de Meta (URL cruda + params parseados). */
function buildShopifyAttributionHaystack(o: ShopifyOrderAttribution): string {
  const merged = {
    ...collectQueryParamsFromUrl(o.referringSite),
    ...collectQueryParamsFromUrl(o.landingSite),
    ...(o.utm && typeof o.utm === 'object' ? o.utm : {}),
  };
  const valueParts = Object.values(merged).map((v) => String(v));
  const blobs = [
    o.landingSite,
    o.referringSite,
    JSON.stringify(o.utm || {}),
    ...valueParts,
  ].filter(Boolean) as string[];
  let s = blobs.join(' ').toLowerCase();
  try {
    s = decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    /* ignore */
  }
  return s;
}

/** Evita coincidencias parciales entre ids numéricos distintos (límites no-dígito). */
function haystackContainsMetaEntityId(hay: string, metaId: string | undefined): boolean {
  const raw = String(metaId || '').trim();
  if (!raw || !hay) return false;
  if (hay.includes(raw.toLowerCase())) return true;
  const digits = digitsOnlyKey(raw);
  if (digits.length < 10) return false;
  try {
    const re = new RegExp(`(^|[^0-9])${escapeRegExp(digits)}([^0-9]|$)`);
    return re.test(hay);
  } catch {
    return hay.includes(digits);
  }
}

/**
 * Anuncios cuyo id aparece en el haystack del pedido.
 */
function adRowsWhoseIdAppearsInHaystack(rows: InsightRow[], hay: string): InsightRow[] {
  if (!hay) return [];
  return rows.filter((r) => {
    const adId = String(r.id || '').trim();
    return adId && haystackContainsMetaEntityId(hay, adId);
  });
}

/** Meta suele enviar el nombre del anuncio en utm_term / utm_content, no el id numérico. */
function adRowsMatchingUtmCreativeName(rows: InsightRow[], utm: Record<string, string>): InsightRow[] {
  const rawStrings = [String(utm['utm_term'] || '').trim(), String(utm['utm_content'] || '').trim()].filter(Boolean);
  const norms = [...new Set(rawStrings.map((s) => normalizeAttributionKey(s)).filter(Boolean))];
  if (norms.length === 0) return [];

  return rows.filter((r) => {
    const nameNorm = r.name ? normalizeAttributionKey(String(r.name)) : '';
    if (!nameNorm) return false;
    for (const u of norms) {
      if (u === nameNorm) return true;
      if (nameNorm.length <= 4 || u.length <= 4) continue;
      if (nameNorm.length >= 6 && u.length >= 6 && (u.includes(nameNorm) || nameNorm.includes(u))) return true;
    }
    return false;
  });
}

/**
 * Si varios anuncios matchean el mismo texto (p. ej. URL con campaña + id de anuncio),
 * reduce por utm_campaign / adset en el haystack; si sigue habiendo varios, elige uno
 * estable (cada pedido cuenta solo 1 vez en total, sin reparto a todo el adset).
 * @param allowGuessWhenAmbiguous si false, no elige un anuncio al azar cuando solo hay señal de adset/campaña ambigua.
 */
function pickSingleAdRowFromCandidates(
  hits: InsightRow[],
  utm: Record<string, string>,
  hay: string,
  campaignRows: { id: string; name: string }[],
  allowGuessWhenAmbiguous = true,
): InsightRow | null {
  if (hits.length === 0) return null;
  if (hits.length === 1) return hits[0];

  const byCamp = campaignsMatchedByUtm(utm, campaignRows);
  if (byCamp.size > 0) {
    const narrowed = hits.filter((r) => byCamp.has(String(r.campaignId || '').trim()));
    if (narrowed.length === 1) return narrowed[0];
    if (narrowed.length > 0) {
      const byAdset = narrowed.filter((r) => {
        const aid = String(r.adsetId || '').trim();
        return aid && haystackContainsMetaEntityId(hay, aid);
      });
      if (byAdset.length === 1) return byAdset[0];
      const pool = byAdset.length > 0 ? byAdset : narrowed;
      if (!allowGuessWhenAmbiguous && pool.length > 1) return null;
      const sorted = [...pool].sort((a, b) => String(a.id).localeCompare(String(b.id)));
      return sorted[0] ?? null;
    }
  }

  const byAdsetOnly = hits.filter((r) => {
    const aid = String(r.adsetId || '').trim();
    return aid && haystackContainsMetaEntityId(hay, aid);
  });
  if (byAdsetOnly.length === 1) return byAdsetOnly[0];
  const pool = byAdsetOnly.length > 0 ? byAdsetOnly : hits;
  if (!allowGuessWhenAmbiguous && pool.length > 1) return null;
  const sorted = [...pool].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return sorted[0] ?? null;
}

/**
 * Cada pedido suma como máximo 1 en toda la tabla.
 * utm_term / utm_content = id de anuncio; si no, ids de anuncio en el haystack (con desempate);
 * si no hay id de anuncio en el texto, un único anuncio cuyo adset aparece en el haystack.
 */
function buildCountsByAdFromOrders(rows: InsightRow[], orders: ShopifyOrderAttribution[]): Record<string, number> {
  const countsByAd: Record<string, number> = {};
  if (rows.length === 0 || orders.length === 0) return countsByAd;

  const campaignRows = campaignsFromInsightRows(rows, 'ads');

  for (const o of orders) {
    const hay = buildShopifyAttributionHaystack(o);
    const utm = o.utm && typeof o.utm === 'object' ? o.utm : {};
    const termRaw = String(utm['utm_term'] || '').trim();
    const termDig = digitsOnlyKey(termRaw);

    let target: string | null = null;

    if (termDig.length >= 10) {
      const byTerm = rows.filter(
        (r) => termDig === digitsOnlyKey(String(r.id || '')) || termRaw === String(r.id || '').trim(),
      );
      const picked = pickSingleAdRowFromCandidates(byTerm, utm, hay, campaignRows, true);
      if (picked) target = String(picked.id).trim();
    }

    if (!target) {
      const contentRaw = String(utm['utm_content'] || '').trim();
      const contentDig = digitsOnlyKey(contentRaw);
      if (contentDig.length >= 10) {
        const byContent = rows.filter((r) => contentDig === digitsOnlyKey(String(r.id || '')));
        const picked = pickSingleAdRowFromCandidates(byContent, utm, hay, campaignRows, true);
        if (picked) target = String(picked.id).trim();
      }
    }

    if (!target) {
      const utmIdDig = digitsOnlyKey(String(utm['utm_id'] || '').trim());
      if (utmIdDig.length >= 10) {
        const byUtmId = rows.filter((r) => utmIdDig === digitsOnlyKey(String(r.id || '')));
        const picked = pickSingleAdRowFromCandidates(byUtmId, utm, hay, campaignRows, true);
        if (picked) target = String(picked.id).trim();
      }
    }

    if (!target) {
      const byName = adRowsMatchingUtmCreativeName(rows, utm);
      const picked = pickSingleAdRowFromCandidates(byName, utm, hay, campaignRows, true);
      if (picked) target = String(picked.id).trim();
    }

    if (!target && hay) {
      const idHits = adRowsWhoseIdAppearsInHaystack(rows, hay);
      const picked = pickSingleAdRowFromCandidates(idHits, utm, hay, campaignRows, true);
      if (picked) target = String(picked.id).trim();
    }

    if (!target && hay) {
      const adsetHits = rows.filter((r) => {
        const aid = String(r.adsetId || '').trim();
        return aid && haystackContainsMetaEntityId(hay, aid);
      });
      const picked = pickSingleAdRowFromCandidates(adsetHits, utm, hay, campaignRows, false);
      if (picked) target = String(picked.id).trim();
    }

    if (target) {
      countsByAd[target] = (countsByAd[target] || 0) + 1;
    }
  }
  return countsByAd;
}

function resolveOrderRevenueAmount(order: ShopifyOrderAttribution): number {
  const overrideRaw = order.price_override != null ? Number(order.price_override) : NaN;
  if (Number.isFinite(overrideRaw) && overrideRaw >= 0) return overrideRaw;
  const baseRaw = Number.parseFloat(String(order.shopifyTotal ?? order.total ?? '0').replace(',', '.'));
  if (Number.isFinite(baseRaw) && baseRaw >= 0) return baseRaw;
  return 0;
}

function buildSalesByAdFromOrders(rows: InsightRow[], orders: ShopifyOrderAttribution[]): Record<string, number> {
  const salesByAd: Record<string, number> = {};
  if (rows.length === 0 || orders.length === 0) return salesByAd;
  const campaignRows = campaignsFromInsightRows(rows, 'ads');
  for (const o of orders) {
    const hay = buildShopifyAttributionHaystack(o);
    const utm = o.utm && typeof o.utm === 'object' ? o.utm : {};
    const termRaw = String(utm['utm_term'] || '').trim();
    const termDig = digitsOnlyKey(termRaw);

    let target: string | null = null;

    if (termDig.length >= 10) {
      const byTerm = rows.filter(
        (r) => termDig === digitsOnlyKey(String(r.id || '')) || termRaw === String(r.id || '').trim(),
      );
      const picked = pickSingleAdRowFromCandidates(byTerm, utm, hay, campaignRows, true);
      if (picked) target = String(picked.id).trim();
    }

    if (!target) {
      const contentRaw = String(utm['utm_content'] || '').trim();
      const contentDig = digitsOnlyKey(contentRaw);
      if (contentDig.length >= 10) {
        const byContent = rows.filter((r) => contentDig === digitsOnlyKey(String(r.id || '')));
        const picked = pickSingleAdRowFromCandidates(byContent, utm, hay, campaignRows, true);
        if (picked) target = String(picked.id).trim();
      }
    }

    if (!target) {
      const utmIdDig = digitsOnlyKey(String(utm['utm_id'] || '').trim());
      if (utmIdDig.length >= 10) {
        const byUtmId = rows.filter((r) => utmIdDig === digitsOnlyKey(String(r.id || '')));
        const picked = pickSingleAdRowFromCandidates(byUtmId, utm, hay, campaignRows, true);
        if (picked) target = String(picked.id).trim();
      }
    }

    if (!target) {
      const byName = adRowsMatchingUtmCreativeName(rows, utm);
      const picked = pickSingleAdRowFromCandidates(byName, utm, hay, campaignRows, true);
      if (picked) target = String(picked.id).trim();
    }

    if (!target && hay) {
      const idHits = adRowsWhoseIdAppearsInHaystack(rows, hay);
      const picked = pickSingleAdRowFromCandidates(idHits, utm, hay, campaignRows, true);
      if (picked) target = String(picked.id).trim();
    }

    if (!target && hay) {
      const adsetHits = rows.filter((r) => {
        const aid = String(r.adsetId || '').trim();
        return aid && haystackContainsMetaEntityId(hay, aid);
      });
      const picked = pickSingleAdRowFromCandidates(adsetHits, utm, hay, campaignRows, false);
      if (picked) target = String(picked.id).trim();
    }

    if (target) {
      const amount = resolveOrderRevenueAmount(o);
      salesByAd[target] = (salesByAd[target] || 0) + amount;
    }
  }
  return salesByAd;
}

function buildSalesByCampaignFromOrders(
  rows: InsightRow[],
  level: InsightLevel,
  orders: ShopifyOrderAttribution[],
  productToCampaigns: Map<number, string[]>,
): Record<string, number> {
  const salesByCampaign: Record<string, number> = {};
  if (rows.length === 0 || orders.length === 0) return salesByCampaign;
  const campaignRows = campaignsFromInsightRows(rows, level);
  for (const o of orders) {
    const matchedCampaigns = attributeOrderToCampaigns(o, campaignRows, productToCampaigns);
    if (matchedCampaigns.size === 0) continue;
    const amount = resolveOrderRevenueAmount(o);
    for (const cid of matchedCampaigns) {
      salesByCampaign[cid] = (salesByCampaign[cid] || 0) + amount;
    }
  }
  return salesByCampaign;
}

function buildSalesByAdsetFromOrders(rows: InsightRow[], orders: ShopifyOrderAttribution[]): Record<string, number> {
  const salesByAdset: Record<string, number> = {};
  if (rows.length === 0 || orders.length === 0) return salesByAdset;
  const adsetRows = rows
    .map((r) => ({ id: String(r.id || '').trim(), campaignId: String(r.campaignId || '').trim() }))
    .filter((r) => Boolean(r.id));

  for (const o of orders) {
    const hay = buildShopifyAttributionHaystack(o);
    const utm = o.utm && typeof o.utm === 'object' ? o.utm : {};
    const termDig = digitsOnlyKey(String(utm['utm_term'] || '').trim());
    const contentDig = digitsOnlyKey(String(utm['utm_content'] || '').trim());
    const utmIdDig = digitsOnlyKey(String(utm['utm_id'] || '').trim());
    let target: string | null = null;

    if (termDig.length >= 10) {
      const byTerm = adsetRows.filter((r) => termDig === digitsOnlyKey(r.id));
      if (byTerm.length === 1) target = byTerm[0].id;
    }
    if (!target && contentDig.length >= 10) {
      const byContent = adsetRows.filter((r) => contentDig === digitsOnlyKey(r.id));
      if (byContent.length === 1) target = byContent[0].id;
    }
    if (!target && utmIdDig.length >= 10) {
      const byUtmId = adsetRows.filter((r) => utmIdDig === digitsOnlyKey(r.id));
      if (byUtmId.length === 1) target = byUtmId[0].id;
    }
    if (!target && hay) {
      const byHayAdset = adsetRows.filter((r) => haystackContainsMetaEntityId(hay, r.id));
      if (byHayAdset.length === 1) target = byHayAdset[0].id;
    }

    if (target) {
      const amount = resolveOrderRevenueAmount(o);
      salesByAdset[target] = (salesByAdset[target] || 0) + amount;
    }
  }
  return salesByAdset;
}

function shopifyComprasCountForAdRow(counts: Record<string, number>, row: InsightRow): number {
  const id = String(row.id || '').trim();
  if (!id) return 0;
  const d = digitsOnlyKey(id);
  return counts[id] ?? counts[d] ?? 0;
}

function shopifySalesAmountForInsightRow(salesById: Record<string, number>, row: InsightRow): number {
  const id = String(row.id || '').trim();
  if (!id) return 0;
  const d = digitsOnlyKey(id);
  const v = salesById[id] ?? salesById[d] ?? 0;
  return Number.isFinite(v) ? v : 0;
}

/** Meta a veces devuelve el mismo anuncio en más de una fila; deduplicamos por id para métricas y sumas. */
function dedupeInsightRowsById(inRows: InsightRow[], level: InsightLevel): InsightRow[] {
  if (level !== 'ads') return inRows;
  const seen = new Set<string>();
  const out: InsightRow[] = [];
  for (const r of inRows) {
    const id = String(r.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(r);
  }
  return out;
}

/** Campañas únicas presentes en insights (nombre solo en nivel campañas). */
function campaignsFromInsightRows(rows: InsightRow[], level: InsightLevel): { id: string; name: string }[] {
  const map = new Map<string, string>();
  for (const r of rows) {
    const cid = campaignIdForInsightRow(r, level);
    if (!cid) continue;
    if (level === 'campaigns') {
      map.set(cid, r.name || '');
    } else if (!map.has(cid)) {
      map.set(cid, '');
    }
  }
  return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
}

/**
 * Cruza utm_campaign / utm_content de Shopify con id o nombre de campaña Meta.
 * utm_content solo se usa para coincidencia por id (muchas tiendas guardan ahí el id dinámico).
 */
function campaignsMatchedByUtm(
  utm: Record<string, string>,
  campaignRows: { id: string; name: string }[],
): Set<string> {
  const matched = new Set<string>();
  const campRaw = (utm['utm_campaign'] || '').trim();
  const contentRaw = (utm['utm_content'] || '').trim();

  for (const c of campaignRows) {
    const idStr = String(c.id || '').trim();
    if (!idStr) continue;
    const nameNorm = c.name ? normalizeAttributionKey(c.name) : '';

    if (campRaw) {
      const tNorm = normalizeAttributionKey(campRaw);
      const tDig = digitsOnlyKey(campRaw);
      const idDig = digitsOnlyKey(idStr);
      if (campRaw === idStr || (tDig.length > 0 && tDig === idDig)) {
        matched.add(idStr);
        continue;
      }
      if (nameNorm && tNorm && nameNorm === tNorm) {
        matched.add(idStr);
        continue;
      }
      if (nameNorm && tNorm && nameNorm.length >= 6 && tNorm.length >= 6) {
        if (tNorm.includes(nameNorm) || nameNorm.includes(tNorm)) {
          matched.add(idStr);
          continue;
        }
      }
    }

    if (contentRaw) {
      const cDig = digitsOnlyKey(contentRaw);
      const idDig = digitsOnlyKey(idStr);
      if (contentRaw === idStr || (cDig.length > 0 && cDig === idDig)) {
        matched.add(idStr);
      }
    }
  }

  return matched;
}

function productCampaignMatches(productIds: number[], productToCampaigns: Map<number, string[]>): Set<string> {
  const matched = new Set<string>();
  for (const pid of productIds) {
    for (const cid of productToCampaigns.get(pid) || []) {
      matched.add(cid);
    }
  }
  return matched;
}

/** Prioridad: UTMs en landing/referring (servidor); si no hay match, productos vinculados en KOVO. */
function attributeOrderToCampaigns(
  order: ShopifyOrderAttribution,
  campaignRows: { id: string; name: string }[],
  productToCampaigns: Map<number, string[]>,
): Set<string> {
  const utm = order.utm && typeof order.utm === 'object' ? order.utm : {};
  const byUtm = campaignsMatchedByUtm(utm, campaignRows);
  if (byUtm.size > 0) return byUtm;
  const pids = Array.isArray(order.productIds) ? order.productIds : [];
  return productCampaignMatches(pids, productToCampaigns);
}

export type MetaDataSource = 'cache' | 'snapshot' | 'live' | null;

export function MetaDataSourceBadge({
  source,
  fresh,
}: {
  source: MetaDataSource;
  fresh: boolean | null;
}) {
  if (!source && fresh !== false) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
      {source === 'snapshot' ? (
        <span
          style={{
            fontSize: 11,
            padding: '4px 10px',
            borderRadius: 999,
            background: '#eef2ff',
            color: '#4338ca',
            fontWeight: 500,
          }}
        >
          Datos de ayer · actualizando…
        </span>
      ) : null}
      {fresh === false ? (
        <span
          style={{
            fontSize: 11,
            padding: '4px 10px',
            borderRadius: 999,
            background: '#fef3c7',
            color: '#92400e',
            fontWeight: 500,
          }}
        >
          Última actualización hace más de 24h
        </span>
      ) : null}
    </div>
  );
}

function buildRowTargetEvaluation(
  row: InsightRow,
  level: InsightLevel,
  links: Record<string, number[]>,
  targetsByProduct: Record<number, ProductMarketingTargets>,
) {
  const cid = campaignIdForInsightRow(row, level);
  const pids = cid ? links[cid] || [] : [];
  if (pids.length === 0) {
    return {
      rowHighlight: 'neutral' as const,
      cpm: 'neutral' as const,
      ctr: 'neutral' as const,
      cpc: 'neutral' as const,
      roas: 'neutral' as const,
      cpa: 'neutral' as const,
      tooltip:
        'Vincula productos Shopify a esta campaña (columna Productos) para comparar con los objetivos de Indicadores de marketing.',
    };
  }
  const agg = aggregateTargetsForProducts(pids, targetsByProduct);
  return evaluateInsightAgainstTargets(
    {
      cpm: row.cpm,
      ctr: row.ctr,
      cpc: row.cpc,
      roas: row.roas,
      cpa: row.cpa,
      purchases: row.purchases,
    },
    agg,
  );
}

export function MetaInsightsPanel({
  period,
  setPeriod,
}: {
  period: MetaInsightPeriod;
  setPeriod: (p: MetaInsightPeriod) => void;
}) {
  const [level, setLevel] = useState<InsightLevel>('campaigns');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [rows, setRows] = useState<InsightRow[]>([]);
  const [allCampaignRows, setAllCampaignRows] = useState<InsightRow[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [accountTotals, setAccountTotals] = useState<Totals | null>(null);
  const [partialErrors, setPartialErrors] = useState<{ adAccountId: string; error: string }[]>([]);
  const [meta, setMeta] = useState<{ datePreset: string; fetchedAt: string } | null>(null);
  const [accountOptions, setAccountOptions] = useState<{ id: string; name: string }[]>([]);
  const [filterActId, setFilterActId] = useState('');
  const [campaignActivityFilter, setCampaignActivityFilter] = useState<CampaignActivityFilter>('all');
  const [filterProductId, setFilterProductId] = useState('');
  const [campaignLinkDetails, setCampaignLinkDetails] = useState<Record<string, CampaignProductLinkDetail>>({});
  const [campaignProductLinksReady, setCampaignProductLinksReady] = useState(false);
  const [shopifyProducts, setShopifyProducts] = useState<ShopifyProductOption[]>([]);
  const [shopifyCatalogOk, setShopifyCatalogOk] = useState(false);
  const [targetsByProduct, setTargetsByProduct] = useState<Record<number, ProductMarketingTargets>>({});
  const [dataSource, setDataSource] = useState<MetaDataSource>(null);
  const [dataFresh, setDataFresh] = useState<boolean | null>(null);
  const snapshotPollRef = useRef(false);
  const [shopifyPedidosByCampaign, setShopifyPedidosByCampaign] = useState<Record<string, number>>({});
  const [shopifyComprasByAd, setShopifyComprasByAd] = useState<Record<string, number>>({});
  const [shopifyVentasByLevel, setShopifyVentasByLevel] = useState<Record<string, number>>({});
  const [shopifyPedidosAvailable, setShopifyPedidosAvailable] = useState(false);
  const hydratedCacheKeyRef = useRef('');

  useEffect(() => {
    let c = false;
    (async () => {
      try {
        const res = await apiFetch('/api/meta/selected-ad-accounts');
        if (!res.ok || c) return;
        const data = (await res.json()) as { accounts?: { id: string; name: string }[] };
        if (c) return;
        setAccountOptions(Array.isArray(data.accounts) ? data.accounts : []);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      c = true;
    };
  }, []);

  useEffect(() => {
    let c = false;
    (async () => {
      try {
        const res = await apiFetch('/api/meta/campaign-product-links');
        if (c) return;
        if (!res.ok) {
          setCampaignLinkDetails({});
          return;
        }
        const data = (await res.json()) as {
          links?: Record<string, number[]>;
          linkDetails?: Record<string, CampaignProductLinkDetail>;
        };
        if (c) return;
        setCampaignLinkDetails(parseCampaignLinkDetailsFromApi(data));
      } catch {
        if (!c) setCampaignLinkDetails({});
      } finally {
        if (!c) setCampaignProductLinksReady(true);
      }
    })();
    return () => {
      c = true;
    };
  }, []);

  useEffect(() => {
    let c = false;
    (async () => {
      try {
        const res = await apiFetch('/api/shopify/products?limit=250');
        if (c) return;
        if (!res.ok) {
          setShopifyCatalogOk(false);
          setShopifyProducts([]);
          return;
        }
        const data = (await res.json()) as { products?: { id: number | string; title?: string }[] };
        const list = Array.isArray(data.products)
          ? data.products.map((p) => ({
              id: Number.parseInt(String(p.id), 10),
              title: String(p.title || '(sin título)'),
            }))
          : [];
        setShopifyCatalogOk(true);
        setShopifyProducts(list.filter((p) => Number.isFinite(p.id)));
      } catch {
        setShopifyCatalogOk(false);
        setShopifyProducts([]);
      }
    })();
    return () => {
      c = true;
    };
  }, []);

  useEffect(() => {
    let c = false;
    (async () => {
      try {
        const res = await apiFetch('/api/shopify/product-marketing-targets');
        if (!res.ok || c) return;
        const data = (await res.json()) as {
          targets?: {
            product_id: number;
            cpm_target: number | null;
            ctr_target: number | null;
            cpc_target: number | null;
            roas_target: number | null;
            cpa_target: number | null;
          }[];
        };
        const map: Record<number, ProductMarketingTargets> = {};
        for (const t of Array.isArray(data.targets) ? data.targets : []) {
          map[t.product_id] = {
            cpm_target: t.cpm_target,
            ctr_target: t.ctr_target,
            cpc_target: t.cpc_target,
            roas_target: t.roas_target,
            cpa_target: t.cpa_target,
          };
        }
        if (!c) setTargetsByProduct(map);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      c = true;
    };
  }, []);

  const handleCampaignProductsSaved = useCallback((campaignId: string, detail: CampaignProductLinkDetail) => {
    setCampaignLinkDetails((prev) => ({ ...prev, [campaignId]: detail }));
  }, []);

  const primaryLinksForTargets = useMemo(() => {
    const out: Record<string, number[]> = {};
    for (const [cid, link] of Object.entries(campaignLinkDetails)) {
      out[cid] = link.product_ids || [];
    }
    return out;
  }, [campaignLinkDetails]);

  const loadShopifyPedidosCounts = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        meta_period: period,
      });
      const res = await apiFetch(`/api/shopify/orders?${qs.toString()}`);
      const raw = (await res.json().catch(() => ({}))) as {
        code?: string;
        orders?: ShopifyOrderAttribution[];
      };
      if (!res.ok) {
        setShopifyPedidosByCampaign({});
        setShopifyComprasByAd({});
        setShopifyVentasByLevel({});
        setShopifyPedidosAvailable(false);
        return;
      }
      const orders = Array.isArray(raw.orders) ? raw.orders : [];
      const productToCampaigns = new Map<number, string[]>();
      for (const [cid, link] of Object.entries(campaignLinkDetails)) {
        const allPids = [...(link.product_ids || []), ...(link.complementary_product_ids || [])];
        for (const pid of allPids) {
          if (!productToCampaigns.has(pid)) productToCampaigns.set(pid, []);
          productToCampaigns.get(pid)!.push(cid);
        }
      }
      const campaignRows = campaignsFromInsightRows(rows, level);
      const counts: Record<string, number> = {};
      for (const o of orders) {
        const matchedCampaigns = attributeOrderToCampaigns(o, campaignRows, productToCampaigns);
        for (const c of matchedCampaigns) {
          counts[c] = (counts[c] || 0) + 1;
        }
      }
      setShopifyPedidosByCampaign(counts);

      const countsByAd =
        level === 'ads' ? buildCountsByAdFromOrders(dedupeInsightRowsById(rows, level), orders) : {};
      setShopifyComprasByAd(countsByAd);
      const dedupedRows = dedupeInsightRowsById(rows, level);
      let salesByLevel: Record<string, number> = {};
      if (level === 'ads') {
        salesByLevel = buildSalesByAdFromOrders(dedupedRows, orders);
      } else if (level === 'campaigns') {
        salesByLevel = buildSalesByCampaignFromOrders(dedupedRows, level, orders, productToCampaigns);
      } else {
        salesByLevel = buildSalesByAdsetFromOrders(dedupedRows, orders);
      }
      setShopifyVentasByLevel(salesByLevel);

      setShopifyPedidosAvailable(true);
    } catch {
      setShopifyPedidosByCampaign({});
      setShopifyComprasByAd({});
      setShopifyVentasByLevel({});
      setShopifyPedidosAvailable(false);
    }
  }, [period, campaignLinkDetails, rows, level]);

  useEffect(() => {
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      void loadShopifyPedidosCounts();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 1200 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(id);
      };
    }
    const t = window.setTimeout(run, 420);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [loadShopifyPedidosCounts]);

  const filteredRows = useMemo(() => {
    const productLinkFilterActive = Boolean(filterProductId.trim());

    if (productLinkFilterActive && level === 'campaigns' && allCampaignRows.length > 0) {
      const merged = mergeCampaignCatalogWithPeriodInsights(allCampaignRows, rows);
      return merged.filter((row) => {
        if (!rowMatchesActivityFilter(row, campaignActivityFilter)) return false;
        return rowMatchesProductLinkFilter(
          row,
          level,
          filterProductId,
          campaignLinkDetails,
          campaignProductLinksReady,
        );
      });
    }

    return rows.filter((row) => {
      if (!rowPassesActivitySpendGate(row, campaignActivityFilter, period)) return false;
      return rowMatchesProductLinkFilter(
        row,
        level,
        filterProductId,
        campaignLinkDetails,
        campaignProductLinksReady,
      );
    });
  }, [
    rows,
    allCampaignRows,
    campaignActivityFilter,
    filterProductId,
    level,
    campaignLinkDetails,
    campaignProductLinksReady,
    period,
  ]);

  const hasRowsForActivityFilter = useMemo(
    () => rows.some((row) => rowPassesActivitySpendGate(row, campaignActivityFilter, period)),
    [rows, campaignActivityFilter, period],
  );

  /** Meta puede devolver filas con métricas en 0; activas/todas requieren gasto &gt; 0 en el período. */
  const hasFetchedRowWithSpend = useMemo(
    () =>
      rows.some((row) => {
        const s = Number(row.spend);
        return Number.isFinite(s) && s > 0;
      }),
    [rows],
  );

  const tableRows = useMemo(() => dedupeInsightRowsById(filteredRows, level), [filteredRows, level]);

  /** Ventas Shopify atribuidas solo a filas visibles (tras filtro estado + gasto &gt; 0). */
  const shopifyVentasAttributedVisible = useMemo(
    () => tableRows.reduce((a, row) => a + shopifySalesAmountForInsightRow(shopifyVentasByLevel, row), 0),
    [tableRows, shopifyVentasByLevel],
  );

  /** Pedidos Shopify enlazados a anuncios visibles en la pestaña Anuncios. */
  const shopifyComprasAttributedVisibleAds = useMemo(
    () =>
      tableRows.reduce((a, row) => a + shopifyComprasCountForAdRow(shopifyComprasByAd, row), 0),
    [tableRows, shopifyComprasByAd],
  );

  /** Pedidos Shopify atribuidos a cualquier fila Meta sin aplicar filtros de esta pantalla (cada pedido cuenta una vez). */
  const shopifyComprasTotalAttributed = useMemo(
    () => Object.values(shopifyComprasByAd).reduce((a, n) => a + (Number(n) || 0), 0),
    [shopifyComprasByAd],
  );
  const shopifyVentasTotalAttributed = useMemo(
    () => Object.values(shopifyVentasByLevel).reduce((a, n) => a + (Number(n) || 0), 0),
    [shopifyVentasByLevel],
  );

  /** Compras Shopify en tarjeta resumen: mismas filas que la tabla (anuncios con gasto en el período). */
  const shopifyComprasCardValue = shopifyPedidosAvailable
    ? level === 'ads'
      ? shopifyComprasAttributedVisibleAds
      : shopifyComprasTotalAttributed
    : 0;

  /** Numerador ROAS Shopify en tarjetas = ventas enlazadas a filas visibles (gasto &gt; 0 del período). */
  const shopifyVentasForRoasCard = shopifyPedidosAvailable ? shopifyVentasAttributedVisible : shopifyVentasTotalAttributed;

  /** KPIs de tarjetas: total de cuenta Meta (como Ads Manager) si no hay filtro de producto; si no, suma de filas visibles. */
  const displayTotals = useMemo(() => {
    const fromTable = tableRows.reduce(
      (acc, x) => ({
        impressions: acc.impressions + x.impressions,
        clicks: acc.clicks + x.clicks,
        spend: acc.spend + x.spend,
        purchases: acc.purchases + x.purchases,
        revenue: acc.revenue + x.revenue,
      }),
      { impressions: 0, clicks: 0, spend: 0, purchases: 0, revenue: 0 },
    );
    const base =
      !filterProductId && accountTotals && Number.isFinite(accountTotals.spend)
        ? accountTotals
        : fromTable;
    const cpm = base.impressions > 0 ? (base.spend / base.impressions) * 1000 : 0;
    const cpc = base.clicks > 0 ? base.spend / base.clicks : 0;
    const ctr = base.impressions > 0 ? (base.clicks / base.impressions) * 100 : 0;
    const roas = base.spend > 0 && base.revenue > 0 ? base.revenue / base.spend : 0;
    const cpa = base.purchases > 0 ? base.spend / base.purchases : 0;
    return { ...base, cpm, cpc, ctr, roas, cpa };
  }, [tableRows, accountTotals, filterProductId]);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const cacheKey = `${level}|${period}|${filterActId || 'all'}`;
    const cached = readMetaInsightsCache(cacheKey);
    if (cached && hydratedCacheKeyRef.current !== cacheKey && !opts?.silent) {
      hydratedCacheKeyRef.current = cacheKey;
      setRows(Array.isArray(cached.rows) ? cached.rows : []);
      setAllCampaignRows(Array.isArray(cached.allCampaignRows) ? cached.allCampaignRows : []);
      setTotals(cached.totals ?? null);
      setAccountTotals(cached.accountTotals ?? null);
      setPartialErrors(Array.isArray(cached.partialErrors) ? cached.partialErrors : []);
      setMeta(cached.meta ?? null);
      setLoading(false);
    } else if (!opts?.silent) {
      setLoading(true);
    }
    setError(null);
    setCode(null);
    try {
      const q = new URLSearchParams({ level, period });
      if (filterActId) q.set('adAccountId', filterActId);
      const res = await apiFetch(`/api/meta/insights?${q.toString()}`);
      const sourceHeader = res.headers.get('X-Data-Source');
      const freshHeader = res.headers.get('X-Data-Fresh');
      const source: MetaDataSource =
        sourceHeader === 'cache' || sourceHeader === 'snapshot' || sourceHeader === 'live'
          ? sourceHeader
          : null;
      setDataSource(source);
      setDataFresh(freshHeader === 'false' ? false : freshHeader === 'true' ? true : null);
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        rows?: InsightRow[];
        allCampaignRows?: InsightRow[];
        totals?: Totals;
        accountTotals?: Totals;
        partialErrors?: { adAccountId: string; error: string }[];
        datePreset?: string;
        fetchedAt?: string;
      };
      if (!res.ok) {
        setError(typeof data.error === 'string' ? data.error : 'No se pudieron cargar las métricas');
        setCode(typeof data.code === 'string' ? data.code : null);
        setRows([]);
        setAllCampaignRows([]);
        setTotals(null);
        setAccountTotals(null);
        setPartialErrors([]);
        setMeta(null);
        return;
      }
      setRows(Array.isArray(data.rows) ? data.rows : []);
      if (level === 'campaigns') {
        setAllCampaignRows(Array.isArray(data.allCampaignRows) ? data.allCampaignRows : []);
      }
      setTotals(data.totals ?? null);
      setAccountTotals(data.accountTotals ?? data.totals ?? null);
      setPartialErrors(Array.isArray(data.partialErrors) ? data.partialErrors : []);
      setMeta(
        data.datePreset && data.fetchedAt
          ? { datePreset: data.datePreset, fetchedAt: data.fetchedAt }
          : null,
      );
      writeMetaInsightsCache(cacheKey, {
        rows: Array.isArray(data.rows) ? data.rows : [],
        allCampaignRows: level === 'campaigns' && Array.isArray(data.allCampaignRows) ? data.allCampaignRows : undefined,
        totals: data.totals ?? null,
        accountTotals: data.accountTotals ?? data.totals ?? null,
        partialErrors: Array.isArray(data.partialErrors) ? data.partialErrors : [],
        meta:
          data.datePreset && data.fetchedAt
            ? { datePreset: data.datePreset, fetchedAt: data.fetchedAt }
            : null,
      });
      if (source === 'snapshot' && !snapshotPollRef.current) {
        snapshotPollRef.current = true;
        window.setTimeout(() => {
          snapshotPollRef.current = false;
          void load({ silent: true });
        }, 8000);
      }
    } catch {
      if (!cached && !opts?.silent) {
        setError('Error de red al consultar Meta');
        setRows([]);
        setTotals(null);
        setAccountTotals(null);
      }
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [level, period, filterActId]);

  useEffect(() => {
    void load();
  }, [load]);

  const tableColCount = 10;

  const periods: MetaInsightPeriod[] = ['hoy', 'ayer', '3d', '7d', '14d', '30d', 'este_ano', 'custom'];

  const campaignLinkStats = useMemo(() => {
    if (level !== 'campaigns' || !campaignProductLinksReady) return null;
    const source = allCampaignRows.length > 0 ? allCampaignRows : rows;
    const campaignRows = source.filter((row) => rowMatchesActivityFilter(row, campaignActivityFilter));
    let linked = 0;
    let unlinked = 0;
    for (const row of campaignRows) {
      const link = campaignLinkDetails[String(row.id)];
      if (campaignLinkHasPrimary(link)) linked += 1;
      else unlinked += 1;
    }
    return { total: campaignRows.length, linked, unlinked };
  }, [level, allCampaignRows, rows, campaignLinkDetails, campaignProductLinksReady, campaignActivityFilter]);

  type MetricCard = { label: string; value: string; title?: string };

  const metricCards: MetricCard[] = useMemo(() => {
    const metaComprasTitle =
      level === 'ads'
        ? 'Compras de sitio web que Meta atribuye a los anuncios de esta tabla (período del selector). Suele ser mayor que Shopify: ventana de atribución, view-through, modelado y conversiones sin pedido enlazable aquí. Para comparar con el administrador de anuncios de Meta usa la misma pestaña (Campañas vs. anuncios) y los mismos filtros.'
        : 'Compras de sitio web que Meta atribuye a las filas visibles en este período.';

    const cards: MetricCard[] = [
      { label: 'Impresiones', value: formatNumber(displayTotals.impressions) },
      { label: 'Clics', value: formatNumber(displayTotals.clicks) },
      { label: 'Compras', value: formatNumber(displayTotals.purchases), title: metaComprasTitle },
    ];
    if (level === 'ads' && shopifyPedidosAvailable) {
      cards.push({
        label: 'Comp. Shopify (Σ)',
        value: formatNumber(shopifyComprasCardValue),
        title:
          'Pedidos Shopify del período enlazados a los anuncios que ves en esta tabla (con gasto &gt; 0 en el rango seleccionado). Por UTMs/URL/nombre; un pedido cuenta una vez por anuncio coincidente en la vista.',
      });
    }
    const roasValue =
      shopifyPedidosAvailable
        ? formatRoasMeta(displayTotals.spend > 0 ? shopifyVentasForRoasCard / displayTotals.spend : 0)
        : formatRoasMeta(displayTotals.roas);

    cards.push(
      { label: 'CPA', value: displayTotals.purchases > 0 ? formatMoney2(displayTotals.cpa) : '—' },
      {
        label: 'Gasto',
        value: formatMoney2(displayTotals.spend),
        title:
          !filterProductId && accountTotals
            ? 'Total a nivel cuenta publicitaria (misma fuente que el Administrador de anuncios de Meta). La tabla puede desglosar por campaña.'
            : 'Suma del gasto de las filas visibles en la tabla.',
      },
      { label: 'CPM', value: formatMoney2(displayTotals.cpm) },
      { label: 'CPC', value: formatMoney2(displayTotals.cpc) },
      { label: 'CTR', value: formatPct(displayTotals.ctr) },
      { label: 'ROAS', value: roasValue },
    );
    return cards;
  }, [
    displayTotals,
    level,
    shopifyPedidosAvailable,
    shopifyComprasCardValue,
    shopifyVentasForRoasCard,
    accountTotals,
    filterProductId,
  ]);

  const levelTabs: { id: InsightLevel; label: string }[] = [
    { id: 'campaigns', label: 'Campañas' },
    { id: 'adsets', label: 'Conjuntos de anuncios' },
    { id: 'ads', label: 'Anuncios' },
  ];

  const dataIssue = useMemo(
    () => resolveMetaDataIssue(partialErrors, error, code),
    [partialErrors, error, code],
  );

  const activityFilterCopy = useMemo(() => {
    if (level === 'campaigns') {
      return {
        active: 'Solo campañas activas',
        inactive: 'Solo campañas no activas',
        all: 'Todas (activas y no activas)',
      };
    }
    if (level === 'adsets') {
      return {
        active: 'Solo conjuntos activos',
        inactive: 'Solo conjuntos no activos',
        all: 'Todos (activos y no activos)',
      };
    }
    return {
      active: 'Solo anuncios activos',
      inactive: 'Solo anuncios no activos',
      all: 'Todos (activos y no activos)',
    };
  }, [level]);

  const tokenBlocked = dataIssue?.type === 'token_expired';

  return (
    <div>
      <MetaLiveDataStrip issue={dataIssue} meta={meta} variant="insights" />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 3,
            padding: 3,
            border: `1px solid ${ds.borderCard}`,
            borderRadius: 24,
            background: ds.bgCard,
          }}
        >
          {periods.map((key) => {
            const active = period === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                style={{
                  border: 'none',
                  cursor: 'pointer',
                  padding: '6px 14px',
                  borderRadius: 21,
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  whiteSpace: 'nowrap',
                  background: active ? ds.brand : 'transparent',
                  color: active ? '#ffffff' : ds.textMuted,
                }}
              >
                {PERIOD_LABELS[key]}
              </button>
            );
          })}
        </div>
        {accountOptions.length > 1 && (
          <select
            value={filterActId}
            onChange={(e) => setFilterActId(e.target.value)}
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              border: `1px solid ${ds.borderCard}`,
              fontSize: 13,
              maxWidth: 280,
              background: ds.bgCard,
              color: ds.textPrimary,
            }}
          >
            <option value="">Todas las cuentas</option>
            {accountOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.id})
              </option>
            ))}
          </select>
        )}
        <select
          value={campaignActivityFilter}
          onChange={(e) => setCampaignActivityFilter(e.target.value as CampaignActivityFilter)}
          title={
            campaignActivityFilter === 'inactive'
              ? 'Muestra campañas/conjuntos/anuncios no activos (pausados, archivados, etc.), aunque no tengan gasto en el periodo'
              : period !== 'hoy' && campaignActivityFilter === 'active'
                ? 'En periodos pasados incluye cualquier fila con gasto en el rango, igual que el Administrador de anuncios de Meta'
                : 'Filtra por estado efectivo en Meta. «Todas» incluye filas con gasto > 0 en el periodo.'
          }
          style={{
            padding: '8px 12px',
            borderRadius: 8,
            border: `1px solid ${ds.borderCard}`,
            fontSize: 13,
            maxWidth: 240,
            background: ds.bgCard,
            color: ds.textPrimary,
          }}
        >
          <option value="all">{activityFilterCopy.all}</option>
          <option value="active">{activityFilterCopy.active}</option>
          <option value="inactive">{activityFilterCopy.inactive}</option>
        </select>
        <select
          value={filterProductId}
          onChange={(e) => setFilterProductId(e.target.value)}
          title={
            filterProductId === FILTER_PRODUCT_UNASSIGNED
              ? 'Todas las campañas sin producto Shopify (incluye las sin gasto en el período seleccionado)'
              : filterProductId
                ? 'Todas las campañas vinculadas a este producto (incluye las sin gasto en el período)'
                : 'Muestra solo filas cuya campaña tiene asociado este producto'
          }
          style={{
            padding: '8px 12px',
            borderRadius: 8,
            border: `1px solid ${ds.borderCard}`,
            fontSize: 13,
            maxWidth: 260,
            background: ds.bgCard,
            color: ds.textPrimary,
          }}
        >
          <option value="">Todos los productos</option>
          <option value={FILTER_PRODUCT_UNASSIGNED}>Sin producto Shopify asignado</option>
          {shopifyProducts.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            void load();
            void loadShopifyPedidosCounts();
          }}
          disabled={loading}
          style={{
            marginLeft: 'auto',
            padding: '7px 14px',
            borderRadius: 8,
            border: `1px solid ${ds.borderCard}`,
            background: ds.bgCard,
            color: ds.textSecondary,
            fontWeight: 500,
            cursor: loading ? 'wait' : 'pointer',
            fontSize: 12,
          }}
        >
          {loading ? 'Actualizando…' : 'Actualizar datos'}
        </button>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 0,
          marginBottom: 18,
          borderBottom: `1px solid ${ds.borderCard}`,
        }}
      >
        {levelTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setLevel(t.id)}
            style={{
              padding: '10px 18px',
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: level === t.id ? 600 : 500,
              color: level === t.id ? ds.brand : ds.textMuted,
              borderBottom: level === t.id ? `2px solid ${ds.brand}` : '2px solid transparent',
              marginBottom: -1,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <MetaFetchErrorPanel error={error} code={code} />}

      <MetaDataSourceBadge source={dataSource} fresh={dataFresh} />

      {dataIssue && !error && <MetaDataIssueCard issue={dataIssue} />}

      {level === 'campaigns' ? (
        <p style={{ margin: '0 0 14px', fontSize: 12, color: ds.textMuted, maxWidth: 720, lineHeight: 1.45 }}>
          Las filas{' '}
          <strong style={{ color: ds.dangerText }}>sin producto principal Shopify asignado</strong> se resaltan en
          rojo. Asigna el producto principal y, si aplica, los complementarios (upsells) en la columna Productos.
        </p>
      ) : null}

      {level === 'campaigns' && campaignLinkStats ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 14,
            marginBottom: 16,
          }}
        >
          {[
            {
              label: 'Campañas en total',
              value: formatNumber(campaignLinkStats.total),
              hint:
                allCampaignRows.length > 0
                  ? 'Todas las campañas de la cuenta (sin depender del gasto del período)'
                  : campaignActivityFilter === 'inactive'
                    ? 'Campañas no activas (incluye las sin gasto en el periodo)'
                    : 'Con gasto en el período y según filtro activo/inactivo',
              color: ds.textPrimary,
              bg: ds.bgCard,
            },
            {
              label: 'Vinculadas a Shopify',
              value: formatNumber(campaignLinkStats.linked),
              hint: 'Campañas con producto principal Shopify asignado (catálogo completo)',
              color: ds.successText,
              bg: ds.successBg,
            },
            {
              label: 'Sin vincular',
              value: formatNumber(campaignLinkStats.unlinked),
              hint: 'Campañas sin producto Shopify asignado (catálogo completo)',
              color: ds.dangerText,
              bg: ds.dangerBg,
            },
          ].map((k) => (
            <div
              key={k.label}
              title={k.hint}
              style={{
                background: k.bg,
                borderRadius: 14,
                padding: '16px 18px',
                border: `1px solid ${ds.borderCard}`,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 500, color: ds.textMuted, marginBottom: 6 }}>{k.label}</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: k.color, lineHeight: 1.1 }}>{k.value}</div>
            </div>
          ))}
        </div>
      ) : null}

      {loading && !totals ? (
        <p style={{ color: ds.textMuted }}>Cargando métricas desde Meta…</p>
      ) : totals ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: 14,
            marginBottom: 20,
          }}
        >
          {metricCards.map((m) => (
            <div
              key={m.label}
              title={m.title}
              style={{
                background: ds.bgCard,
                borderRadius: 14,
                padding: '18px 20px',
                border: `1px solid ${ds.borderCard}`,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 500, color: ds.textMuted, marginBottom: 6 }}>{m.label}</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: ds.textPrimary }}>{m.value}</div>
            </div>
          ))}
        </div>
      ) : null}

      <div
        style={{
          background: ds.bgCard,
          borderRadius: 14,
          border: `1px solid ${ds.borderCard}`,
          overflow: 'auto',
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 720 }}>
          <thead>
            <tr style={{ background: ds.bgApp, textAlign: 'left' }}>
              {[
                'Cuenta publicitaria',
                level === 'campaigns' ? 'Campaña' : level === 'adsets' ? 'Conjunto' : 'Anuncio',
                'Estado',
                ...(level === 'campaigns' ? ['Productos (Shopify)'] : []),
                ...(level !== 'campaigns' ? ['ID ref.'] : []),
                'Impresiones',
                'Clics',
                'Gasto',
                'CPM',
                'CTR',
                'CPC',
              ].map((h) => (
                <th
                  key={h}
                  style={{
                    padding: '11px 16px',
                    fontWeight: 500,
                    fontSize: 10.5,
                    textTransform: 'uppercase',
                    letterSpacing: '0.4px',
                    color: ds.textHint,
                    borderBottom: `1px solid ${ds.borderCard}`,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tableRows.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={tableColCount}
                  style={{ padding: 24, color: ds.textMuted, textAlign: 'center', fontSize: 13 }}
                >
                  {tokenBlocked ? (
                    <>
                      Meta no devolvió filas porque el access token no es válido.{' '}
                      <strong style={{ color: ds.textSecondary }}>Renueva el token</strong> en la pestaña Conexión con Meta
                      y vuelve a actualizar.
                    </>
                  ) : rows.length === 0 ? (
                    <>
                      No hay filas con datos de insights en este período (puede que no haya entregas o que el token no
                      tenga permisos).
                    </>
                  ) : !hasRowsForActivityFilter && campaignActivityFilter === 'inactive' ? (
                    <>
                      No hay campañas, conjuntos o anuncios inactivos en la(s) cuenta(s) seleccionada(s). Prueba «Todas» o
                      cambia de cuenta.
                    </>
                  ) : !hasFetchedRowWithSpend && campaignActivityFilter !== 'inactive' ? (
                    <>
                      Ningún registro tiene gasto publicitario en el período seleccionado. Cambia las fechas, la cuenta u
                      otra vista (campaña / conjunto / anuncio).
                    </>
                  ) : (
                    <>
                      Hay datos con gasto en el período, pero ninguna fila coincide con activo/no activo, producto, campañas
                      sin vincular u otra cuenta elegida — ajusta los filtros.
                    </>
                  )}
                </td>
              </tr>
            ) : (
              tableRows.map((row) => {
                const ev = buildRowTargetEvaluation(row, level, primaryLinksForTargets, targetsByProduct);
                const rowBg = insightRowBg(ev.rowHighlight);
                const link = campaignLinkDetails[String(row.id)];
                const campaignMissingShopifyProduct =
                  level === 'campaigns' &&
                  campaignProductLinksReady &&
                  !campaignLinkHasPrimary(link);
                const trBackground = campaignMissingShopifyProduct ? CAMPAIGN_ROW_MISSING_PRODUCT_BG : rowBg;
                const trTitle = [ev.tooltip, campaignMissingShopifyProduct ? 'Sin producto Shopify asignado.' : '']
                  .filter(Boolean)
                  .join(' ');
                return (
                  <tr
                    key={`${row.adAccountId}-${row.id}`}
                    style={{
                      borderBottom: `1px solid ${ds.borderRow}`,
                      background: trBackground,
                    }}
                    title={trTitle || undefined}
                  >
                    <td style={{ padding: '12px 16px', maxWidth: 160 }} title={row.adAccountId}>
                      <div style={{ fontWeight: 600, fontSize: 12, color: ds.textPrimary }}>{row.adAccountName}</div>
                      <div style={{ fontSize: 10.5, color: ds.textHint }}>{row.adAccountId}</div>
                    </td>
                    <td style={{ padding: '12px 16px', maxWidth: 220 }}>
                      <div style={{ fontWeight: 600, fontSize: 12, color: ds.textPrimary }}>{row.name}</div>
                      <div style={{ fontSize: 10.5, color: ds.textHint }}>id {row.id}</div>
                    </td>
                    <td style={{ padding: '12px 16px' }}>{row.status || '—'}</td>
                    {level === 'campaigns' ? (
                      <td style={{ padding: '12px 16px', verticalAlign: 'top' }}>
                        <MetaCampaignProductAssign
                          campaignId={String(row.id)}
                          linkDetail={
                            campaignLinkDetails[String(row.id)] || {
                              product_ids: [],
                              complementary_product_ids: [],
                            }
                          }
                          products={shopifyProducts}
                          shopifyOk={shopifyCatalogOk}
                          onUpdate={handleCampaignProductsSaved}
                        />
                      </td>
                    ) : null}
                    {level !== 'campaigns' && (
                      <td style={{ padding: '12px 16px', fontSize: 11, color: ds.textMuted, maxWidth: 100 }}>
                        {level === 'adsets' ? row.campaignId : row.adsetId}
                      </td>
                    )}
                    <td style={{ padding: '12px 16px' }}>{formatNumber(row.impressions)}</td>
                    <td style={{ padding: '12px 16px' }}>{formatNumber(row.clicks)}</td>
                    <td style={{ padding: '12px 16px' }}>{formatMoney2(row.spend)}</td>
                    <td style={{ padding: '12px 16px', background: insightMetricCellBg(ev.cpm) }}>{formatMoney2(row.cpm)}</td>
                    <td style={{ padding: '12px 16px', background: insightMetricCellBg(ev.ctr) }}>{formatPct(row.ctr)}</td>
                    <td style={{ padding: '12px 16px', background: insightMetricCellBg(ev.cpc) }}>{formatMoney2(row.cpc)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

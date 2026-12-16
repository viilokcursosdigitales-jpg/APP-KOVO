/** Lógica de «Precio y flete por producto»: qué falta y qué vínculos de campaña hay que guardar. */

export type CampaignLink = { product_ids: number[]; complementary_product_ids: number[] };
export type CampaignLinks = Record<string, CampaignLink>;

export function missingLabel(cost: number | null, freight: number | null): string | null {
  if (cost == null && freight == null) return 'Falta costo y flete';
  if (cost == null) return 'Falta el costo';
  if (freight == null) return 'Falta el flete';
  return null;
}

export function campaignsOf(links: CampaignLinks, productId: number): string[] {
  return Object.keys(links).filter((id) => links[id].product_ids.includes(productId));
}

/**
 * Campañas que hay que reescribir para que cada producto quede con sus IDs.
 * Parte de los vínculos actuales: conserva los demás productos de cada campaña.
 */
export function campaignUpdates(
  current: CampaignLinks,
  changes: { productId: number; before: string[]; after: string[] }[],
): CampaignLinks {
  const out: CampaignLinks = {};
  const touch = (id: string) => {
    out[id] ??= {
      product_ids: [...(current[id]?.product_ids ?? [])],
      complementary_product_ids: [...(current[id]?.complementary_product_ids ?? [])],
    };
    return out[id];
  };
  for (const { productId, before, after } of changes) {
    for (const id of after.filter((x) => !before.includes(x))) {
      const link = touch(id);
      if (!link.product_ids.includes(productId)) link.product_ids.push(productId);
      link.complementary_product_ids = link.complementary_product_ids.filter((p) => p !== productId);
    }
    for (const id of before.filter((x) => !after.includes(x))) {
      const link = touch(id);
      link.product_ids = link.product_ids.filter((p) => p !== productId);
    }
  }
  return out;
}

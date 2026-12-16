import { describe, expect, it } from 'vitest';
import { campaignsOf, campaignUpdates, missingLabel } from './precioFlete';

const links = {
  '111': { product_ids: [1, 2], complementary_product_ids: [9] },
  '222': { product_ids: [2], complementary_product_ids: [1] },
};

describe('precio y flete por producto', () => {
  it('dice qué falta, y el cero cuenta como escrito', () => {
    expect(missingLabel(null, null)).toBe('Falta costo y flete');
    expect(missingLabel(10, null)).toBe('Falta el flete');
    expect(missingLabel(null, 5)).toBe('Falta el costo');
    expect(missingLabel(10, 0)).toBeNull();
  });

  it('lista las campañas de un producto', () => {
    expect(campaignsOf(links, 2)).toEqual(['111', '222']);
    expect(campaignsOf(links, 9)).toEqual([]);
  });

  it('agrega sin borrar los otros productos de la campaña', () => {
    expect(campaignUpdates(links, [{ productId: 3, before: [], after: ['111'] }])).toEqual({
      '111': { product_ids: [1, 2, 3], complementary_product_ids: [9] },
    });
  });

  it('pasa de complementario a principal', () => {
    expect(campaignUpdates(links, [{ productId: 1, before: ['111'], after: ['111', '222'] }])).toEqual({
      '222': { product_ids: [2, 1], complementary_product_ids: [] },
    });
  });

  it('quita solo ese producto y junta los cambios de varios en la misma campaña', () => {
    expect(
      campaignUpdates(links, [
        { productId: 2, before: ['111', '222'], after: ['222'] },
        { productId: 3, before: [], after: ['111'] },
      ]),
    ).toEqual({ '111': { product_ids: [1, 3], complementary_product_ids: [9] } });
  });
});

import { describe, expect, it } from 'vitest';
import type { Piece } from './api';
import { filterPieces, NO_FILTER } from './stages';

const piece = (id: number, o: Partial<Piece>): Piece => ({
  id, title: `P${id}`, kind: 'reel', stage: 'idea', segment: '', angle: '', mk_type: 'organico', funnel_stage: 'atraer', network: '', owner_user_id: null,
  script: '', slides: [], due_on: null, published_on: null, link: '', notes: '', ...o,
});
const all = [
  piece(1, { title: 'Vídeo mini VSL', funnel_stage: 'nutrir', network: 'youtube', owner_user_id: 5 }),
  piece(2, { funnel_stage: 'cerrar', network: 'instagram' }),
  piece(3, { angle: 'Caída del cabello', network: 'tiktok', owner_user_id: 6 }),
];
const ids = (f: Partial<typeof NO_FILTER>) => filterPieces(all, { ...NO_FILTER, ...f }).map((p) => p.id);

describe('filterPieces', () => {
  it('sin filtros devuelve todo', () => expect(ids({})).toEqual([1, 2, 3]));
  it('filtra por tipo y por red', () => {
    expect(ids({ funnel: 'nutrir' })).toEqual([1]);
    expect(ids({ network: 'instagram' })).toEqual([2]);
  });
  it('filtra por responsable o por sin responsable', () => {
    expect(ids({ owner: '6' })).toEqual([3]);
    expect(ids({ owner: 'none' })).toEqual([2]);
  });
  it('busca sin tildes en título y ángulo', () => {
    expect(ids({ q: 'video' })).toEqual([1]);
    expect(ids({ q: 'caida' })).toEqual([3]);
  });
});

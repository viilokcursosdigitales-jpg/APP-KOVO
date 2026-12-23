import { describe, expect, it } from 'vitest';
import type { Piece } from './api';
import { DESTINOS, KINDS, piezasDe, SOCIAL } from './creativos';

const p = (id: number, destino: string, kind: string) => ({ id, destino, kind }) as Piece;

describe('creativos', () => {
  it('cada formato de cada destino tiene nombre', () => {
    const ids = new Set(KINDS.map(([v]) => v));
    expect(DESTINOS.flatMap((d) => d.formatos).every((f) => ids.has(f))).toBe(true);
  });
  it('social selling tiene sus cuatro tipos de contenido', () => {
    expect(SOCIAL.map((s) => s.id)).toEqual(['atraer', 'nutrir', 'cerrar', 'conectar']);
    expect(SOCIAL[0].formatos).toEqual(['reel', 'carrusel']);
  });
  it('separa por destino y formato', () => {
    const todas = [p(1, 'social', 'reel'), p(2, 'social', 'historia'), p(3, 'web', 'reel'), p(4, '', 'reel')];
    expect(piezasDe(todas, 'social').map((x) => x.id)).toEqual([1, 2]);
    expect(piezasDe(todas, 'social', 'reel').map((x) => x.id)).toEqual([1]);
  });
});

import { describe, expect, it } from 'vitest';
import type { OgArea, OgRole } from './api';
import { applyMove, isSameSpot, isVacant, lighten, rolesOf, stats, tint } from './calc';

const role = (id: number, area: number | null, position: number, o: Partial<OgRole> = {}): OgRole => ({
  id, area_id: area, title: `P${id}`, user_id: null, person_name: '', mission: '', summary: '', functions: [], kpis: [], tools: [], position, ...o,
});
const areas: OgArea[] = [
  { id: 1, name: 'A', color: '#111111', icon: '', objective: '', position: 0 },
  { id: 2, name: 'B', color: '#222222', icon: '', objective: '', position: 1 },
];
const base = [role(10, null, 0), role(1, 1, 0), role(2, 1, 1), role(3, 1, 2), role(4, 2, 0)];

describe('organigrama', () => {
  it('mueve un puesto a otra área delante de otro y renumera ambas', () => {
    const out = applyMove(base, 2, 2, 4);
    expect(rolesOf(out, 2).map((r) => r.id)).toEqual([2, 4]);
    expect(rolesOf(out, 1).map((r) => [r.id, r.position])).toEqual([[1, 0], [3, 1]]);
  });
  it('sin «delante de» lo manda al final', () => {
    expect(rolesOf(applyMove(base, 1, 2, null), 2).map((r) => r.id)).toEqual([4, 1]);
  });
  it('reordena dentro del mismo área', () => {
    expect(rolesOf(applyMove(base, 3, 1, 1), 1).map((r) => r.id)).toEqual([3, 1, 2]);
  });
  it('la cabeza no se mueve', () => {
    expect(applyMove(base, 10, 2, null)).toBe(base);
  });
  it('detecta cuando soltar no cambia nada', () => {
    expect(isSameSpot(base, 2, 1, 3)).toBe(true);
    expect(isSameSpot(base, 3, 1, null)).toBe(true);
    expect(isSameSpot(base, 3, 1, 1)).toBe(false);
    expect(isSameSpot(base, 1, 2, null)).toBe(false);
  });
  it('cuenta puestos, vacantes y personas distintas', () => {
    const r = [role(10, null, 0, { user_id: 5 }), role(1, 1, 0, { user_id: 5 }), role(2, 1, 1, { person_name: ' Ana ' }), role(3, 1, 2)];
    expect(isVacant(r[3])).toBe(true);
    expect(stats(areas, r)).toMatchObject({ roles: 4, areas: 2, vacant: 1, people: 2 });
  });
  it('tint agrega la transparencia en hexadecimal', () => {
    expect(tint('#7c4ddb', 1)).toBe('#7c4ddbff');
    expect(tint('#7c4ddb', 0)).toBe('#7c4ddb00');
  });
  it('lighten mezcla con blanco', () => {
    expect(lighten('#000000', 0)).toBe('#000000');
    expect(lighten('#000000', 1)).toBe('#ffffff');
    expect(lighten('#7c4ddb', 0.3)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

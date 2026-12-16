import { describe, expect, it } from 'vitest';
import { isRouteActive, matchesQuery, menuRows } from './menuAreas';

describe('menuRows', () => {
  it('separa el proceso numerado de lo que viene después', () => {
    const rows = menuRows('marketing', [
      { to: '/a', label: 'Marketing · Inicio' },
      { to: '/b', label: '1 · Estrategia' },
      { to: '/c', label: '2 · Inteligencia de mercado' },
      { to: '/d', label: 'Campañas Meta' },
    ]);
    expect(rows.map((r) => [r.label, r.step, r.section])).toEqual([
      ['Marketing · Inicio', null, null],
      ['Estrategia', '1', 'El proceso'],
      ['Inteligencia de mercado', '2', 'El proceso'],
      ['Campañas Meta', null, 'Medición'],
    ]);
  });
  it('deja lo que aún no existe al final y respeta las secciones propias', () => {
    const rows = menuRows('finanzas', [
      { to: '/x', label: 'Próximo', soon: true },
      { to: '/y', label: 'Resumen', section: 'Panorama' },
    ]);
    expect(rows.map((r) => [r.label, r.section])).toEqual([
      ['Resumen', 'Panorama'],
      ['Próximo', null],
    ]);
  });
});

describe('búsqueda y ruta activa', () => {
  it('ignora tildes y mayúsculas', () => {
    expect(matchesQuery('Producción creativa', 'PRODUCCION')).toBe(true);
    expect(matchesQuery('Pipeline', 'ventas')).toBe(false);
  });
  it('compara la consulta solo cuando la ruta la trae', () => {
    expect(isRouteActive('/canales?tab=shopify', '/canales', '?tab=shopify')).toBe(true);
    expect(isRouteActive('/canales?tab=shopify', '/canales', '?tab=otro')).toBe(false);
    expect(isRouteActive('/organigrama', '/organigrama', '?x=1')).toBe(true);
  });
});

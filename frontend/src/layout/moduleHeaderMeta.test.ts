import { describe, expect, it } from 'vitest';
import { AREA_STYLE } from './menuAreas';
import { hasOwnHeader, moduleHeaderMeta } from './moduleHeaderMeta';

describe('moduleHeaderMeta', () => {
  it('da título y área a los módulos, con o sin barra final', () => {
    expect(moduleHeaderMeta('/marketing/tablero')).toMatchObject({ area: 'marketing', title: 'Tablero de marketing' });
    expect(moduleHeaderMeta('/control/plan/')).toMatchObject({ area: 'control' });
  });

  it('usa áreas que existen en el menú', () => {
    for (const path of ['/pedidos', '/inventario', '/profile', '/integraciones', '/calculadora-cod', '/logistica/tablero']) {
      expect(AREA_STYLE[moduleHeaderMeta(path)!.area]).toBeDefined();
    }
  });

  it('no toca Producción creativa ni Organigrama', () => {
    for (const path of ['/marketing/servicios/produccion', '/organigrama']) {
      expect(hasOwnHeader(path)).toBe(true);
      expect(moduleHeaderMeta(path)).toBeNull();
    }
  });
});

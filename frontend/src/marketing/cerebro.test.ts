import { describe, expect, it } from 'vitest';
import { completo, type Cerebro } from './cerebro';

const vacio: Cerebro = {
  empresa: { dueno: '', que_hace: '', meta: '', historia: '', tiempo: '' },
  marca: { colores: [], tono: '', si_decimos: '', nunca_decimos: '', pilares: '' },
  ofertas: [],
  avatares: [],
  aprendizajes: [],
};

describe('completo', () => {
  it('vacío es 0', () => {
    expect(completo(vacio)).toBe(0);
  });
  it('los aprendizajes no cuentan', () => {
    expect(completo({ ...vacio, aprendizajes: [{ tema: 'Gancho', texto: 'x' }] })).toBe(0);
  });
  it('todo lleno es 100', () => {
    expect(
      completo({
        ...vacio,
        empresa: { dueno: 'a', que_hace: 'a', meta: 'a', historia: 'a', tiempo: 'a' },
        marca: { colores: ['#081134'], tono: 'a', si_decimos: 'a', nunca_decimos: 'a', pilares: 'a' },
        ofertas: [{ nombre: 'a', descripcion: '', precio: '' }],
        avatares: [{ nombre: 'a', descripcion: '' }],
      }),
    ).toBe(100);
  });
});

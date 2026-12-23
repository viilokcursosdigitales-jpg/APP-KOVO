import { describe, expect, it } from 'vitest';
import { ADN_POR_AGENTE, BLOQUES_ADN, completo, estadoBloque, type Cerebro } from './cerebro';

const vacio: Cerebro = {
  empresa: { dueno: '', que_hace: '', meta: '', historia: '', tiempo: '', proposito: '', valores: '', diferencial: '' },
  marca: { colores: [], tono: '', si_decimos: '', nunca_decimos: '', pilares: '', frase: '', canales: '', tipografias: '', fotos: '', logo: '' },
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
        empresa: { ...vacio.empresa, que_hace: 'a', historia: 'a', proposito: 'a', valores: 'a', diferencial: 'a' },
        marca: { ...vacio.marca, colores: ['#081134'], tono: 'a', si_decimos: 'a', nunca_decimos: 'a', pilares: 'a', tipografias: 'a', fotos: 'a', logo: 'a' },
        ofertas: [{ nombre: 'a', descripcion: '', precio: '' }],
        avatares: [{ nombre: 'a', descripcion: '' }],
      }),
    ).toBe(100);
  });
});

describe('estadoBloque', () => {
  it('dice qué falta en identidad visual', () => {
    const visual = BLOQUES_ADN.find((b) => b.id === 'visual')!;
    expect(estadoBloque({ ...vacio, marca: { ...vacio.marca, colores: ['#081134'] } }, visual).faltan).toEqual(['Tipografía', 'Fotos', 'Logo']);
  });
  it('cada agente usa bloques que existen', () => {
    const ids = new Set(BLOQUES_ADN.map((b) => b.id));
    expect(Object.values(ADN_POR_AGENTE).flat().every((id) => ids.has(id))).toBe(true);
  });
});

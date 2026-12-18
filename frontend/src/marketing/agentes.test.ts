import { describe, expect, it } from 'vitest';
import { abiertos, porArea, AYUDA_BLOQUE, BLOQUES, COLUMNAS, porEstado, textoHorario, type ErrorAgente, type Tarea } from './agentes';

describe('textoHorario', () => {
  it('resume rangos, todos los días y días sueltos', () => {
    expect(textoHorario({ dias: [1, 2, 3, 4, 5], desde: '08:00', hasta: '18:00' })).toBe('Lun a vie · 8:00 a 18:00');
    expect(textoHorario({ dias: [1, 2, 3, 4, 5, 6, 7], desde: '07:00', hasta: '22:00' })).toBe('Todos los días · 7:00 a 22:00');
    expect(textoHorario({ dias: [1, 3], desde: '07:00', hasta: '08:00' })).toBe('Lun, mié · 7:00 a 8:00');
  });
  it('avisa cuando no hay horario', () => {
    expect(textoHorario({ dias: [], desde: '', hasta: '' })).toBe('Sin horario');
    expect(textoHorario(undefined)).toBe('Sin horario');
  });
});

describe('cerebro y errores', () => {
  it('el cerebro tiene los 5 bloques', () => {
    expect(BLOQUES.map((b) => b.id)).toEqual(['rol', 'reglas', 'conocimiento', 'herramientas', 'ejemplos']);
  });
  it('cuenta solo los errores abiertos', () => {
    const e = (estado: ErrorAgente['estado']) => ({ estado }) as ErrorAgente;
    expect(abiertos([e('abierto'), e('corregido'), e('abierto')])).toBe(2);
  });
});

describe('panel de trabajo', () => {
  it('tiene las cuatro columnas en orden', () => {
    expect(COLUMNAS.map((c) => c.id)).toEqual(['sin', 'run', 'apr', 'fin']);
  });
  it('separa las tareas por estado', () => {
    const t = (estado: Tarea['estado']) => ({ estado }) as Tarea;
    expect(porEstado([t('sin'), t('apr'), t('apr')], 'apr')).toHaveLength(2);
  });
  it('cada bloque del cerebro tiene una pregunta', () => {
    for (const b of BLOQUES) expect(AYUDA_BLOQUE[b.id].pregunta.length).toBeGreaterThan(5);
  });
});

describe('porArea', () => {
  it('filtra el catálogo por área y «todas» deja todo', () => {
    const lista = [{ area: 'whatsapp' }, { area: 'contenido' }, { area: 'whatsapp' }];
    expect(porArea(lista, 'todas')).toHaveLength(3);
    expect(porArea(lista, 'whatsapp')).toHaveLength(2);
    expect(porArea(lista, 'anuncios')).toHaveLength(0);
  });
});

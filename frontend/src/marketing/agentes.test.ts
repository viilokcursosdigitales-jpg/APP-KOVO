import { describe, expect, it } from 'vitest';
import { abiertos, alcanza, autoPosicion, coincidencias, idNuevo, niveles, porArea, teEsperan, AYUDA_BLOQUE, BLOQUES, COLUMNAS, porEstado, textoHorario, type ErrorAgente, type Paso, type Tarea } from './agentes';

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

const paso = (id: string, despues: string[] = [], tipo: Paso['tipo'] = 'agente'): Paso => ({ id, tipo, texto: `paso ${id}`, tareas: [], despues });

describe('niveles', () => {
  it('pone en la misma fila lo que corre a la vez y espera a lo anterior', () => {
    const filas = niveles([paso('p1', [], 'tu'), paso('p2', ['p1']), paso('p3', ['p1']), paso('p4', ['p2', 'p3'])]);
    expect(filas.map((f) => f.map((p) => p.id))).toEqual([['p1'], ['p2', 'p3'], ['p4']]);
  });
  it('sin dependencias todo empieza a la vez', () => {
    expect(niveles([paso('p1'), paso('p2')])).toHaveLength(1);
  });
});

describe('idNuevo y teEsperan', () => {
  it('no repite ids aunque se borre un paso', () => {
    expect(idNuevo([paso('p1'), paso('p3')])).toBe('p4');
    expect(idNuevo([])).toBe('p1');
  });
  it('te esperan: lo que está por aprobar y los pasos tuyos en marcha', () => {
    const t = (estado: Tarea['estado'], tipo: Tarea['tipo']) => ({ id: 1, estado, tipo }) as Tarea;
    expect(teEsperan([t('apr', 'agente'), t('run', 'tu'), t('run', 'auto'), t('run', 'agente'), t('sin', 'tu'), t('fin', 'tu')])).toHaveLength(3);
  });
});

describe('autoPosicion y alcanza', () => {
  it('da posición a los pasos sin ella y respeta la que ya tienen', () => {
    const lista = autoPosicion([{ ...paso('p1'), x: 500, y: 7 }, paso('p2', ['p1']), paso('p3', ['p1'])]);
    expect(lista[0]).toMatchObject({ x: 500, y: 7 });
    expect(lista[1].y).toBe(lista[2].y);
    expect(lista[1].x).not.toBe(lista[2].x);
    expect(lista[1].y).toBeGreaterThan(0);
  });
  it('detecta vueltas antes de crear una flecha', () => {
    const lista = [paso('p1'), paso('p2', ['p1']), paso('p3', ['p2'])];
    expect(alcanza(lista, 'p1', 'p3')).toBe(true);
    expect(alcanza(lista, 'p3', 'p1')).toBe(false);
  });
});

describe('coincidencias', () => {
  it('encuentra lo que más se parece a lo que dijo la persona', () => {
    const lista = [{ nombre: 'Semana de contenido desde tu competencia' }, { nombre: 'Guion de TSL o VSL' }, { nombre: 'Página de venta y su anuncio' }];
    expect(coincidencias('Prepara mi semana de contenido', lista)[0].nombre).toContain('Semana');
    expect(coincidencias('xyz', lista)).toHaveLength(0);
  });
});

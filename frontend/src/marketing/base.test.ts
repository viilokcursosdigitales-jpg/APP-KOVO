import { describe, expect, it } from 'vitest';
import { abierto, aprobados, EVIDENCIA, fraseParaClaude, PUNTOS, type Base, type Punto } from './base';

const p = (estado: Punto['estado']): Punto => ({ texto: 'x', porque: '', estado, nota: '', rev: 1 });
const todos = (estado: Punto['estado']) => Object.fromEntries(PUNTOS.map((x) => [x.id, p(estado)])) as Base['puntos'];
const idea = { que_vendo: 'algo', pais: '', ya_vendido: '', enlaces: '' };
const investigacion = { resumen: 'x', competencia: '', anuncios: '', dolores: '', fuentes: ['a'] };

describe('evidencia', () => {
  it('tiene una etiqueta para cada nivel, incluido el de la persona', () => {
    expect(Object.keys(EVIDENCIA).sort()).toEqual(['cliente', 'competencia', 'hipotesis', 'persona', 'propia']);
    expect(EVIDENCIA.hipotesis.tono).toBe('warn');
  });
});

describe('base de marketing', () => {
  it('abre los bloques en orden', () => {
    const mercado = { segmento: p('aprobado'), avatares: p('aprobado'), sofisticacion: p('aprobado') };
    const b = { puntos: { ...todos('propuesto'), ...mercado } };
    expect(abierto(b, 'mercado')).toBe(true);
    expect(abierto(b, 'posicion')).toBe(true);
    expect(abierto(b, 'venta')).toBe(false);
    expect(aprobados(b)).toBe(1);
  });

  it('cierra los bloques posteriores cuando algo anterior deja de estar aprobado', () => {
    const b = { puntos: { ...todos('revisar'), segmento: p('aprobado'), avatares: p('propuesto') } };
    expect(abierto(b, 'posicion')).toBe(false);
    expect(aprobados(b)).toBe(0);
  });

  it('le pide a Claude la investigación, otra propuesta, o nada', () => {
    expect(fraseParaClaude({ idea: null, investigacion: null, puntos: {} })).toBeNull();
    expect(fraseParaClaude({ idea, investigacion: null, puntos: {} })).toContain('investiga mi mercado');
    expect(fraseParaClaude({ idea, investigacion, puntos: { ...todos('propuesto'), oferta: p('otra') } })).toContain('Promesa de valor y oferta');
    expect(fraseParaClaude({ idea, investigacion, puntos: todos('propuesto') })).toBeNull();
  });
});

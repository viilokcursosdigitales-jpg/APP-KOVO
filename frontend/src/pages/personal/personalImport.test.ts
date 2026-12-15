import { describe, expect, it } from 'vitest';
import { extractRows, guessColumns, parseAmount, parseDate } from './personalImport';

describe('parseAmount', () => {
  it('entiende los formatos colombianos y los de EE. UU.', () => {
    expect(parseAmount('$ 1.500.000')).toBe(1500000);
    expect(parseAmount('1.500.000,50')).toBe(1500000.5);
    expect(parseAmount('-1,500,000.50')).toBe(-1500000.5);
    expect(parseAmount('(1.200)')).toBe(-1200);
    expect(parseAmount('15.50')).toBe(15.5);
    expect(parseAmount('1.500')).toBe(1500);
    expect(parseAmount('86400')).toBe(86400);
    expect(parseAmount('-$42.000')).toBe(-42000);
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
});

describe('parseDate', () => {
  it('lee el día primero y varios formatos', () => {
    expect(parseDate('14/12/2026')).toBe('2026-12-14');
    expect(parseDate('2026-12-14')).toBe('2026-12-14');
    expect(parseDate('3-1-26')).toBe('2026-01-03');
    expect(parseDate('12 dic 2026')).toBe('2026-12-12');
    expect(parseDate('5 de enero de 2027')).toBe('2027-01-05');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('hola')).toBeNull();
  });
  it('convierte fechas de Excel', () => {
    expect(parseDate(46000)).toBe('2025-12-09');
    expect(parseDate(new Date(2026, 11, 14))).toBe('2026-12-14');
  });
});

describe('extractos', () => {
  it('detecta columnas con valor único y respeta el signo', () => {
    const rows = [
      ['Extracto de cuenta'],
      ['Fecha', 'Descripción', 'Valor', 'Saldo'],
      ['14/12/2026', 'Supermercado Éxito', '-186.400', '1.000.000'],
      ['13/12/2026', 'Transferencia recibida', '1.500.000', '1.186.400'],
      ['', '', '', ''],
    ];
    const cols = guessColumns(rows);
    expect(cols).toMatchObject({ header: 1, date: 0, description: 1, amount: 2, credit: -1 });
    const out = extractRows(rows, cols, false);
    expect(out.rows).toEqual([
      { date: '2026-12-14', description: 'Supermercado Éxito', amount: -186400 },
      { date: '2026-12-13', description: 'Transferencia recibida', amount: 1500000 },
    ]);
    expect(extractRows(rows, cols, true).rows[0].amount).toBe(186400);
  });

  it('detecta débito y crédito en columnas separadas', () => {
    const rows = [
      ['Fecha', 'Detalle', 'Débito', 'Crédito'],
      ['2026-12-10', 'Pago arriendo', '1100000', ''],
      ['2026-12-11', 'Abono nómina', '', '3000000'],
    ];
    const cols = guessColumns(rows);
    expect(cols.credit).toBe(3);
    expect(extractRows(rows, cols, false).rows.map((r) => r.amount)).toEqual([-1100000, 3000000]);
  });

  it('sin títulos prueba con la primera fila con fecha', () => {
    const rows = [['14/12/2026', 'Café', '-9.000']];
    const cols = guessColumns(rows);
    expect(extractRows(rows, cols, false).rows).toEqual([{ date: '2026-12-14', description: 'Café', amount: -9000 }]);
  });
});

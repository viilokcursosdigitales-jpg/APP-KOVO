/**
 * Lectura de extractos bancarios (CSV o Excel) para Finanzas personales.
 * Cada banco entrega un formato distinto, así que se detectan las columnas y el usuario las confirma en una vista previa.
 */

const MONTHS: Record<string, number> = {
  ene: 1, enero: 1, feb: 2, febrero: 2, mar: 3, marzo: 3, abr: 4, abril: 4, may: 5, mayo: 5, jun: 6, junio: 6,
  jul: 7, julio: 7, ago: 8, agosto: 8, sep: 9, sept: 9, septiembre: 9, set: 9, oct: 10, octubre: 10,
  nov: 11, noviembre: 11, dic: 12, diciembre: 12,
};

const pad = (n: number) => String(n).padStart(2, '0');

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Fecha de una celda a AAAA-MM-DD. El día va primero (dd/mm/aaaa), como en Colombia. */
export function parseDate(value: unknown): string | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // Excel guarda la fecha a medianoche local: se suma medio día para no caer en el día anterior.
    const d = new Date(value.getTime() + 12 * 3600 * 1000);
    return validYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  if (typeof value === 'number') {
    if (value > 30000 && value < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
      return validYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    return null;
  }
  const s = String(value ?? '').trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return validYmd(y, +m[2], +m[1]);
  }
  m = s.match(/^(\d{1,2})\s*(?:de\s+)?([a-záéíóú]+)\.?\s*(?:de\s+)?(\d{2,4})/);
  if (m && MONTHS[m[2].normalize('NFD').replace(/[̀-ͯ]/g, '')]) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return validYmd(y, MONTHS[m[2].normalize('NFD').replace(/[̀-ͯ]/g, '')], +m[1]);
  }
  return null;
}

/** Valor de una celda: acepta «$ 1.500.000,50», «-1,500,000.50», «(1.200)» o un número. */
export function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let s = String(value ?? '').trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/-\s*$/.test(s)) {
    negative = true;
    s = s.replace(/-\s*$/, '');
  }
  s = s.replace(/[^\d.,-]/g, '');
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  s = s.replace(/-/g, '');
  if (!/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let normalized: string;
  if (lastDot >= 0 && lastComma >= 0) {
    // El separador que aparece al final es el decimal.
    normalized = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    normalized = /,\d{1,2}$/.test(s) && s.split(',').length === 2 ? s.replace(',', '.') : s.replace(/,/g, '');
  } else if (lastDot >= 0) {
    // «1.500» y «1.500.000» son miles; «15.50» es decimal.
    normalized = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  } else {
    normalized = s;
  }
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

export type ColumnGuess = { header: number; date: number; description: number; amount: number; credit: number };

const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/** Busca la fila de títulos y qué columna es la fecha, el detalle y el valor (o débito/crédito). */
export function guessColumns(rows: unknown[][]): ColumnGuess {
  let best: ColumnGuess = { header: 0, date: -1, description: -1, amount: -1, credit: -1 };
  for (let i = 0; i < Math.min(rows.length, 30); i += 1) {
    const cells = (rows[i] || []).map(norm);
    const date = cells.findIndex((c) => /^(fecha|date)/.test(c) || c.includes('fecha'));
    if (date < 0) continue;
    const description = cells.findIndex((c) => /descripcion|detalle|concepto|movimiento|description|comercio|referencia/.test(c));
    const debit = cells.findIndex((c) => /debito|cargo|retiro|egreso|salida/.test(c));
    const credit = cells.findIndex((c) => /credito|abono|deposito|ingreso|entrada/.test(c));
    const amount = cells.findIndex((c) => /^(valor|monto|importe|amount|total)/.test(c) || /\b(valor|monto|importe)\b/.test(c));
    if (amount >= 0 || (debit >= 0 && credit >= 0)) {
      best = {
        header: i,
        date,
        description: description >= 0 ? description : cells.findIndex((_, idx) => idx !== date && idx !== amount && idx !== debit && idx !== credit),
        amount: amount >= 0 ? amount : debit,
        credit: amount >= 0 ? -1 : credit,
      };
      return best;
    }
  }
  // Sin títulos reconocibles: se prueba con la primera fila que tenga una fecha.
  const first = rows.findIndex((r) => (r || []).some((c) => parseDate(c)));
  if (first >= 0) {
    const r = rows[first];
    const date = r.findIndex((c) => parseDate(c));
    const amountIdx = r.findIndex((c, idx) => idx !== date && typeof parseAmount(c) === 'number' && !parseDate(c));
    const desc = r.findIndex((c, idx) => idx !== date && idx !== amountIdx && String(c ?? '').trim().length > 2 && parseAmount(c) === null);
    best = { header: first - 1, date, description: desc, amount: amountIdx, credit: -1 };
  }
  return best;
}

export type ParsedRow = { date: string; description: string; amount: number };

/**
 * Convierte las filas del archivo en movimientos. Con débito y crédito en columnas separadas,
 * el débito sale como gasto (negativo) y el crédito como ingreso.
 */
export function extractRows(
  rows: unknown[][],
  cols: { header: number; date: number; description: number; amount: number; credit: number },
  invert: boolean,
): { rows: ParsedRow[]; skipped: number } {
  const out: ParsedRow[] = [];
  let skipped = 0;
  if (cols.date < 0 || cols.amount < 0) return { rows: out, skipped: rows.length };
  for (let i = cols.header + 1; i < rows.length; i += 1) {
    const r = rows[i] || [];
    const date = parseDate(r[cols.date]);
    let amount: number | null;
    if (cols.credit >= 0) {
      const debit = parseAmount(r[cols.amount]);
      const credit = parseAmount(r[cols.credit]);
      amount = credit ? Math.abs(credit) : debit ? -Math.abs(debit) : null;
    } else {
      amount = parseAmount(r[cols.amount]);
      if (amount !== null && invert) amount = -amount;
    }
    if (!date || amount === null || amount === 0) {
      if (r.some((c) => String(c ?? '').trim() !== '')) skipped += 1;
      continue;
    }
    const description = cols.description >= 0 ? String(r[cols.description] ?? '').replace(/\s+/g, ' ').trim() : '';
    out.push({ date, description: description || 'Sin detalle', amount: Math.round(amount * 100) / 100 });
  }
  return { rows: out, skipped };
}

/** Lee un CSV o Excel y devuelve sus filas como matriz de celdas. */
export async function readSpreadsheet(file: File): Promise<unknown[][]> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const isText = /\.(csv|txt)$/i.test(file.name);
  const wb = isText
    ? XLSX.read(new TextDecoder('utf-8').decode(buf), { type: 'string', raw: true })
    : XLSX.read(buf, { type: 'array', cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '', blankrows: false });
}

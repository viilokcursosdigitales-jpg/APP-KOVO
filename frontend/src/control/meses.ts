/** Meses y presupuesto de gastos fijos. */
import type { BudgetLine } from './api';

export const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** Total de un mes (0 = enero). */
export const monthTotal = (lines: BudgetLine[], month: number, field: 'budget' | 'actual') =>
  lines.reduce((s, l) => s + (l[field][month] || 0), 0);

export const yearTotals = (lines: BudgetLine[], field: 'budget' | 'actual') => MONTHS.map((_, i) => monthTotal(lines, i, field));

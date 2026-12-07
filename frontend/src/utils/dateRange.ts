/** Fechas para el selector de rango (YYYY-MM-DD en hora local). */

export type DateRangeValue = { from: string; to: string; label: string | null };


export function dateKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function parseKey(k: string): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function fmtKey(k: string): string {
  if (!k) return '';
  const [y, m, d] = k.split('-');
  return `${d}/${m}/${y}`;
}

export type Preset = { label: string; range: () => { from: string; to: string } };

export function today(): Date {
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}

export const DATE_PRESETS: Preset[] = [
  { label: 'Hoy', range: () => ({ from: dateKey(today()), to: dateKey(today()) }) },
  { label: 'Ayer', range: () => ({ from: dateKey(addDays(today(), -1)), to: dateKey(addDays(today(), -1)) }) },
  { label: 'Últimos 7 días', range: () => ({ from: dateKey(addDays(today(), -6)), to: dateKey(today()) }) },
  { label: 'Últimos 30 días', range: () => ({ from: dateKey(addDays(today(), -29)), to: dateKey(today()) }) },
  { label: 'Últimos 90 días', range: () => ({ from: dateKey(addDays(today(), -89)), to: dateKey(today()) }) },
  {
    label: 'Mes pasado',
    range: () => {
      const t = today();
      const first = new Date(t.getFullYear(), t.getMonth() - 1, 1);
      const last = new Date(t.getFullYear(), t.getMonth(), 0);
      return { from: dateKey(first), to: dateKey(last) };
    },
  },
  {
    label: 'Desde inicio de la semana hasta ahora',
    range: () => {
      const t = today();
      const dow = (t.getDay() + 6) % 7; // lunes = 0
      return { from: dateKey(addDays(t, -dow)), to: dateKey(t) };
    },
  },
  {
    label: 'Desde inicio de mes hasta ahora',
    range: () => {
      const t = today();
      return { from: dateKey(new Date(t.getFullYear(), t.getMonth(), 1)), to: dateKey(t) };
    },
  },
];

export function presetValue(label: string): DateRangeValue {
  const p = DATE_PRESETS.find((x) => x.label === label) ?? DATE_PRESETS[3];
  return { ...p.range(), label: p.label };
}

export function rangeLabel(v: DateRangeValue): string {
  if (v.label) return v.label;
  return v.from === v.to ? fmtKey(v.from) : `${fmtKey(v.from)} – ${fmtKey(v.to)}`;
}

/* ---------- Comparación (estilo Pancake: "En comparación con") ---------- */

export type CompareMode = 'previous' | 'prev-month' | 'prev-year' | 'none';

/** Días que abarca el rango (ambos incluidos). */
export function rangeDays(v: { from: string; to: string }): number {
  return Math.round((parseKey(v.to).getTime() - parseKey(v.from).getTime()) / 86400000) + 1;
}

function shiftMonths(k: string, months: number): string {
  const d = parseKey(k);
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return dateKey(new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last)));
}

/** Rango con el que se compara, o null si no se compara. */
export function compareRange(v: { from: string; to: string }, mode: CompareMode): { from: string; to: string } | null {
  if (mode === 'none' || !v.from || !v.to) return null;
  if (mode === 'prev-month') return { from: shiftMonths(v.from, -1), to: shiftMonths(v.to, -1) };
  if (mode === 'prev-year') return { from: shiftMonths(v.from, -12), to: shiftMonths(v.to, -12) };
  const span = rangeDays(v);
  return { from: dateKey(addDays(parseKey(v.from), -span)), to: dateKey(addDays(parseKey(v.from), -1)) };
}

export function compareLabel(v: { from: string; to: string }, mode: CompareMode): string {
  if (mode === 'none') return 'Sin comparar';
  if (mode === 'prev-month') return 'Mismo período del mes pasado';
  if (mode === 'prev-year') return 'Mismo período del año pasado';
  const span = rangeDays(v);
  return span === 1 ? 'Día anterior' : `${span} días anteriores`;
}

export const COMPARE_MODES: CompareMode[] = ['previous', 'prev-month', 'prev-year', 'none'];

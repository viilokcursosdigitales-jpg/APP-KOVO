import type { View } from '../../control/analisis';
import { MONTHS } from '../../control/meses';
import { smallInput } from '../../control/styles';

/** Elige la vista (mensual, trimestral, anual) y el periodo. El mes va como «YYYY-MM». */
export default function PeriodPicker({ view, month, onView, onMonth }: { view: View; month: string; onView: (v: View) => void; onMonth: (m: string) => void }) {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5));
  const set = (y: number, n: number) => onMonth(`${y}-${String(n).padStart(2, '0')}`);
  const thisYear = new Date().getFullYear();
  return (
    <>
      <select style={smallInput} value={view} aria-label="Vista" onChange={(e) => onView(e.target.value as View)}>
        <option value="mensual">Vista: mensual</option>
        <option value="trimestral">Vista: trimestral</option>
        <option value="anual">Vista: anual</option>
      </select>
      {view === 'mensual' ? (
        <select style={smallInput} value={m} aria-label="Mes" onChange={(e) => set(year, Number(e.target.value))}>
          {MONTHS.map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </select>
      ) : null}
      {view === 'trimestral' ? (
        <select style={smallInput} value={Math.floor((m - 1) / 3)} aria-label="Trimestre" onChange={(e) => set(year, Number(e.target.value) * 3 + 1)}>
          {['Enero a marzo', 'Abril a junio', 'Julio a septiembre', 'Octubre a diciembre'].map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
      ) : null}
      <select style={smallInput} value={year} aria-label="Año" onChange={(e) => set(Number(e.target.value), m)}>
        {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </>
  );
}

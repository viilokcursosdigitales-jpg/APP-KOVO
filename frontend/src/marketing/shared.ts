import { inputSt } from '../fisico/format';

export const monthNow = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const input = inputSt;
export const area = { ...inputSt, minHeight: 84, fontFamily: 'inherit', resize: 'vertical' as const };

export const toneOf = (s: string): 'good' | 'warn' | 'bad' | 'neutral' | 'info' =>
  ({ listo: 'good', calificado: 'good', ganador: 'good', adoptar: 'good', en_curso: 'warn', prueba: 'warn', seguir: 'warn', nuevo: 'info', no_encaja: 'bad', descartado: 'neutral', descartar: 'neutral', pendiente: 'neutral' })[s] as
    | 'good'
    | 'warn'
    | 'bad'
    | 'neutral'
    | 'info';

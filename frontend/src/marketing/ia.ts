/** Estado de la llave de IA de una empresa (lo que devuelve /api/ia). La llave en sí nunca viaja hacia la pantalla. */
export type EstadoIa = {
  conectada: boolean;
  ultimos4: string | null;
  probada_en: string | null;
  estado: 'ok' | 'rechazada';
  tope_usd: number;
  gasto_mes_usd: number;
  cifrado_listo: boolean;
};

export const usd = (n: number) => `${n.toLocaleString('es', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} USD`;

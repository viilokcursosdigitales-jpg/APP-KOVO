/** KIE.ai (imágenes y videos): estado de la conexión y precios aproximados, iguales a los del servidor. */
export type EstadoKie = { conectada: boolean; ultimos4: string | null; tope_usd: number; gasto_mes_usd: number; saldo_creditos: number | null; cifrado_listo: boolean };
export type TrabajoKie = { id: number; tipo: 'imagen' | 'video'; slot: number; prompt: string; estado: 'creando' | 'guardando' | 'listo' | 'fallo'; url: string; error: string; creado: string };
export const precioKie = (tipo: 'imagen' | 'video', duracion: number, sonido: boolean) => (tipo === 'imagen' ? 0.04 : duracion * (sonido ? 0.1135 : 0.0755));

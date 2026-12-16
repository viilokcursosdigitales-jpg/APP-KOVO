/** Iconos de línea para las áreas del organigrama. Las claves se guardan en la base (máx. 8 caracteres). */
export const AREA_ICONS: { key: string; label: string; paths: string[] }[] = [
  { key: 'video', label: 'Vídeo', paths: ['M5 6h8a2.5 2.5 0 0 1 2.500 2.500v7A2.500 2.500 0 0 1 13 18H5a2.500 2.500 0 0 1-2.500-2.500v-7A2.500 2.500 0 0 1 5 6z', 'm15.5 10.5 6-3.500v10l-6-3.500'] },
  { key: 'target', label: 'Diana', paths: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10', 'M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2'] },
  { key: 'chat', label: 'Chat', paths: ['M21 11.500a8.400 8.400 0 0 1-12.300 7.400L3.500 20.500l1.600-5A8.400 8.400 0 1 1 21 11.500z', 'M8.500 11.500h.01M12.500 11.500h.01M16.500 11.500h.01'] },
  { key: 'cart', label: 'Carrito', paths: ['M9 18.500a1.500 1.500 0 1 0 0 3a1.500 1.500 0 1 0 0-3', 'M18 18.500a1.500 1.500 0 1 0 0 3a1.500 1.500 0 1 0 0-3', 'M2.500 3.500h2.800l2.300 11.200h11.200l2-8H6.200'] },
  { key: 'mega', label: 'Megáfono', paths: ['M3 10v4h3l9 5V5l-9 5H3z', 'M19 9a4 4 0 0 1 0 6'] },
  { key: 'chart', label: 'Gráfica', paths: ['M4 20V10M10 20V4M16 20v-7M22 20H2'] },
  { key: 'users', label: 'Equipo', paths: ['M9 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8', 'M2 21a7 7 0 0 1 14 0', 'M16 4.500a4 4 0 0 1 0 7M18 15a6 6 0 0 1 4 6'] },
  { key: 'gear', label: 'Operación', paths: ['M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6', 'M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900 7 7M17 17l2.100 2.100M19.100 4.900 17 7M7 17l-2.100 2.100'] },
  { key: 'box', label: 'Producto', paths: ['M21 8 12 3 3 8v8l9 5 9-5V8z', 'M3 8l9 5 9-5M12 13v8'] },
  { key: 'wallet', label: 'Finanzas', paths: ['M5 6h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11', 'M16.500 13h.01'] },
];

/** Los emojis que ya estaban guardados pasan a su icono de línea. */
export const EMOJI_TO_ICON: Record<string, string> = { '🎬': 'video', '🎯': 'target', '💬': 'chat', '🛒': 'cart', '🌿': 'users', '': 'users' };

export const iconKey = (value: string) => EMOJI_TO_ICON[value] ?? value;

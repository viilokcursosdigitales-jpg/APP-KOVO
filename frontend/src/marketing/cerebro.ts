/** El Cerebro de marketing visto como ADN de marca: sus datos, sus bloques y cómo se calcula lo completo. */
export type Cerebro = {
  empresa: { dueno: string; que_hace: string; meta: string; historia: string; tiempo: string; proposito: string; valores: string; diferencial: string };
  marca: { colores: string[]; tono: string; si_decimos: string; nunca_decimos: string; pilares: string; frase: string; canales: string; tipografias: string; fotos: string; logo: string };
  ofertas: { nombre: string; descripcion: string; precio: string }[];
  avatares: { nombre: string; descripcion: string }[];
  aprendizajes: { tema: string; texto: string }[];
};

type Campo = { key: string; label: string; ayuda: string; largo?: boolean };
type Lista = { titulo: string; uno: string; vacio: string; campos: Campo[] };

/** Las listas del Cerebro: ofertas, avatares y lo aprendido. */
export const SECCIONES: Record<'ofertas' | 'avatares' | 'aprendizajes', Lista> = {
  ofertas: {
    uno: 'oferta',
    titulo: 'Ofertas',
    vacio: 'Lo que vendes: cada servicio o producto que puedes salir a probar.',
    campos: [
      { key: 'nombre', label: 'Nombre', ayuda: 'AutoEcom' },
      { key: 'descripcion', label: 'Qué es y para quién', ayuda: 'Ventas y logística automatizadas para importadores', largo: true },
      { key: 'precio', label: 'Precio', ayuda: 'Con la moneda. Déjalo vacío si no lo tienes' },
    ],
  },
  avatares: {
    uno: 'avatar',
    titulo: 'Avatares',
    vacio: 'A quién le vendes. Uno por cada tipo de cliente.',
    campos: [
      { key: 'nombre', label: 'Nombre corto', ayuda: 'Importadores con bodega' },
      { key: 'descripcion', label: 'Quién es, qué le duele y qué quiere', ayuda: 'Vende bien en persona y en digital está en cero…', largo: true },
    ],
  },
  aprendizajes: {
    uno: 'aprendizaje',
    titulo: 'Lo que ya aprendimos',
    vacio: 'Qué gancho funcionó, qué objetan los clientes, qué ya se descartó. Se va llenando con cada prueba.',
    campos: [
      { key: 'tema', label: 'Tema', ayuda: 'Gancho, formato, objeción, descartado…' },
      { key: 'texto', label: 'Qué aprendimos', ayuda: 'Y con qué evidencia', largo: true },
    ],
  },
};

export type BloqueId = 'esencia' | 'cliente' | 'oferta' | 'voz' | 'visual' | 'contenido';
export type CampoAdn = { seccion: 'empresa' | 'marca'; key: string; label: string; ayuda: string; largo?: boolean };
export type Bloque = {
  id: BloqueId;
  titulo: string;
  corto: string;
  pregunta: string;
  ayuda: string;
  campos: CampoAdn[];
  lista?: 'avatares' | 'ofertas';
  colores?: boolean;
  logo?: boolean;
};

const e = (key: string, label: string, ayuda: string, largo?: boolean): CampoAdn => ({ seccion: 'empresa', key, label, ayuda, largo });
const m = (key: string, label: string, ayuda: string, largo?: boolean): CampoAdn => ({ seccion: 'marca', key, label, ayuda, largo });

/** El ADN de marca: seis bloques sobre los mismos datos del Cerebro. */
export const BLOQUES_ADN: Bloque[] = [
  {
    id: 'esencia',
    titulo: 'Esencia',
    corto: 'Esencia',
    pregunta: '¿Qué hace tu empresa y para qué existe?',
    ayuda: 'Cuenta solo cosas reales. Lo que aún no sepas, déjalo vacío.',
    campos: [
      e('que_hace', 'Qué hace', 'En una o dos frases', true),
      e('proposito', 'Propósito', 'Para qué existe la marca', true),
      e('valores', 'Valores', 'Lo que no negocias', true),
      e('historia', 'Historia', 'Cómo empezaste', true),
      e('dueno', 'Dueño', 'Tu nombre'),
      e('meta', 'Meta', 'Cuánto quieres ganar o vender al mes'),
      e('tiempo', 'Tu tiempo', 'Horas a la semana para el marketing'),
    ],
  },
  { id: 'cliente', titulo: 'Cliente ideal', corto: 'Cliente', pregunta: '¿A quién le vendes?', ayuda: 'Uno por cada tipo de cliente: quién es, qué le duele y qué quiere.', campos: [], lista: 'avatares' },
  {
    id: 'oferta',
    titulo: 'Oferta y diferencial',
    corto: 'Oferta',
    pregunta: '¿Qué vendes y por qué elegirte a ti?',
    ayuda: 'Cada servicio o producto que puedes salir a vender.',
    campos: [e('diferencial', 'Diferencial', 'Por qué elegirte y no a otro', true)],
    lista: 'ofertas',
  },
  {
    id: 'voz',
    titulo: 'Voz',
    corto: 'Voz',
    pregunta: '¿Cómo le habla tu marca a un cliente?',
    ayuda: 'Escribe como le respondes hoy a quien pregunta el precio.',
    campos: [
      m('frase', 'Frase de marca', 'Tu promesa en una línea'),
      m('tono', 'Cómo habla', 'De tú o de usted, serio o cercano…', true),
      m('si_decimos', 'Sí decimos', 'Palabras que usas siempre', true),
      m('nunca_decimos', 'Nunca decimos', 'Palabras o promesas prohibidas', true),
    ],
  },
  {
    id: 'visual',
    titulo: 'Identidad visual',
    corto: 'Visual',
    pregunta: '¿Cómo se ve tu marca?',
    ayuda: 'Logo, colores, letras y el tipo de fotos que usas.',
    logo: true,
    colores: true,
    campos: [m('tipografias', 'Tipografía', 'La de títulos y la de textos'), m('fotos', 'Fotos', 'Cómo son tus fotos e imágenes', true)],
  },
  {
    id: 'contenido',
    titulo: 'Contenido',
    corto: 'Contenido',
    pregunta: '¿De qué hablas y dónde publicas?',
    ayuda: 'Los temas que repites y las redes que usas.',
    campos: [m('pilares', 'Pilares', 'Los temas de los que habla tu contenido', true), m('canales', 'Canales', 'Instagram, YouTube, TikTok…')],
  },
];

export const bloque = (id: BloqueId) => BLOQUES_ADN.find((b) => b.id === id)!;

/** Qué bloques del ADN usa cada agente del Sistema agéntico. */
export const ADN_POR_AGENTE: Record<string, BloqueId[]> = {
  estratega: ['esencia', 'cliente', 'oferta'],
  contenido: ['voz', 'cliente', 'contenido'],
  whatsapp: ['oferta', 'voz', 'cliente'],
  anuncios: ['cliente', 'oferta', 'visual'],
  analista: ['oferta', 'contenido'],
};

// Lo que cuenta para el porcentaje de cada bloque. Dueño, meta, tiempo, frase y canales ayudan, pero no son obligatorios.
const OPCIONALES = new Set(['dueno', 'meta', 'tiempo', 'frase', 'canales']);

/** Qué hay y qué falta en un bloque. */
export function estadoBloque(c: Cerebro, b: Bloque): { total: number; faltan: string[] } {
  const puntos: [string, unknown][] = b.campos.filter((x) => !OPCIONALES.has(x.key)).map((x) => [x.label, (c[x.seccion] as Record<string, unknown>)[x.key]]);
  if (b.lista) puntos.push([b.lista === 'avatares' ? 'Cliente ideal' : 'Oferta', c[b.lista].length]);
  if (b.logo) puntos.push(['Logo', c.marca.logo]);
  if (b.colores) puntos.push(['Colores', c.marca.colores.length]);
  return { total: puntos.length, faltan: puntos.filter(([, v]) => !v).map(([n]) => n) };
}

/** Porcentaje del ADN completo. Los aprendizajes no cuentan: llegan después. */
export function completo(c: Cerebro): number {
  const todos = BLOQUES_ADN.map((b) => estadoBloque(c, b));
  const total = todos.reduce((n, x) => n + x.total, 0);
  const faltan = todos.reduce((n, x) => n + x.faltan.length, 0);
  return Math.round(((total - faltan) / total) * 100);
}

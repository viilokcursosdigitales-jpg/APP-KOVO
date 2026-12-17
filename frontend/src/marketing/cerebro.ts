/** Secciones del Cerebro de marketing: qué campos tiene cada una y cómo se calcula lo completo. */
export type Cerebro = {
  empresa: { dueno: string; que_hace: string; meta: string; historia: string; tiempo: string };
  marca: { colores: string[]; tono: string; si_decimos: string; nunca_decimos: string; pilares: string };
  ofertas: { nombre: string; descripcion: string; precio: string }[];
  avatares: { nombre: string; descripcion: string }[];
  aprendizajes: { tema: string; texto: string }[];
};

export type SeccionId = keyof Cerebro;
type Campo = { key: string; label: string; ayuda: string; largo?: boolean };
type Seccion = { titulo: string; vacio: string; campos: Campo[] } & ({ kind: 'campos' } | { kind: 'lista'; uno: string });

export const SECCIONES: Record<SeccionId, Seccion> = {
  empresa: {
    kind: 'campos',
    titulo: 'Empresa',
    vacio: 'Quién eres, qué haces y a dónde quieres llegar.',
    campos: [
      { key: 'dueno', label: 'Dueño', ayuda: 'Tu nombre' },
      { key: 'que_hace', label: 'Qué hace', ayuda: 'En una o dos frases', largo: true },
      { key: 'meta', label: 'Meta', ayuda: 'Cuánto quieres ganar o vender al mes' },
      { key: 'historia', label: 'Historia', ayuda: 'Cómo empezaste. Solo cosas reales', largo: true },
      { key: 'tiempo', label: 'Tu tiempo', ayuda: 'Cuántas horas a la semana le puedes dar al marketing' },
    ],
  },
  marca: {
    kind: 'campos',
    titulo: 'Marca',
    vacio: 'Tus colores, cómo habla la marca y qué no debe decir nunca.',
    campos: [
      { key: 'tono', label: 'Cómo habla', ayuda: 'De tú o de usted, serio o cercano…', largo: true },
      { key: 'si_decimos', label: 'Sí decimos', ayuda: 'Palabras que usas siempre', largo: true },
      { key: 'nunca_decimos', label: 'Nunca decimos', ayuda: 'Palabras o promesas prohibidas', largo: true },
      { key: 'pilares', label: 'Pilares', ayuda: 'Los temas de los que habla tu contenido', largo: true },
    ],
  },
  ofertas: {
    kind: 'lista',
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
    kind: 'lista',
    uno: 'avatar',
    titulo: 'Avatares',
    vacio: 'A quién le vendes. Uno por cada tipo de cliente.',
    campos: [
      { key: 'nombre', label: 'Nombre corto', ayuda: 'Importadores con bodega' },
      { key: 'descripcion', label: 'Quién es, qué le duele y qué quiere', ayuda: 'Vende bien en persona y en digital está en cero…', largo: true },
    ],
  },
  aprendizajes: {
    kind: 'lista',
    uno: 'aprendizaje',
    titulo: 'Lo que ya aprendimos',
    vacio: 'Qué gancho funcionó, qué objetan los clientes, qué ya se descartó. Se va llenando con cada prueba.',
    campos: [
      { key: 'tema', label: 'Tema', ayuda: 'Gancho, formato, objeción, descartado…' },
      { key: 'texto', label: 'Qué aprendimos', ayuda: 'Y con qué evidencia', largo: true },
    ],
  },
};

/** Porcentaje de lo que hay que llenar antes de la primera prueba. Los aprendizajes no cuentan: llegan después. */
export function completo(c: Cerebro): number {
  const puntos = [
    c.empresa.dueno,
    c.empresa.que_hace,
    c.empresa.meta,
    c.empresa.historia,
    c.empresa.tiempo,
    c.marca.colores.length,
    c.marca.tono,
    c.marca.si_decimos,
    c.marca.nunca_decimos,
    c.marca.pilares,
    c.ofertas.length,
    c.avatares.length,
  ];
  return Math.round((puntos.filter(Boolean).length / puntos.length) * 100);
}

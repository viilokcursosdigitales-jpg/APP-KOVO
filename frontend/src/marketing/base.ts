/** «Recomiéndame todo»: los puntos, que se aprueban por bloques y en orden, y qué se le pide a Claude en cada momento. */
export type PuntoId =
  | 'segmento' | 'avatares' | 'sofisticacion'
  | 'enemigos' | 'mecanismo' | 'diferenciador'
  | 'oferta' | 'objeciones' | 'mensaje' | 'angulos'
  | 'funnel' | 'estrategia' | 'prueba';
/** De dónde sale una propuesta, de lo más firme a lo más flojo. `persona` lo pone KOVO cuando ella escribe el texto. */
export type Evidencia = 'propia' | 'cliente' | 'competencia' | 'hipotesis' | 'persona';
export const EVIDENCIA: Record<Evidencia, { texto: string; tono: 'good' | 'info' | 'warn' | 'neutral' }> = {
  propia: { texto: 'Datos propios', tono: 'good' },
  cliente: { texto: 'Lo dicen tus clientes', tono: 'good' },
  competencia: { texto: 'Lo hace la competencia', tono: 'info' },
  hipotesis: { texto: 'Hipótesis: falta comprobar', tono: 'warn' },
  persona: { texto: 'Lo escribiste tú', tono: 'neutral' },
};
export type AnuncioRevisado = { anunciante: string; enlace: string; dias_activo: number | null; copias: number; escalando: boolean; angulo: string; oferta: string };
export type Punto = { texto: string; porque: string; evidencia?: Evidencia; validar?: string; estado: 'propuesto' | 'aprobado' | 'otra' | 'revisar'; nota: string; rev: number };
export type Base = {
  idea: { que_vendo: string; pais: string; ya_vendido: string; enlaces: string } | null;
  investigacion: { resumen: string; competencia: string; anuncios: string; ganadores?: string; anuncios_revisados?: AnuncioRevisado[]; dolores: string; fuentes: string[] } | null;
  puntos: Partial<Record<PuntoId, Punto>>;
  listo: boolean;
  claude: boolean;
};

type PuntoDef = { id: PuntoId; titulo: string; que: string };
export type Bloque = { id: string; titulo: string; color: string; puntos: PuntoDef[] };

export const BLOQUES: Bloque[] = [
  {
    id: 'mercado',
    titulo: 'Tu mercado',
    color: '#2f6fe4',
    puntos: [
      { id: 'segmento', titulo: 'Segmento', que: 'A qué tipo de negocio o de persona le vas a vender.' },
      { id: 'avatares', titulo: 'Avatar o avatares', que: 'Quién es, qué le duele y qué quiere.' },
      { id: 'sofisticacion', titulo: 'Nivel de sofisticación del mercado', que: 'Cuánto ha oído ya tu cliente estas promesas y, por eso, cómo hay que hablarle.' },
    ],
  },
  {
    id: 'posicion',
    titulo: 'Tu posición',
    color: '#7c4ddb',
    puntos: [
      { id: 'enemigos', titulo: 'Enemigos', que: 'Contra qué se para tu marca: la creencia o la forma vieja que le cuesta plata a tu cliente.' },
      { id: 'mecanismo', titulo: 'Mecanismo único', que: 'Cómo logras el resultado: tu método, con nombre y pasos.' },
      { id: 'diferenciador', titulo: 'Diferenciador', que: 'Por qué te eligen a ti y no a la competencia.' },
    ],
  },
  {
    id: 'venta',
    titulo: 'Tu venta',
    color: '#e08a14',
    puntos: [
      { id: 'oferta', titulo: 'Promesa de valor y oferta', que: 'Qué le prometes, qué incluye y a qué precio.' },
      { id: 'objeciones', titulo: 'Objeciones y pruebas', que: 'Por qué no te compraría y con qué le respondes: garantía, demostración o caso real.' },
      { id: 'mensaje', titulo: 'Mensaje', que: 'La idea central que se va a repetir en todo.' },
      { id: 'angulos', titulo: 'Ángulos de venta', que: 'De 3 a 5 formas de entrarle al cliente, cada una con su gancho.' },
    ],
  },
  {
    id: 'plan',
    titulo: 'Tu plan',
    color: '#1f9d55',
    puntos: [
      { id: 'funnel', titulo: 'Funnel de venta', que: 'Por dónde entra la persona, qué ve después, cómo se cierra y cómo se le hace seguimiento.' },
      { id: 'estrategia', titulo: 'Estrategia con números', que: 'Cuándo orgánico, cuándo anuncios, cuánto puedes pagar por un cliente y cuántas ventas necesitas para tu meta.' },
      { id: 'prueba', titulo: 'Primera prueba', que: 'Un avatar, una oferta y un mensaje para probar 2 o 3 semanas. Lo demás queda en fila.' },
    ],
  },
];

export const PUNTOS: PuntoDef[] = BLOQUES.flatMap((b) => b.puntos);

/** Un bloque está abierto cuando todos los puntos de los bloques anteriores están aprobados. */
export function abierto(b: Pick<Base, 'puntos'>, bloqueId: string): boolean {
  const i = BLOQUES.findIndex((x) => x.id === bloqueId);
  return BLOQUES.slice(0, i).every((x) => x.puntos.every((p) => b.puntos[p.id]?.estado === 'aprobado'));
}

export const aprobados = (b: Pick<Base, 'puntos'>) => BLOQUES.filter((x) => x.puntos.every((p) => b.puntos[p.id]?.estado === 'aprobado')).length;

/** La frase para pegar en Claude, o null si ahora le toca a la persona. */
export function fraseParaClaude(b: Pick<Base, 'idea' | 'investigacion' | 'puntos'>): string | null {
  if (!b.idea) return null;
  if (!b.investigacion || PUNTOS.some((p) => !b.puntos[p.id])) {
    return 'Recomiéndame todo para lo que quiero vender. Lee mi idea en KOVO con kovo_base, investiga mi mercado en la web y déjame en KOVO la investigación con sus fuentes incluidos los ángulos y ofertas ganadoras de la competencia, y los 13 puntos propuestos, con kovo_proponer_base. No crees nada más hasta que yo apruebe la base.';
  }
  const pedidos = PUNTOS.filter((p) => b.puntos[p.id]?.estado === 'otra').map((p) => p.titulo);
  if (pedidos.length) {
    return `Te pedí otra propuesta en KOVO para: ${pedidos.join(', ')}. Lee kovo_base (ahí están mis notas) y mándame la nueva con kovo_proponer_base, sin tocar lo que ya aprobé.`;
  }
  return null;
}

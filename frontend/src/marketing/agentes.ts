/** Sistema agéntico: tipos y textos de la pantalla. Las reglas (activar, horarios) las valida el servidor. */
export type Horario = { dias: number[]; desde: string; hasta: string };

export type Agente = {
  id: number;
  slug: string;
  avatar: string;
  nombre: string;
  descripcion: string;
  tecnico: boolean;
  activo: boolean;
  trabajando: boolean;
  autonomia: 'propone' | 'publica_aprobado' | 'solo_reglas' | 'nivel_1';
  horario: Horario;
  cerebro: Partial<Record<BloqueId, string>> & { lecciones?: string[] };
  bloques: number;
  bloques_total: number;
  falta: string[];
  responsable: string | null;
  responsable_id: number | null;
};

export type ErrorAgente = { id: number; agente_id: number; agente: string; que_paso: string; leccion: string; guardada_en: string; estado: 'abierto' | 'corregido'; created_at: string };
export type EstadoTarea = 'sin' | 'run' | 'apr' | 'fin';
export type TipoPaso = 'tu' | 'auto' | 'agente' | 'entregable';
export type Paso = { id: string; tipo: TipoPaso; slug?: string; texto: string; tareas: string[]; despues: string[]; x?: number; y?: number };
export type Tarea = { id: number; agente_id: number | null; agente: string; slug: string; tipo: TipoPaso; espera: number[]; titulo: string; detalle: string; objetivo: string; estado: EstadoTarea; progreso: number; nota: string; updated_at: string };
export type Flujo = { id: number; nombre: string; carpeta: string; pasos: Paso[]; veces: number; ultima_vez: string | null };
export type Receta = { id: string; carpeta: string; nombre: string; descripcion: string; pasos: Paso[] };
export type Carpeta = { id: string; nombre: string; descripcion: string; propia: boolean; flujos: number };
export type Objetivo = { id: string; area: string; nombre: string; descripcion: string; pasos: { slug: string; texto: string }[] };
export type Hallazgo = { titulo: string; que_paso?: string; por_que?: string; que_hizo?: string; para_que_no_se_repita?: string; estado?: string };
export type Informe = { id: number; fecha: string; semaforo: 'verde' | 'amarillo' | 'rojo'; hallazgos: Hallazgo[] };
export type Movimiento = { id: number; accion: string; detalle: string; persona: string | null; agente: string | null; created_at: string };

export type Datos = {
  pausado: boolean;
  regla_fija: string;
  agentes: Agente[];
  errores: ErrorAgente[];
  tareas: Tarea[];
  objetivos: Objetivo[];
  historial: Movimiento[];
  informe: Informe | null;
  responsables: { id: number; name: string }[];
  flujos: Flujo[];
  recetas: Receta[];
  carpetas: Carpeta[];
  carpetas_ocultas?: number;
};

export type BloqueId = 'rol' | 'reglas' | 'conocimiento' | 'herramientas' | 'ejemplos';

export const BLOQUES: { id: BloqueId; label: string; ayuda: string }[] = [
  { id: 'rol', label: 'Rol', ayuda: 'Quién es y qué trabajo tiene' },
  { id: 'reglas', label: 'Reglas', ayuda: 'Qué sí hace, qué nunca hace y cuándo pasa a una persona' },
  { id: 'conocimiento', label: 'Conocimiento', ayuda: 'Lo que debe saber: productos, precios reales, preguntas frecuentes' },
  { id: 'herramientas', label: 'Herramientas', ayuda: 'Qué puede usar: WhatsApp, Meta Ads, tu Cerebro…' },
  { id: 'ejemplos', label: 'Ejemplos', ayuda: 'Dos o tres respuestas o piezas reales que estén bien hechas' },
];

export const AUTONOMIAS: { id: Exclude<Agente['autonomia'], 'nivel_1'>; label: string }[] = [
  { id: 'propone', label: 'Solo propone' },
  { id: 'publica_aprobado', label: 'Publica lo aprobado' },
  { id: 'solo_reglas', label: 'Actúa solo con reglas' },
];

export const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** «Lun a vie · 8:00 a 18:00», «Todos los días · 7:00 a 22:00» o «Lun, mié · 7:00 a 8:00». */
export function textoHorario(h: Horario | undefined): string {
  if (!h || !h.dias || !h.dias.length) return 'Sin horario';
  const dias = [...h.dias].sort((a, b) => a - b);
  const hora = (t: string) => t.replace(/^0/, '');
  let cuando: string;
  if (dias.length === 7) cuando = 'Todos los días';
  else if (dias.length > 1 && dias.every((d, i) => i === 0 || d === dias[i - 1] + 1)) cuando = `${DIAS[dias[0] - 1]} a ${DIAS[dias[dias.length - 1] - 1].toLowerCase()}`;
  else cuando = dias.map((d, i) => (i ? DIAS[d - 1].toLowerCase() : DIAS[d - 1])).join(', ');
  return `${cuando} · ${hora(h.desde)} a ${hora(h.hasta)}`;
}

export const COLUMNAS: { id: EstadoTarea; titulo: string; vacio: string; color: string }[] = [
  { id: 'sin', titulo: 'Sin iniciar', vacio: 'Nada pendiente de empezar.', color: '#878787' },
  { id: 'run', titulo: 'En ejecución', vacio: 'Nada en marcha ahora.', color: '#1d5bd8' },
  { id: 'apr', titulo: 'Esperando tu aprobación', vacio: 'Nada espera tu respuesta.', color: '#BA7517' },
  { id: 'fin', titulo: 'Terminado', vacio: 'Aún no hay nada terminado.', color: '#1D9E75' },
];

/** Ayudas para llenar cada bloque del cerebro: la pregunta en palabras normales y frases que se insertan con un clic. */
export const AYUDA_BLOQUE: Record<BloqueId, { nombre: string; pregunta: string; sugerencias: string[] }> = {
  rol: { nombre: 'Quién es', pregunta: '¿Qué trabajo tiene este agente?', sugerencias: ['Atiende y vende', 'Solo responde dudas', 'Escribe contenido'] },
  reglas: { nombre: 'Qué nunca hace', pregunta: '¿Qué sí puede hacer y qué nunca?', sugerencias: ['Nunca promete descuentos', 'Pasa a una persona si hay una queja', 'No gasta sin aprobación'] },
  conocimiento: { nombre: 'Qué sabe', pregunta: '¿Qué debe saber para responder bien? Productos, precios reales, envíos.', sugerencias: ['Lista de productos y precios', 'Tiempos y costos de envío', 'Preguntas frecuentes'] },
  herramientas: { nombre: 'Qué puede usar', pregunta: '¿Con qué herramientas trabaja?', sugerencias: ['WhatsApp', 'Pedidos', 'Mi Cerebro de marketing'] },
  ejemplos: { nombre: 'Cómo responde bien', pregunta: 'Pega 2 o 3 respuestas o piezas tuyas que te gusten.', sugerencias: [] },
};

export const porEstado = (tareas: Tarea[], estado: EstadoTarea) => tareas.filter((t) => t.estado === estado);

export const abiertos = (errores: ErrorAgente[]) => errores.filter((e) => e.estado === 'abierto').length;

export const AREAS: { id: string; label: string }[] = [
  { id: 'todas', label: 'Todas' },
  { id: 'contenido', label: 'Contenido' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'anuncios', label: 'Anuncios' },
  { id: 'estrategia', label: 'Estrategia' },
];

/** Filtra el catálogo por área; «todas» devuelve todo. */
export function porArea<T extends { area: string }>(items: T[], area: string): T[] {
  return area === 'todas' ? items : items.filter((i) => i.area === area);
}

export const AGENTES_API = '/api/agentes';

export const TIPOS_PASO: { id: TipoPaso; label: string }[] = [
  { id: 'agente', label: 'Agente' },
  { id: 'tu', label: 'Tú' },
  { id: 'auto', label: 'Automático (por ahora lo marcas tú)' },
  { id: 'entregable', label: 'Entregable' },
];

export const MAX_PASOS = 20;

export const NODO_W = 176;
export const NODO_H = 84;

/** Pone en el lienzo los pasos que aún no tienen posición: una fila por nivel, centradas. */
export function autoPosicion(pasos: Paso[]): Paso[] {
  const filas = niveles(pasos);
  const ancho = Math.max(1, ...filas.map((f) => f.length));
  const pos: Record<string, { x: number; y: number }> = {};
  filas.forEach((fila, i) => {
    const desplazar = ((ancho - fila.length) * (NODO_W + 24)) / 2;
    fila.forEach((p, j) => {
      pos[p.id] = { x: Math.round(16 + desplazar + j * (NODO_W + 24)), y: 20 + i * (NODO_H + 56) };
    });
  });
  return pasos.map((p) => (p.x === undefined || p.y === undefined ? { ...p, ...pos[p.id] } : p));
}

/** ¿Se puede llegar de «desde» a «hasta» siguiendo las flechas? Sirve para no crear vueltas. */
export function alcanza(pasos: Paso[], desde: string, hasta: string): boolean {
  const vistos = new Set<string>();
  const pila = [desde];
  while (pila.length) {
    const id = pila.pop() as string;
    if (id === hasta) return true;
    if (vistos.has(id)) continue;
    vistos.add(id);
    for (const p of pasos) if (p.despues.includes(id)) pila.push(p.id);
  }
  return false;
}

/** Palabras sin acentos y sin mayúsculas, para comparar lo que la persona dice con nombres de flujos. */
const palabras = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 3);

/** Los elementos cuyo nombre o descripción comparten más palabras con lo que dijo la persona. */
export function coincidencias<T extends { nombre: string; descripcion?: string }>(frase: string, lista: T[], max = 2): T[] {
  const buscadas = new Set(palabras(frase));
  return lista
    .map((x) => ({ x, n: palabras(`${x.nombre} ${x.descripcion || ''}`).filter((w) => buscadas.has(w)).length }))
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((r) => r.x);
}

/** Agrupa los pasos por nivel: los de un mismo nivel pueden correr a la vez; cada uno espera a los de niveles anteriores. */
export function niveles(pasos: Paso[]): Paso[][] {
  const nivel: Record<string, number> = {};
  const filas: Paso[][] = [];
  for (const p of pasos) {
    const n = p.despues.length ? Math.max(...p.despues.map((d) => (nivel[d] ?? -1))) + 1 : 0;
    nivel[p.id] = n;
    (filas[n] = filas[n] || []).push(p);
  }
  return filas.filter(Boolean);
}

/** Id para un paso nuevo: p1, p2… sin repetir. */
export const idNuevo = (pasos: Paso[]) => `p${Math.max(0, ...pasos.map((p) => Number(p.id.slice(1)) || 0)) + 1}`;

/** Lo que espera una respuesta de la persona: lo que un agente dejó para aprobar y los pasos que le tocan a ella. */
export const teEsperan = (tareas: Tarea[]) => tareas.filter((t) => t.estado === 'apr' || (t.estado === 'run' && t.tipo !== 'agente'));

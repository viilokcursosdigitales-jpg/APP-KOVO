import { dayOf, inRange, round2, type Range, type WhopMembership, type WhopPayment } from './whopShared';

/**
 * Cómo se leen los pagos de Whop según el modelo de negocio:
 *  - Servicios: cada proyecto se cobra con un anticipo y un pago final.
 *  - Coaching y cursos: cada pago es una venta (curso, programa o mentoría) y cada cliente, un alumno.
 */

/** Pago con su cliente y producto ya resueltos (del pago o de su membresía). */
export type Sale = WhopPayment & {
  customer: string;
  customerEmail: string | null;
  customerKey: string;
  productName: string;
  recurring: boolean;
};

export function enrichPayments(payments: WhopPayment[], memberships: WhopMembership[]): Sale[] {
  const byId = new Map(memberships.map((m) => [m.id, m]));
  return payments.map((p) => {
    const m = p.membership_id ? byId.get(p.membership_id) : undefined;
    const customer = p.name || m?.customer_name || p.email || m?.customer_email || 'Cliente de Whop';
    const customerEmail = p.email || m?.customer_email || null;
    return {
      ...p,
      customer,
      customerEmail,
      customerKey: String(p.user_id || customerEmail || customer || p.membership_id || p.id).toLowerCase(),
      productName: p.product || m?.product || p.plan_title || 'Sin producto',
      recurring: Boolean(m?.period_days),
    };
  });
}

const isPaid = (s: Sale) => s.status === 'paid' && (s.amount || 0) > 0;

/* ---------- Servicios: anticipo y pago final ---------- */

export type PayKind = 'anticipo' | 'final' | 'completo' | 'cuota';
export const PAY_KIND_LABEL: Record<PayKind, string> = {
  anticipo: 'Anticipo',
  final: 'Pago final',
  completo: 'Pago completo',
  cuota: 'Pago intermedio',
};

const RX_ANTICIPO = /anticipo|adelanto|abono|reserva|separaci[oó]n|dep[oó]sito|deposit/i;
const RX_FINAL = /pago final|\bfinal\b|saldo|liquidaci[oó]n|restante|balance/i;
const RX_COMPLETO = /completo|pago total|\btotal\b|pago [uú]nico|contado/i;
const RX_STRIP = new RegExp(`${RX_ANTICIPO.source}|${RX_FINAL.source}|${RX_COMPLETO.source}`, 'gi');

/** Tipo de pago fijado por el usuario para un producto y plan: clave «producto|plan» → tipo. */
export type PayRules = Record<string, 'anticipo' | 'final' | 'completo'>;
export const ruleKey = (product: string, plan: string | null | undefined) => `${product.trim()}|${(plan || '').trim()}`;

/** Tipo de pago: primero lo que fijó el usuario; si no, el nombre del producto o del plan en Whop (null si no lo dice). */
function kindByName(s: Sale, rules?: PayRules): PayKind | null {
  const fixed = rules?.[ruleKey(s.productName, s.plan_title)];
  if (fixed) return fixed;
  const text = `${s.productName} ${s.plan_title || ''}`;
  if (RX_ANTICIPO.test(text)) return 'anticipo';
  if (RX_FINAL.test(text)) return 'final';
  if (RX_COMPLETO.test(text)) return 'completo';
  return null;
}

/** Nombre del proyecto sin las palabras "anticipo", "pago final"… para juntar ambos pagos. */
function baseName(name: string) {
  const out = name.replace(RX_STRIP, ' ').replace(/[-–—|:()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  return out || name;
}

export type ProjectPayment = Sale & { kind: PayKind };
export type Project = {
  key: string;
  customer: string;
  customerEmail: string | null;
  name: string;
  payments: ProjectPayment[];
  failed: Sale[];
  paid: number;
  anticipo: ProjectPayment | null;
  final: ProjectPayment | null;
  startedAt: string | null;
  closedAt: string | null;
  status: 'pagado' | 'esperando' | 'fallido';
};

/**
 * Agrupa los pagos en proyectos (mismo cliente + mismo servicio). El primer pago es el anticipo y el
 * último el pago final; si el producto o el plan de Whop se llaman "Anticipo" / "Pago final" / "Pago
 * completo", manda el nombre; lo que el usuario fije por producto y plan manda sobre todo.
 */
export function buildProjects(sales: Sale[], rules?: PayRules): Project[] {
  const groups = new Map<string, Sale[]>();
  for (const s of sales) {
    // Las mensualidades (pagos recurrentes de una membresía) no son proyectos.
    if (s.recurring || !(isPaid(s) || s.status === 'failed')) continue;
    const key = `${s.customerKey}|${baseName(s.productName).toLowerCase()}`;
    const list = groups.get(key) || [];
    list.push(s);
    groups.set(key, list);
  }

  const projects: Project[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    let cur: Project | null = null;
    let n = 0;
    const open = (s: Sale): Project => {
      n += 1;
      const p: Project = {
        key: `${key}#${n}`,
        customer: s.customer,
        customerEmail: s.customerEmail,
        name: baseName(s.productName),
        payments: [],
        failed: [],
        paid: 0,
        anticipo: null,
        final: null,
        startedAt: null,
        closedAt: null,
        status: 'esperando',
      };
      projects.push(p);
      return p;
    };
    for (const s of list) {
      if (s.status === 'failed') {
        if (!cur) cur = open(s);
        cur.failed.push(s);
        continue;
      }
      const named = kindByName(s, rules);
      let p: Project = cur ?? open(s);
      // Proyecto ya cerrado, o un anticipo / pago completo nuevo: abre otro proyecto (cliente que repite).
      if (p.payments.length && (p.final || named === 'anticipo' || named === 'completo')) p = open(s);
      cur = p;
      const kind: PayKind = named ?? (p.payments.length === 0 ? 'anticipo' : 'final');
      const pay: ProjectPayment = { ...s, kind };
      p.payments.push(pay);
      p.paid = round2(p.paid + (s.amount || 0));
      if (!p.startedAt) p.startedAt = s.created_at;
      if (kind === 'anticipo' && !p.anticipo) p.anticipo = pay;
      if (kind === 'final' || kind === 'completo') {
        p.final = pay;
        p.closedAt = s.created_at;
      }
    }
  }

  for (const p of projects) {
    // Pagos de más (3 o más sin nombre): los del medio son intermedios.
    const finals = p.payments.filter((x) => x.kind === 'final');
    for (const f of finals.slice(0, -1)) f.kind = 'cuota';
    const lastPaid = p.payments[p.payments.length - 1]?.created_at || '';
    const lastFailed = p.failed[p.failed.length - 1]?.created_at || '';
    p.status = p.final ? 'pagado' : lastFailed > lastPaid ? 'fallido' : 'esperando';
  }
  return projects.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

export type ServiceMetric = 'cobrado' | 'anticipos' | 'finales' | 'nuevos' | 'cerrados' | 'fallidos';

export function serviceTotals(projects: Project[], sales: Sale[], r: Range) {
  const pays = projects.flatMap((p) => p.payments).filter((x) => inRange(x.created_at, r));
  const sum = (xs: ProjectPayment[]) => round2(xs.reduce((s, x) => s + (x.amount || 0), 0));
  const ant = pays.filter((x) => x.kind === 'anticipo');
  const fin = pays.filter((x) => x.kind === 'final' || x.kind === 'completo');
  return {
    cobrado: sum(pays),
    pagos: pays.length,
    anticipos: sum(ant),
    anticiposN: ant.length,
    finales: sum(fin),
    finalesN: fin.length,
    nuevos: projects.filter((p) => inRange(p.startedAt, r)).length,
    cerrados: projects.filter((p) => inRange(p.closedAt, r)).length,
    fallidos: sales.filter((s) => s.status === 'failed' && inRange(s.created_at, r)).length,
  };
}

/* ---------- Coaching y cursos: ventas y alumnos ---------- */

export type CourseMetric = 'ingresos' | 'ventas' | 'alumnos' | 'ticket' | 'reembolsos' | 'fallidos';

/** Día de la primera compra de cada alumno (para contar alumnos nuevos). */
export function firstPurchaseByCustomer(sales: Sale[]) {
  const first = new Map<string, string>();
  for (const s of sales) {
    if (!isPaid(s)) continue;
    const d = dayOf(s.created_at);
    if (!d) continue;
    const prev = first.get(s.customerKey);
    if (!prev || d < prev) first.set(s.customerKey, d);
  }
  return first;
}

export function courseTotals(sales: Sale[], first: Map<string, string>, r: Range) {
  const paid = sales.filter((s) => isPaid(s) && inRange(s.created_at, r));
  const refunded = sales.filter((s) => s.status === 'refunded' && inRange(s.created_at, r));
  const ingresos = round2(paid.reduce((s, x) => s + (x.amount || 0), 0));
  let alumnos = 0;
  for (const d of first.values()) if (d >= r.from && d <= r.to) alumnos += 1;
  return {
    ingresos,
    ventas: paid.length,
    alumnos,
    ticket: paid.length ? round2(ingresos / paid.length) : 0,
    reembolsos: refunded.length,
    reembolsado: round2(refunded.reduce((s, x) => s + (x.refunded_amount || x.amount || 0), 0)),
    fallidos: sales.filter((s) => s.status === 'failed' && inRange(s.created_at, r)).length,
  };
}

export { isPaid };

/** Qué deduce KOVO solo de un producto y plan sin regla: por el nombre, o null si hay que mirar el orden. */
export function autoKind(product: string, plan: string | null | undefined): PayKind | null {
  const text = `${product} ${plan || ''}`;
  if (RX_ANTICIPO.test(text)) return 'anticipo';
  if (RX_FINAL.test(text)) return 'final';
  if (RX_COMPLETO.test(text)) return 'completo';
  return null;
}

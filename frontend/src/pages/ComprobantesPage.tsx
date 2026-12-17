import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { apiFetch } from '../auth/api';
import { CreativeHeader } from '../design-system/CreativeHeader';

type Customer = {
  id: number;
  company: string;
  name: string;
  email: string;
  plan: string;
  membership_id: string;
  active: boolean;
  state: 'completa' | 'sin_conectar' | 'sin_ingresos' | 'propia';
  created_at: string | null;
  terms_accepted_at: string | null;
  terms_version: string | null;
  terms_ip: string | null;
  activated_at: string | null;
  access_email_sent_at: string | null;
  last_payment_at: string | null;
  reminder_sent_at: string | null;
  integrations: string[];
  sessions: number;
  active_days: number;
  first_seen_at: string | null;
  last_seen_at: string | null;
  first_ip: string | null;
};

const ADMIN_EMAIL = 'cavimo25@gmail.com';

const STATES = {
  completa: { label: 'Prueba completa', color: '#22a55b', bg: '#dcfce7', ink: '#15803d' },
  sin_conectar: { label: 'Entra, pero no ha conectado', color: '#8b5cf6', bg: '#ede9fe', ink: '#6d28d9' },
  sin_ingresos: { label: 'Sin ingresos registrados', color: '#f59e0b', bg: '#fef3c7', ink: '#a16207' },
  propia: { label: 'Cuenta tuya', color: '#94a3b8', bg: '#f1f5f9', ink: '#475569' },
};

const date = (iso: string | null, time = false) =>
  iso
    ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', ...(time ? { timeStyle: 'short' as const } : {}), timeZone: 'America/Bogota' }).format(new Date(iso))
    : null;

async function downloadProof(c: Customer) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const none = 'Sin registro';
  doc.setFillColor(8, 17, 52);
  doc.roundedRect(15, 14, 180, 26, 3, 3, 'F');
  doc.setFillColor(34, 211, 238);
  doc.rect(15, 39, 180, 1.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('KOVO', 22, 24);
  doc.setFontSize(16);
  doc.text('Comprobante de acceso al servicio', 22, 33);
  let y = 52;
  const section = (title: string, rows: [string, string | null][]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(29, 91, 216);
    doc.text(title, 15, y);
    y += 3;
    doc.setFontSize(9.5);
    for (const [label, value] of rows) {
      doc.setFont('helvetica', 'normal');
      const lines = doc.splitTextToSize(value || none, 102) as string[];
      const h = Math.max(8, lines.length * 4.4 + 3.6);
      doc.setDrawColor(227, 232, 242);
      doc.setFillColor(244, 247, 253);
      doc.rect(15, y, 72, h, 'FD');
      doc.rect(87, y, 108, h, 'S');
      doc.setTextColor(89, 99, 126);
      doc.text(label, 18, y + 5.3);
      doc.setTextColor(16, 23, 46);
      doc.text(lines, 90, y + 5.3);
      y += h;
    }
    y += 9;
  };
  section('CLIENTE', [
    ['Empresa', c.company],
    ['Titular de la cuenta', c.name],
    ['Correo', c.email],
    ['Cuenta creada', date(c.created_at, true)],
  ]);
  section('SUSCRIPCIÓN', [
    ['Plan', c.plan],
    ['ID de la suscripción en Whop', c.membership_id],
    ['Último pago registrado', date(c.last_payment_at, true)],
    ['Estado hoy', c.active ? 'Activa' : 'No activa'],
  ]);
  section('ENTREGA', [
    ['Términos aceptados', c.terms_accepted_at ? `${date(c.terms_accepted_at, true)} · versión ${c.terms_version}${c.terms_ip ? ` · IP ${c.terms_ip}` : ''}` : null],
    ['Acceso activado', date(c.activated_at, true)],
    ['Correo de acceso activo', c.access_email_sent_at ? `Enviado ${date(c.access_email_sent_at, true)}` : null],
    ['Primer ingreso registrado', c.first_seen_at ? `${date(c.first_seen_at, true)}${c.first_ip ? ` · IP ${c.first_ip}` : ''}` : null],
  ]);
  section('USO DE LA PLATAFORMA', [
    ['Integraciones conectadas hoy', c.integrations.length ? c.integrations.join(', ') : 'Ninguna'],
    ['Días con actividad (últimos 30)', String(c.active_days)],
    ['Sesiones registradas', String(c.sessions)],
    ['Último ingreso registrado', date(c.last_seen_at, true)],
  ]);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(122, 132, 157);
  doc.text(
    doc.splitTextToSize(
      `Generado el ${date(new Date().toISOString(), true)} (hora de Colombia) a partir de los registros de KOVO. «Sin registro» indica un dato que KOVO no tiene, por ejemplo por ser anterior a la fecha en que empezó a registrarse. No incluye datos de los compradores del cliente.`,
      180,
    ),
    15,
    y,
  );
  const slug = c.company.normalize('NFD').replace(/[^\w ]/g, '').trim() || 'cliente';
  doc.save(`Comprobante de acceso KOVO - ${slug}.pdf`);
}

const btn = { border: '1.5px solid #1d5bd8', borderRadius: 10, padding: '9px 14px', fontWeight: 600, fontSize: 13, cursor: 'pointer' } as const;

export default function ComprobantesPage() {
  const { user } = useAuth();
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState<number | null>(null);
  const allowed = String(user?.email || '').trim().toLowerCase() === ADMIN_EMAIL;

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    apiFetch('/api/admin/comprobantes')
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || 'No se pudieron leer los comprobantes.');
        if (alive) setCustomers(j.customers || []);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'No se pudieron leer los comprobantes.'));
    return () => {
      alive = false;
    };
  }, [allowed]);

  if (user && !allowed) return <Navigate to="/inicio" replace />;

  async function remind(c: Customer) {
    if (!window.confirm(`Se le enviará un correo a ${c.email} preguntándole si necesita ayuda para empezar. ¿Lo envío?`)) return;
    setSending(c.id);
    setNotice('');
    try {
      const r = await apiFetch(`/api/admin/comprobantes/${c.id}/recordatorio`, { method: 'POST' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || 'No se pudo enviar.');
      setNotice(`Recordatorio enviado a ${c.email}.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'No se pudo enviar.');
    } finally {
      setSending(null);
    }
  }

  const list = customers || [];
  const real = list.filter((c) => c.state !== 'propia');
  const complete = real.filter((c) => c.state === 'completa').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <CreativeHeader
        kicker="KOVO admin"
        line1="Comprobantes"
        line2="de acceso"
        sub="La prueba de que cada cliente recibió KOVO, lista para tu pasarela."
        chips={
          customers
            ? [
                { n: real.filter((c) => c.active).length, label: 'clientes activos' },
                { n: complete, label: 'con prueba completa' },
                { n: real.length - complete, label: 'por revisar' },
              ]
            : undefined
        }
      />
      {error ? <p role="alert" style={{ color: '#b91c1c', margin: 0 }}>{error}</p> : null}
      {notice ? <p role="status" style={{ color: '#1d5bd8', margin: 0 }}>{notice}</p> : null}
      {!customers && !error ? <p style={{ color: '#64748b' }}>Cargando…</p> : null}
      {customers && !list.length ? <p style={{ color: '#64748b' }}>Todavía no hay empresas con suscripción en Whop.</p> : null}
      {list.map((c) => {
        const s = STATES[c.state];
        const steps: [boolean, string, string][] = [
          [Boolean(c.activated_at), 'Pagó y se activó', date(c.activated_at) || 'Sin registro'],
          [Boolean(c.terms_accepted_at), 'Aceptó términos', date(c.terms_accepted_at) || 'Sin registro'],
          [Boolean(c.access_email_sent_at), 'Correo de acceso', date(c.access_email_sent_at) || 'Sin registro'],
          [c.integrations.length > 0, 'Conectó', c.integrations.join(', ') || 'Pendiente'],
          [c.sessions > 0, 'Lo usa', c.sessions > 0 ? `${c.sessions} ${c.sessions === 1 ? 'sesión' : 'sesiones'}` : 'Sin ingresos'],
        ];
        return (
          <section key={c.id} style={{ background: '#fff', border: `1.5px solid ${s.color}`, borderLeftWidth: 6, borderRadius: 14, padding: '16px 18px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ width: 42, height: 42, borderRadius: 12, background: s.color, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700 }}>
                {c.company.slice(0, 2).toUpperCase()}
              </span>
              <div style={{ flex: 1, minWidth: 180 }}>
                <b style={{ display: 'block', fontSize: 15, color: '#10172e' }}>{c.company}</b>
                <span style={{ fontSize: 13, color: '#6b7590' }}>{c.email} · {c.plan}{c.active ? '' : ' · no activa'}</span>
              </div>
              <span style={{ borderRadius: 99, padding: '5px 11px', fontSize: 12, fontWeight: 600, background: s.bg, color: s.ink }}>{s.label}</span>
              {c.state === 'sin_ingresos' && c.active ? (
                <button type="button" disabled={sending === c.id} onClick={() => remind(c)} style={{ ...btn, background: '#fff', color: '#1d5bd8' }}>
                  {sending === c.id ? 'Enviando…' : 'Enviarle recordatorio'}
                </button>
              ) : null}
              {c.state !== 'propia' ? (
                <button type="button" onClick={() => downloadProof(c)} style={{ ...btn, background: '#1d5bd8', color: '#fff' }}>
                  Descargar comprobante
                </button>
              ) : null}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, marginTop: 14 }}>
              {steps.map(([done, label, detail]) => (
                <div key={label} style={{ background: '#f4f7fd', borderRadius: 10, padding: '9px 10px', fontSize: 12, color: '#6b7590' }}>
                  <b style={{ display: 'block', color: '#10172e', fontSize: 12.5 }}>{done ? '✓' : '○'} {label}</b>
                  {detail}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

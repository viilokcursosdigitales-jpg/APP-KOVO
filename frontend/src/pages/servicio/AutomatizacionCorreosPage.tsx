import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import { CreativeHeader } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { sendJson } from '../../fisico/data';

type Proveedor = 'brevo' | 'resend' | 'smtp';
type Regla = { id: string; status: string; plantilla: string; on: boolean };
type Plantilla = { id: string; nombre: string; asunto: string; cuerpo: string };
type Config = {
  proveedor: Proveedor;
  remitente_nombre: string;
  remitente_correo: string;
  responder_a: string;
  smtp: { host: string; port: number; secure: boolean; user: string };
  zona_horaria: string;
  modo: 'prueba' | 'real';
  correos_prueba: string[];
  reglas: Regla[];
  plantillas: Plantilla[];
};
type Fila = {
  id: number;
  evento: string;
  contacto: string | null;
  accion: string | null;
  resultado: 'ok' | 'omitido' | 'error';
  detalle: string | null;
  intentos: number;
  proximo_intento: string | null;
  puede_reintentar: boolean;
  created_at: string;
};
type Vista = {
  config: Config;
  tieneClave: boolean;
  webhookUrl: string;
  crm: { connected: boolean; statuses: { id: string; name: string }[]; fields: { name: string; label: string }[]; error: string };
  actividad: Fila[];
  ultimoAviso: { fecha: string; detalle: string } | null;
  erroresHoy: number;
};
type Previa = { de: string; para: string; contacto: string; asunto: string; html: string };

const TABS = ['Envío', 'Reglas', 'Plantillas', 'Actividad'] as const;
type Tab = (typeof TABS)[number];

const PROVEEDORES: { key: Proveedor; nombre: string; nota: string; clave: string; guia: string[] }[] = [
  {
    key: 'brevo',
    nombre: 'Brevo',
    nota: '300 correos/día gratis',
    clave: 'Clave de API de Brevo (empieza por xkeysib-)',
    guia: [
      'En Brevo, menú de tu cuenta → SMTP y API → pestaña «Claves de API» → Generar una nueva clave.',
      'Tu dominio tiene que estar verificado en Brevo → Remitentes, dominios e IP → Dominios (registros DKIM y DMARC en tu DNS).',
      'El correo del remitente tiene que ser de ese dominio (por ejemplo admin@tudominio.com).',
    ],
  },
  {
    key: 'resend',
    nombre: 'Resend',
    nota: '3.000 correos/mes gratis',
    clave: 'Clave de API de Resend (empieza por re_)',
    guia: [
      'En resend.com → API Keys → Create API Key, con permiso «Sending access».',
      'En Domains → Add Domain, añade tu dominio y copia en tu DNS los registros que te da (no chocan con los de tu correo).',
      'Cuando el dominio salga «Verified», usa un remitente de ese dominio.',
    ],
  },
  {
    key: 'smtp',
    nombre: 'SMTP',
    nota: 'Zoho, Gmail, Outlook…',
    clave: 'Contraseña SMTP (mejor una contraseña de aplicación)',
    guia: [
      'Usa los datos SMTP de tu proveedor de correo: servidor, puerto (587 con TLS o 465) y usuario.',
      'En Zoho y Gmail crea una «contraseña de aplicación» en la seguridad de tu cuenta y pégala aquí.',
      'El remitente tiene que ser el mismo correo del usuario SMTP o uno autorizado en esa cuenta.',
    ],
  },
];

const card = (color?: string): React.CSSProperties => ({
  background: ds.bgCard,
  border: `1px solid ${ds.borderCard}`,
  borderLeft: color ? `5px solid ${color}` : `1px solid ${ds.borderCard}`,
  borderRadius: 18,
  padding: 22,
  marginBottom: 16,
});
const h2: React.CSSProperties = { fontSize: 16, fontWeight: 700, margin: '0 0 4px', color: ds.textPrimary };
const sub: React.CSSProperties = { fontSize: 13, color: ds.textMuted, margin: '0 0 16px' };
const lbl: React.CSSProperties = { display: 'block', fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: ds.textMuted, fontWeight: 600, margin: '12px 0 6px' };
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10, border: `1px solid ${ds.borderCard}`, background: ds.bgCard, fontSize: 13.5, fontFamily: ds.font, color: ds.textPrimary };
const btn = (primary = false): React.CSSProperties => ({
  padding: '9px 14px',
  borderRadius: 10,
  border: primary ? 'none' : `1px solid ${ds.borderCard}`,
  background: primary ? ds.brand : ds.bgCard,
  color: primary ? ds.textOnBrand : ds.textPrimary,
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: ds.font,
});
const select: React.CSSProperties = { minWidth: 200, padding: '8px 10px', borderRadius: 8, border: `1px solid ${ds.borderCard}`, background: ds.bgCard, fontSize: 13.5, fontFamily: ds.font, color: ds.textPrimary };
const th: React.CSSProperties = { textAlign: 'left', fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: ds.textMuted, padding: '8px 10px', borderBottom: `1px solid ${ds.borderRow}` };
const td: React.CSSProperties = { padding: 10, borderBottom: `1px solid ${ds.borderRow}`, fontSize: 13, verticalAlign: 'top' };
const nota: React.CSSProperties = { display: 'flex', gap: 10, background: ds.bgSubtle, borderRadius: 12, padding: '12px 14px', fontSize: 12.5, color: ds.textSecondary, marginTop: 14 };

function Badge({ kind, children }: { kind: 'ok' | 'test' | 'off' | 'err'; children: React.ReactNode }) {
  const c = { ok: [ds.successBg, ds.successText], test: [ds.warningBg, ds.warningText], off: [ds.bgSubtle, ds.textMuted], err: [ds.dangerBg, ds.dangerText] }[kind];
  return <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 6, padding: '3px 8px', background: c[0], color: c[1], whiteSpace: 'nowrap' }}>{children}</span>;
}

function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      style={{ width: 40, height: 23, borderRadius: 999, border: 'none', background: on ? ds.brand : '#cfd5e4', position: 'relative', cursor: disabled ? 'default' : 'pointer', flexShrink: 0 }}
    >
      <span style={{ position: 'absolute', width: 17, height: 17, borderRadius: '50%', background: '#fff', top: 3, left: on ? 20 : 3, transition: 'left .15s' }} />
    </button>
  );
}

const fecha = (iso: string) => new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nuevoId = () => Math.random().toString(36).slice(2, 10).padEnd(6, '0');

export default function AutomatizacionCorreosPage() {
  const { canManageOrg, user } = useAuth();
  const [v, setV] = useState<Vista | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [tab, setTab] = useState<Tab>('Envío');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [clave, setClave] = useState('');
  const [nuevoCorreo, setNuevoCorreo] = useState('');
  const [paraPrueba, setParaPrueba] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [editando, setEditando] = useState<string>('');
  const [previa, setPrevia] = useState<Previa | null>(null);
  const cuerpoRef = useRef<HTMLTextAreaElement | null>(null);

  const apply = (x: Vista) => {
    setV(x);
    setCfg(x.config);
    setEditando((e) => (e && x.config.plantillas.some((p) => p.id === e) ? e : x.config.plantillas[0]?.id || ''));
  };

  const load = useCallback(async () => {
    clearApiGetCache('/api/automatizacion');
    const r = await apiFetch('/api/automatizacion/correos');
    const j = (await r.json()) as Vista & { error?: string };
    if (!r.ok) throw new Error(j.error || 'No se pudieron leer los correos automáticos.');
    apply(j);
  }, []);

  useEffect(() => {
    if (canManageOrg) load().catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [load, canManageOrg]);

  useEffect(() => {
    if (!paraPrueba && user?.email) setParaPrueba(user.email);
  }, [user, paraPrueba]);

  async function send(path: string, method: 'POST' | 'PUT', body: unknown, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      const x = await sendJson<Vista>(path, method, body);
      clearApiGetCache('/api/automatizacion');
      apply(x);
      setMsg({ ok: true, text: ok });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const guardar = (next: Config, ok = 'Guardado.') => {
    setCfg(next);
    return send('/api/automatizacion/correos/config', 'PUT', next, ok);
  };

  if (!canManageOrg) return <p style={{ padding: 24, color: ds.textMuted }}>Solo el dueño o un administrador de la empresa puede ver esta pantalla.</p>;

  const statuses = v?.crm.statuses || [];
  const fields = v?.crm.fields || [];
  const reglasOn = cfg ? cfg.reglas.filter((r) => r.on && r.status && r.plantilla).length : 0;
  const prov = PROVEEDORES.find((p) => p.key === cfg?.proveedor) || PROVEEDORES[0];
  const plantilla = cfg?.plantillas.find((p) => p.id === editando) || null;
  const variables = [
    { code: 'nombre', label: 'nombre' },
    { code: 'correo', label: 'correo' },
    { code: 'telefono', label: 'teléfono' },
    ...fields.filter((f) => !['name', 'email', 'phone_number', 'status', 'owner', 'related_owner', 'created_by', 'modified_by', 'file', 'pancake_customer', 'pancake_tag'].includes(f.name)).map((f) => ({ code: f.name, label: f.label })),
  ];
  const listoParaEnviar = Boolean(v?.tieneClave && cfg?.remitente_correo);

  const editarPlantilla = (cambios: Partial<Plantilla>) => {
    if (!cfg || !plantilla) return;
    setCfg({ ...cfg, plantillas: cfg.plantillas.map((p) => (p.id === plantilla.id ? { ...p, ...cambios } : p)) });
    setPrevia(null);
  };

  const insertarVariable = (code: string) => {
    if (!plantilla) return;
    const el = cuerpoRef.current;
    const tag = `{{${code}}}`;
    if (!el) return editarPlantilla({ cuerpo: plantilla.cuerpo + tag });
    const a = el.selectionStart ?? plantilla.cuerpo.length;
    const b = el.selectionEnd ?? a;
    editarPlantilla({ cuerpo: plantilla.cuerpo.slice(0, a) + tag + plantilla.cuerpo.slice(b) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + tag.length, a + tag.length);
    });
  };

  async function verPrevia() {
    if (!plantilla) return;
    setBusy(true);
    setMsg(null);
    try {
      const p = await sendJson<Previa>('/api/automatizacion/correos/vista-previa', 'POST', { plantilla, correo: cfg?.correos_prueba[0] || '' });
      setPrevia(p);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ fontFamily: ds.font }}>
      <CreativeHeader
        compact
        kicker="Servicios · Automatización de procesos"
        line1="Correos automáticos"
        line2="que salen solos"
        sub="Cuando un prospecto cambia de etapa en tu CRM, KOVO le envía el correo que toca, desde tu dominio."
        chips={
          v && cfg
            ? [
                { n: listoParaEnviar ? 1 : 0, label: 'servicio de envío' },
                { n: reglasOn, label: reglasOn === 1 ? 'regla activa' : 'reglas activas' },
                { n: v.erroresHoy, label: v.erroresHoy === 1 ? 'error hoy' : 'errores hoy', warn: v.erroresHoy > 0 },
              ]
            : undefined
        }
      />

      <div style={{ display: 'flex', gap: 6, margin: '22px 0 18px', flexWrap: 'wrap' }}>
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              padding: '9px 16px',
              borderRadius: 10,
              border: `1px solid ${tab === t ? ds.textPrimary : ds.borderCard}`,
              background: tab === t ? ds.textPrimary : ds.bgCard,
              color: tab === t ? ds.bgCard : ds.textSecondary,
              fontWeight: tab === t ? 600 : 500,
              fontSize: 13.5,
              cursor: 'pointer',
              fontFamily: ds.font,
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {msg ? (
        <div style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 10, fontSize: 13, background: msg.ok ? ds.successBg : ds.dangerBg, color: msg.ok ? ds.successText : ds.dangerText }}>{msg.text}</div>
      ) : null}

      {!v || !cfg ? (
        <p style={{ color: ds.textMuted }}>Cargando…</p>
      ) : (
        <>
          {tab === 'Envío' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16, alignItems: 'start' }}>
              <section style={card('#1d5bd8')}>
                <h2 style={h2}>Servicio de envío</h2>
                <p style={sub}>Quién entrega tus correos, con tu propia cuenta. Lo puedes cambiar cuando quieras: las reglas y plantillas no cambian.</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {PROVEEDORES.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      disabled={busy}
                      onClick={() => setCfg({ ...cfg, proveedor: p.key })}
                      style={{
                        border: `1.5px solid ${cfg.proveedor === p.key ? ds.brand : ds.borderCard}`,
                        background: cfg.proveedor === p.key ? '#f3f7ff' : ds.bgCard,
                        borderRadius: 12,
                        padding: 10,
                        cursor: 'pointer',
                        fontFamily: ds.font,
                        color: ds.textSecondary,
                        fontSize: 12,
                      }}
                    >
                      <b style={{ display: 'block', fontSize: 13.5, color: ds.textPrimary }}>{p.nombre}</b>
                      {p.nota}
                    </button>
                  ))}
                </div>

                {cfg.proveedor === 'smtp' ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
                    <div>
                      <label style={lbl}>Servidor SMTP</label>
                      <input style={input} value={cfg.smtp.host} placeholder="smtp.zoho.com" onChange={(e) => setCfg({ ...cfg, smtp: { ...cfg.smtp, host: e.target.value } })} />
                    </div>
                    <div>
                      <label style={lbl}>Puerto</label>
                      <input style={input} type="number" value={cfg.smtp.port} onChange={(e) => setCfg({ ...cfg, smtp: { ...cfg.smtp, port: Number(e.target.value) || 587 } })} />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={lbl}>Usuario SMTP</label>
                      <input style={input} value={cfg.smtp.user} placeholder="admin@tudominio.com" onChange={(e) => setCfg({ ...cfg, smtp: { ...cfg.smtp, user: e.target.value } })} />
                    </div>
                  </div>
                ) : null}

                <label style={lbl}>Nombre del remitente</label>
                <input style={input} value={cfg.remitente_nombre} placeholder="Carlos de Raizko" onChange={(e) => setCfg({ ...cfg, remitente_nombre: e.target.value })} />
                <label style={lbl}>Correo del remitente</label>
                <input style={input} value={cfg.remitente_correo} placeholder="admin@tudominio.com" onChange={(e) => setCfg({ ...cfg, remitente_correo: e.target.value })} />
                <label style={lbl}>Las respuestas llegan a</label>
                <input style={input} value={cfg.responder_a} placeholder={cfg.remitente_correo || 'el mismo correo del remitente'} onChange={(e) => setCfg({ ...cfg, responder_a: e.target.value })} />
                <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                  <button type="button" style={btn(true)} disabled={busy} onClick={() => guardar(cfg, 'Servicio de envío guardado.')}>
                    Guardar
                  </button>
                </div>

                <label style={lbl}>{prov.clave}</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input style={input} type="password" autoComplete="off" value={clave} placeholder={v.tieneClave ? '•••• guardada y cifrada' : 'Pégala aquí'} onChange={(e) => setClave(e.target.value)} />
                  <button
                    type="button"
                    style={btn()}
                    disabled={busy || !clave.trim()}
                    onClick={async () => {
                      if (await send('/api/automatizacion/correos/clave', 'PUT', { clave }, 'Clave guardada y cifrada.')) setClave('');
                    }}
                  >
                    {v.tieneClave ? 'Cambiar clave' : 'Guardar clave'}
                  </button>
                </div>

                <label style={lbl}>Enviarme un correo de prueba a</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input style={input} value={paraPrueba} onChange={(e) => setParaPrueba(e.target.value)} />
                  <button type="button" style={btn()} disabled={busy || !listoParaEnviar} onClick={() => send('/api/automatizacion/correos/prueba', 'POST', { para: paraPrueba }, `Correo de prueba enviado a ${paraPrueba}. Revisa también spam.`)}>
                    Enviar prueba
                  </button>
                </div>
                {!listoParaEnviar ? <p style={{ fontSize: 12, color: ds.textMuted, marginTop: 6 }}>Guarda el remitente y la clave para poder enviar.</p> : null}

                <div style={nota}>
                  <span aria-hidden>🧭</span>
                  <div>
                    <b>Cómo conectar {prov.nombre}</b>
                    <ol style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      {prov.guia.map((g) => (
                        <li key={g} style={{ marginBottom: 4 }}>
                          {g}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
                <div style={nota}>
                  <span aria-hidden>🔒</span>
                  <span>La clave se guarda cifrada y nunca se vuelve a mostrar. Cada empresa usa su propia cuenta y su propio dominio.</span>
                </div>
              </section>

              <div>
                <section style={card('#22d3ee')}>
                  <h2 style={h2}>Dirección para tu CRM</h2>
                  <p style={sub}>Pégala en Pancake CRM → Configuración → Herramientas → pestaña «Webhook - API». Así el CRM avisa a KOVO cuando cambia un prospecto.</p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <code style={{ flex: 1, background: ds.bgSubtle, border: '1px dashed #b8c2dc', borderRadius: 10, padding: '10px 12px', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.webhookUrl}</code>
                    <button
                      type="button"
                      style={btn(true)}
                      onClick={() => {
                        navigator.clipboard.writeText(v.webhookUrl).then(() => {
                          setCopiado(true);
                          setTimeout(() => setCopiado(false), 2000);
                        });
                      }}
                    >
                      {copiado ? 'Copiada' : 'Copiar'}
                    </button>
                  </div>
                  <p style={{ fontSize: 12, color: ds.textMuted, marginTop: 8 }}>
                    Es única y secreta de tu empresa: no la compartas.{' '}
                    <button
                      type="button"
                      style={{ background: 'none', border: 'none', color: ds.brand, cursor: 'pointer', padding: 0, fontSize: 12, fontFamily: ds.font }}
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm('La dirección actual dejará de funcionar y tendrás que pegar la nueva en el CRM. ¿Seguir?')) send('/api/automatizacion/correos/direccion', 'POST', {}, 'Dirección nueva. Pégala en el CRM.');
                      }}
                    >
                      Cambiar dirección
                    </button>
                  </p>
                  <b style={{ fontSize: 14, display: 'block', marginTop: 16 }}>Así sale un correo</b>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 28px 1fr 28px 1fr', alignItems: 'center', marginTop: 10 }}>
                    {[
                      { c: '#f59e0b', k: 'Cuando', t: 'Cambia la etapa', s: 'en tu CRM' },
                      null,
                      { c: '#1d5bd8', k: 'KOVO', t: 'Busca la regla', s: 'y rellena la plantilla' },
                      null,
                      { c: '#7c3aed', k: 'Entonces', t: 'Correo al prospecto', s: cfg.remitente_correo ? `desde ${cfg.remitente_correo}` : 'desde tu dominio' },
                    ].map((n, i) =>
                      n ? (
                        <div key={i} style={{ border: `1.5px solid ${n.c}`, borderRadius: 14, padding: '10px 12px' }}>
                          <small style={{ display: 'block', fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', color: n.c, fontWeight: 700 }}>{n.k}</small>
                          <b style={{ fontSize: 13.5 }}>{n.t}</b>
                          <span style={{ display: 'block', fontSize: 12, color: ds.textMuted }}>{n.s}</span>
                        </div>
                      ) : (
                        <span key={i} style={{ textAlign: 'center', color: '#9aa3c0' }}>
                          →
                        </span>
                      ),
                    )}
                  </div>
                  {!v.crm.connected ? <p style={{ color: ds.dangerText, fontSize: 13, marginTop: 12 }}>Primero conecta el CRM en «Conectar CRM Pancake» o en Integraciones.</p> : null}
                </section>

                {cfg.modo === 'prueba' ? (
                  <section style={card('#f59e0b')}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                      <div>
                        <h2 style={h2}>
                          Modo prueba <Badge kind="test">PRUEBA</Badge>
                        </h2>
                        <p style={sub}>Solo se envían correos a estas direcciones. Los demás quedan en Actividad como «omitido».</p>
                      </div>
                      <button
                        type="button"
                        style={btn(true)}
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm('Desde ahora se enviarán correos a todos los prospectos que cumplan una regla. ¿Pasar a modo real?')) guardar({ ...cfg, modo: 'real' }, 'Modo real activado.');
                        }}
                      >
                        Pasar a modo real
                      </button>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {cfg.correos_prueba.map((c) => (
                        <span key={c} style={{ background: ds.bgSubtle, border: `1px solid ${ds.borderCard}`, borderRadius: 999, padding: '6px 12px', fontSize: 13 }}>
                          {c}{' '}
                          <button type="button" aria-label={`Quitar ${c}`} style={{ border: 'none', background: 'none', cursor: 'pointer', color: ds.textMuted }} disabled={busy} onClick={() => guardar({ ...cfg, correos_prueba: cfg.correos_prueba.filter((x) => x !== c) })}>
                            ×
                          </button>
                        </span>
                      ))}
                      <input style={{ ...input, width: 220 }} value={nuevoCorreo} placeholder="tu@correo.com" onChange={(e) => setNuevoCorreo(e.target.value)} />
                      <button
                        type="button"
                        style={btn()}
                        disabled={busy || !nuevoCorreo.includes('@')}
                        onClick={async () => {
                          if (await guardar({ ...cfg, correos_prueba: [...cfg.correos_prueba, nuevoCorreo.trim().toLowerCase()] }, 'Correo de prueba añadido.')) setNuevoCorreo('');
                        }}
                      >
                        + Añadir correo de prueba
                      </button>
                    </div>
                  </section>
                ) : (
                  <section style={card('#0f9d6b')}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                      <div>
                        <h2 style={h2}>Modo real</h2>
                        <p style={{ ...sub, margin: 0 }}>Cada prospecto que cumpla una regla recibe su correo.</p>
                      </div>
                      <button type="button" style={btn()} disabled={busy} onClick={() => guardar({ ...cfg, modo: 'prueba' }, 'Vuelves a modo prueba.')}>
                        Volver a modo prueba
                      </button>
                    </div>
                  </section>
                )}
              </div>
            </div>
          ) : null}

          {tab === 'Reglas' ? (
            <section style={card()}>
              <h2 style={h2}>Reglas</h2>
              <p style={sub}>Cada regla es «cuando el prospecto pasa a esta etapa → envía este correo». Las etapas salen de tu CRM.</p>
              {!cfg.plantillas.length ? <p style={{ fontSize: 13, color: ds.warningText }}>Primero crea una plantilla en la pestaña «Plantillas».</p> : null}
              <div style={{ display: 'grid', gap: 12 }}>
                {cfg.reglas.map((r) => {
                  const upd = (c: Partial<Regla>) => setCfg({ ...cfg, reglas: cfg.reglas.map((x) => (x.id === r.id ? { ...x, ...c } : x)) });
                  return (
                    <div key={r.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', border: `1px solid ${ds.borderRow}`, borderLeft: '5px solid #f59e0b', borderRadius: 14, padding: 14 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: ds.textMuted, textTransform: 'uppercase', letterSpacing: '.08em' }}>Cuando pasa a</span>
                      <select style={select} value={r.status} disabled={busy} onChange={(e) => upd({ status: e.target.value })}>
                        <option value="">Elige una etapa</option>
                        {statuses.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <span style={{ fontSize: 12, fontWeight: 700, color: ds.textMuted, textTransform: 'uppercase', letterSpacing: '.08em' }}>enviar</span>
                      <select style={select} value={r.plantilla} disabled={busy} onChange={(e) => upd({ plantilla: e.target.value })}>
                        <option value="">Elige una plantilla</option>
                        {cfg.plantillas.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre}
                          </option>
                        ))}
                      </select>
                      <span style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center' }}>
                        {cfg.modo === 'prueba' ? <Badge kind="test">PRUEBA</Badge> : null}
                        <Switch on={r.on} disabled={busy || !r.status || !r.plantilla} onChange={(on) => guardar({ ...cfg, reglas: cfg.reglas.map((x) => (x.id === r.id ? { ...x, on } : x)) }, on ? 'Regla encendida.' : 'Regla apagada.')} />
                        <button
                          type="button"
                          aria-label="Borrar regla"
                          style={{ border: 'none', background: 'none', cursor: 'pointer', color: ds.textMuted, fontSize: 16 }}
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm('¿Borrar esta regla?')) guardar({ ...cfg, reglas: cfg.reglas.filter((x) => x.id !== r.id) }, 'Regla borrada.');
                          }}
                        >
                          🗑
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button type="button" style={btn()} disabled={busy || !cfg.plantillas.length} onClick={() => setCfg({ ...cfg, reglas: [...cfg.reglas, { id: nuevoId(), status: '', plantilla: cfg.plantillas[0]?.id || '', on: false }] })}>
                  + Nueva regla
                </button>
                <button type="button" style={btn(true)} disabled={busy} onClick={() => guardar(cfg, 'Reglas guardadas.')}>
                  Guardar reglas
                </button>
              </div>
              <div style={nota}>
                <span aria-hidden>✔</span>
                <span>Cada regla se envía una sola vez por prospecto: si lo mueves atrás y adelante, no se repite. Si el prospecto no tiene correo, queda en Actividad como «sin correo».</span>
              </div>
            </section>
          ) : null}

          {tab === 'Plantillas' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16, alignItems: 'start' }}>
              <section style={card()}>
                <h2 style={h2}>Plantilla</h2>
                <p style={sub}>Escribe el correo una vez. Las variables se rellenan con los datos del prospecto.</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select style={{ ...select, flex: 1 }} value={editando} onChange={(e) => (setEditando(e.target.value), setPrevia(null))}>
                    {!cfg.plantillas.length ? <option value="">Aún no hay plantillas</option> : null}
                    {cfg.plantillas.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    style={btn()}
                    disabled={busy}
                    onClick={() => {
                      const p = { id: nuevoId(), nombre: 'Plantilla nueva', asunto: '{{nombre}}, ', cuerpo: 'Hola, {{nombre}}:\n\n' };
                      setCfg({ ...cfg, plantillas: [...cfg.plantillas, p] });
                      setEditando(p.id);
                      setPrevia(null);
                    }}
                  >
                    + Nueva plantilla
                  </button>
                </div>
                {plantilla ? (
                  <>
                    <label style={lbl}>Nombre</label>
                    <input style={input} value={plantilla.nombre} onChange={(e) => editarPlantilla({ nombre: e.target.value })} />
                    <label style={lbl}>Asunto</label>
                    <input style={input} value={plantilla.asunto} onChange={(e) => editarPlantilla({ asunto: e.target.value })} />
                    <label style={lbl}>Cuerpo</label>
                    <textarea ref={cuerpoRef} style={{ ...input, minHeight: 300, lineHeight: 1.55, resize: 'vertical' }} value={plantilla.cuerpo} onChange={(e) => editarPlantilla({ cuerpo: e.target.value })} />
                    <p style={{ fontSize: 12, color: ds.textMuted, margin: '6px 0 0' }}>Deja una línea en blanco entre párrafos. Para negrita escribe **así**.</p>
                    <label style={lbl}>Insertar variable</label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {variables.map((x) => (
                        <button key={x.code} type="button" onClick={() => insertarVariable(x.code)} style={{ fontSize: 11.5, fontWeight: 600, background: '#eef3ff', color: ds.brand, border: '1px solid #cddcff', borderRadius: 6, padding: '3px 8px', cursor: 'pointer', fontFamily: ds.font }}>
                          {x.label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                      <button type="button" style={btn(true)} disabled={busy} onClick={() => guardar(cfg, 'Plantilla guardada.')}>
                        Guardar plantilla
                      </button>
                      <button type="button" style={btn()} disabled={busy} onClick={verPrevia}>
                        Ver vista previa
                      </button>
                      <button
                        type="button"
                        style={{ ...btn(), marginLeft: 'auto', color: ds.dangerText }}
                        disabled={busy || cfg.reglas.some((r) => r.plantilla === plantilla.id)}
                        title={cfg.reglas.some((r) => r.plantilla === plantilla.id) ? 'La usa una regla: bórrala primero' : ''}
                        onClick={() => {
                          if (window.confirm(`¿Borrar la plantilla «${plantilla.nombre}»?`)) guardar({ ...cfg, plantillas: cfg.plantillas.filter((p) => p.id !== plantilla.id) }, 'Plantilla borrada.');
                        }}
                      >
                        Borrar
                      </button>
                    </div>
                  </>
                ) : null}
              </section>

              <section style={card()}>
                <h2 style={h2}>Vista previa</h2>
                <p style={sub}>Con los datos de un prospecto real de tu CRM (tu primer correo de prueba, o el más reciente).</p>
                {previa ? (
                  <div style={{ border: `1px solid ${ds.borderRow}`, borderRadius: 14, overflow: 'hidden' }}>
                    <div style={{ background: ds.bgSubtle, padding: '12px 16px', fontSize: 12.5, color: ds.textSecondary, lineHeight: 1.6, borderBottom: `1px solid ${ds.borderRow}` }}>
                      <b>De:</b> {previa.de}
                      <br />
                      <b>Para:</b> {previa.para || '(el prospecto no tiene correo)'} {previa.contacto ? `· ${previa.contacto}` : ''}
                      <br />
                      <b>Asunto:</b> {previa.asunto}
                    </div>
                    <iframe title="Vista previa del correo" sandbox="" srcDoc={previa.html} style={{ width: '100%', height: 460, border: 'none', background: '#fff' }} />
                  </div>
                ) : (
                  <p style={{ fontSize: 13, color: ds.textMuted }}>Pulsa «Ver vista previa» para ver el correo tal como lo recibirá el prospecto.</p>
                )}
              </section>
            </div>
          ) : null}

          {tab === 'Actividad' ? (
            <section style={card()}>
              <h2 style={h2}>Actividad</h2>
              <p style={sub}>Lo que envió KOVO y lo que no. Si el servicio de envío falla, se reintenta solo hasta 3 veces.</p>
              <div style={{ fontSize: 13, lineHeight: 1.5, margin: '0 0 14px', padding: '10px 14px', borderRadius: 10, border: `1px solid ${ds.borderCard}` }}>
                <b>Último aviso del CRM:</b>{' '}
                {v.ultimoAviso ? `${fecha(v.ultimoAviso.fecha)} · ${v.ultimoAviso.detalle}` : 'todavía no ha llegado ninguno. Revisa que el webhook esté guardado y encendido en Pancake.'}
              </div>
              {!v.actividad.length ? (
                <p style={{ fontSize: 13, color: ds.textMuted }}>Aún no hay actividad. Mueve un prospecto con un correo de prueba a la etapa de una regla.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={th}>Cuándo</th>
                      <th style={th}>Contacto</th>
                      <th style={th}>Qué hizo KOVO</th>
                      <th style={th}>Resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.actividad.map((f) => (
                      <tr key={f.id}>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{fecha(f.created_at)}</td>
                        <td style={td}>{f.contacto || '—'}</td>
                        <td style={td}>
                          {f.accion}
                          {f.detalle ? <span style={{ display: 'block', fontSize: 12, color: ds.textMuted }}>{f.detalle}</span> : null}
                          {f.proximo_intento ? <span style={{ display: 'block', fontSize: 12, color: ds.textMuted }}>Próximo intento: {fecha(f.proximo_intento)}</span> : null}
                        </td>
                        <td style={td}>
                          {f.resultado === 'ok' ? <Badge kind="ok">OK</Badge> : f.resultado === 'omitido' ? <Badge kind="off">OMITIDO</Badge> : <Badge kind="err">ERROR</Badge>}
                          {f.resultado === 'error' && f.puede_reintentar ? (
                            <button type="button" style={{ ...btn(), padding: '4px 10px', fontSize: 12, marginLeft: 8 }} disabled={busy} onClick={() => send(`/api/automatizacion/correos/actividad/${f.id}/reintentar`, 'POST', {}, 'Reintentado.')}>
                              Reintentar
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

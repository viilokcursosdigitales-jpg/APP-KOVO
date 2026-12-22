import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, clearApiGetCache } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import { CreativeHeader } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { sendJson } from '../../fisico/data';

type Receta = { on: boolean; status: string };
type RecetaKey = 'creada' | 'reprogramada' | 'cancelada';
type Config = { modo: 'prueba' | 'real'; telefonos_prueba: string[]; recetas: Record<RecetaKey, Receta>; campos: Record<string, string> };
type Campo = { name: string; label: string; opciones: { id: string; value: string }[] };
type Fila = {
  id: number;
  evento: string;
  evento_label: string;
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
  preguntas: { key: string; label: string }[];
  webhookUrl: string;
  crm: { connected: boolean; workspaceId: string; statuses: { id: string; name: string }[]; fields: Campo[]; error: string };
  actividad: Fila[];
  erroresHoy: number;
};

const RECETAS: { key: RecetaKey; color: string; titulo: string; texto: string }[] = [
  { key: 'creada', color: '#0f9d6b', titulo: 'Reserva nueva → crear el prospecto', texto: 'Con las respuestas del formulario en los campos que elijas. Si el teléfono o el correo ya existen, actualiza ese prospecto.' },
  { key: 'reprogramada', color: '#f59e0b', titulo: 'Reprogramación → actualizar la fecha de la cita', texto: 'Solo cambia la fecha (y el estado, si eliges uno). Si no existía, lo crea.' },
  { key: 'cancelada', color: '#ef4444', titulo: 'Cancelación → marcarla en el CRM', texto: 'Cambia el estado al que elijas y guarda el motivo de cancelación si lo emparejas con un campo.' },
];
const MOMENTO: Record<RecetaKey, string> = { creada: 'Reserva nueva', reprogramada: 'Reprogramada', cancelada: 'Cancelada' };
const TABS = ['Conexión', 'Recetas', 'Campos y etapas', 'Actividad'] as const;
type Tab = (typeof TABS)[number];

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
const row: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: `1px solid ${ds.borderRow}`, fontSize: 13.5, gap: 12 };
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
const select: React.CSSProperties = { minWidth: 190, padding: '7px 10px', borderRadius: 8, border: `1px solid ${ds.borderCard}`, background: ds.bgCard, fontSize: 13, fontFamily: ds.font, color: ds.textPrimary };
const th: React.CSSProperties = { textAlign: 'left', fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: ds.textMuted, padding: '8px 10px', borderBottom: `1px solid ${ds.borderRow}` };
const td: React.CSSProperties = { padding: 10, borderBottom: `1px solid ${ds.borderRow}`, fontSize: 13, verticalAlign: 'top' };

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

export default function AutomatizacionCrmPage() {
  const { canManageOrg } = useAuth();
  const [v, setV] = useState<Vista | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [tab, setTab] = useState<Tab>('Conexión');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [nuevoTel, setNuevoTel] = useState('');
  const [copiado, setCopiado] = useState(false);

  const apply = (x: Vista) => {
    setV(x);
    setCfg(x.config);
  };

  const load = useCallback(async () => {
    clearApiGetCache('/api/automatizacion');
    const r = await apiFetch('/api/automatizacion');
    const j = (await r.json()) as Vista & { error?: string };
    if (!r.ok) throw new Error(j.error || 'No se pudo leer la automatización.');
    apply(j);
  }, []);

  useEffect(() => {
    if (canManageOrg) load().catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [load, canManageOrg]);

  async function send(path: string, method: 'POST' | 'PUT', body: unknown, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      const x = await sendJson<Vista>(path, method, body);
      clearApiGetCache('/api/automatizacion');
      apply(x);
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const guardar = (next: Config, ok = 'Guardado.') => {
    setCfg(next);
    return send('/api/automatizacion/config', 'PUT', next, ok);
  };

  if (!canManageOrg) return <p style={{ padding: 24, color: ds.textMuted }}>Solo el dueño o un administrador de la empresa puede ver esta pantalla.</p>;

  const recetasOn = cfg ? RECETAS.filter((r) => cfg.recetas[r.key].on).length : 0;
  const statuses = v?.crm.statuses || [];
  const fields = v?.crm.fields || [];
  const camposCrm = [
    { name: 'name', label: 'Nombre' },
    { name: 'phone_number', label: 'Teléfono' },
    { name: 'email', label: 'Correo' },
    ...fields.filter((f) => !['name', 'phone_number', 'email'].includes(f.name)),
  ];
  const preguntasPropias = (v?.preguntas || []).filter((p) => !['name', 'attendeePhoneNumber', 'email', 'startTime', 'eventTitle', 'cancellationReason'].includes(p.key));

  return (
    <div style={{ fontFamily: ds.font }}>
      <CreativeHeader
        compact
        kicker="Servicios · Automatización de procesos"
        line1="Conecta tu CRM"
        line2="y deja de copiar datos"
        sub="Cada reserva, cambio o cancelación de tu agenda llega sola a tu CRM de Pancake, con su etapa y sus respuestas."
        chips={
          v
            ? [
                { n: v.crm.connected && !v.crm.error ? 1 : 0, label: 'CRM conectado' },
                { n: recetasOn, label: recetasOn === 1 ? 'receta activa' : 'recetas activas' },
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
          {tab === 'Conexión' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, alignItems: 'start' }}>
              <section style={card('#1d5bd8')}>
                <h2 style={h2}>Pancake CRM</h2>
                <p style={sub}>Usa la conexión del CRM que ya tienes en Integraciones. No hay que pegar la clave dos veces.</p>
                <div style={row}>
                  <span style={{ color: ds.textMuted }}>Estado</span>
                  {v.crm.connected ? v.crm.error ? <Badge kind="err">Con error</Badge> : <Badge kind="ok">● Conectado</Badge> : <Badge kind="off">Sin conectar</Badge>}
                </div>
                {v.crm.connected ? (
                  <>
                    <div style={row}>
                      <span style={{ color: ds.textMuted }}>Espacio de trabajo</span>
                      <b>ID {v.crm.workspaceId}</b>
                    </div>
                    <div style={row}>
                      <span style={{ color: ds.textMuted }}>API key</span>
                      <b>•••• cifrada</b>
                    </div>
                    <div style={row}>
                      <span style={{ color: ds.textMuted }}>Estados leídos del CRM</span>
                      <b>{statuses.length}</b>
                    </div>
                    <div style={row}>
                      <span style={{ color: ds.textMuted }}>Campos del prospecto</span>
                      <b>{fields.length}</b>
                    </div>
                  </>
                ) : null}
                {v.crm.error ? <p style={{ color: ds.dangerText, fontSize: 13, marginTop: 10 }}>{v.crm.error}</p> : null}
                <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                  <button type="button" style={btn()} disabled={busy} onClick={() => load().then(() => setMsg({ ok: true, text: 'Conexión revisada.' })).catch((e) => setMsg({ ok: false, text: (e as Error).message }))}>
                    Probar conexión
                  </button>
                  <Link to="/conexion-pancake-crm" style={{ ...btn(), textDecoration: 'none' }}>
                    {v.crm.connected ? 'Cambiar clave' : 'Conectar el CRM'}
                  </Link>
                </div>
                <div style={{ display: 'flex', gap: 10, background: ds.bgSubtle, borderRadius: 12, padding: '12px 14px', fontSize: 12.5, color: ds.textSecondary, marginTop: 14 }}>
                  <span aria-hidden>🔒</span>
                  <span>La API key se guarda cifrada y nunca se muestra. Cada empresa solo ve sus propios datos. Los datos de una reserva solo se guardan mientras haga falta reintentar.</span>
                </div>
              </section>

              <section style={card('#22d3ee')}>
                <h2 style={h2}>Dirección para tu agenda</h2>
                <p style={sub}>Pégala en Cal.com → tu evento → Webhooks, con los avisos «Reserva creada» y «Reserva cancelada» (una reprogramación llega como cancelación + reserva nueva).</p>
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
                    disabled={busy}
                    style={{ background: 'none', border: 'none', color: ds.brand, cursor: 'pointer', padding: 0, fontSize: 12, fontFamily: ds.font }}
                    onClick={() => {
                      if (window.confirm('La dirección actual dejará de funcionar y tendrás que pegar la nueva en Cal.com. ¿Seguro?')) send('/api/automatizacion/direccion', 'POST', {}, 'Dirección nueva creada. Pégala en Cal.com.');
                    }}
                  >
                    Cambiar dirección
                  </button>
                </p>
                <b style={{ display: 'block', fontSize: 14, margin: '18px 0 10px' }}>Así viaja una reserva</b>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 26px 1fr 26px 1fr', alignItems: 'center' }}>
                  {[
                    ['#0696be', 'Cuando', 'Alguien reserva', 'en tu página o en Cal.com'],
                    null,
                    ['#1d5bd8', 'KOVO', 'Revisa y ordena', 'teléfono, correo y respuestas'],
                    null,
                    ['#7c3aed', 'Entonces', 'Prospecto en el CRM', 'nuevo o actualizado'],
                  ].map((n, i) =>
                    n ? (
                      <div key={i} style={{ border: `1.5px solid ${n[0]}`, borderRadius: 14, padding: '10px 12px' }}>
                        <small style={{ display: 'block', fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', color: n[0], fontWeight: 700 }}>{n[1]}</small>
                        <b style={{ fontSize: 13.5 }}>{n[2]}</b>
                        <span style={{ display: 'block', fontSize: 12, color: ds.textMuted }}>{n[3]}</span>
                      </div>
                    ) : (
                      <span key={i} style={{ textAlign: 'center', color: ds.textHint, fontSize: 18 }}>
                        →
                      </span>
                    ),
                  )}
                </div>
              </section>

              <section style={{ ...card(cfg.modo === 'prueba' ? '#f59e0b' : '#0f9d6b'), gridColumn: '1 / -1' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div>
                    <h2 style={h2}>Modo {cfg.modo === 'prueba' ? 'prueba' : 'real'}</h2>
                    <p style={{ ...sub, marginBottom: 0 }}>
                      {cfg.modo === 'prueba'
                        ? 'Solo se pasan al CRM las reservas hechas con estos teléfonos. Las demás quedan en la actividad como «omitido».'
                        : 'Todas las reservas pasan al CRM.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    style={btn(cfg.modo === 'prueba')}
                    disabled={busy}
                    onClick={() => {
                      if (cfg.modo === 'prueba') {
                        if (window.confirm('Desde ahora todas las reservas reales pasarán a tu CRM. ¿Activar el modo real?')) guardar({ ...cfg, modo: 'real' }, 'Modo real activado.');
                      } else guardar({ ...cfg, modo: 'prueba' }, 'Volviste al modo prueba.');
                    }}
                  >
                    {cfg.modo === 'prueba' ? 'Pasar a modo real' : 'Volver a modo prueba'}
                  </button>
                </div>
                {cfg.modo === 'prueba' ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14, alignItems: 'center' }}>
                    {cfg.telefonos_prueba.map((t) => (
                      <span key={t} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', background: ds.bgSubtle, borderRadius: 999, padding: '6px 12px', fontSize: 13 }}>
                        {t}
                        <button type="button" aria-label={`Quitar ${t}`} style={{ border: 'none', background: 'none', cursor: 'pointer', color: ds.textMuted }} onClick={() => guardar({ ...cfg, telefonos_prueba: cfg.telefonos_prueba.filter((x) => x !== t) })}>
                          ×
                        </button>
                      </span>
                    ))}
                    <input
                      value={nuevoTel}
                      onChange={(e) => setNuevoTel(e.target.value)}
                      placeholder="+57 300 000 0000"
                      style={{ ...select, minWidth: 170 }}
                    />
                    <button
                      type="button"
                      style={btn()}
                      disabled={busy || nuevoTel.replace(/\D/g, '').length < 7}
                      onClick={() => {
                        guardar({ ...cfg, telefonos_prueba: [...cfg.telefonos_prueba, nuevoTel.trim()] }, 'Teléfono de prueba añadido.');
                        setNuevoTel('');
                      }}
                    >
                      + Añadir teléfono de prueba
                    </button>
                  </div>
                ) : null}
              </section>
            </div>
          ) : null}

          {tab === 'Recetas' ? (
            <section style={card()}>
              <h2 style={h2}>Recetas</h2>
              <p style={sub}>Cada receta es «cuando pasa esto → haz esto». Se encienden una por una. El estado de cada una se elige en «Campos y etapas».</p>
              <div style={{ display: 'grid', gap: 12 }}>
                {RECETAS.map((r) => {
                  const on = cfg.recetas[r.key].on;
                  return (
                    <div key={r.key} style={{ display: 'flex', gap: 14, alignItems: 'center', border: `1px solid ${ds.borderCard}`, borderLeft: `5px solid ${r.color}`, borderRadius: 14, padding: 14 }}>
                      <div style={{ flex: 1 }}>
                        <b style={{ fontSize: 14 }}>{r.titulo}</b>
                        <span style={{ display: 'block', fontSize: 12.5, color: ds.textMuted }}>{r.texto}</span>
                      </div>
                      {on ? <Badge kind={cfg.modo === 'prueba' ? 'test' : 'ok'}>{cfg.modo === 'prueba' ? 'PRUEBA' : 'ACTIVA'}</Badge> : <Badge kind="off">APAGADA</Badge>}
                      <Switch on={on} disabled={busy} onChange={(x) => guardar({ ...cfg, recetas: { ...cfg.recetas, [r.key]: { ...cfg.recetas[r.key], on: x } } }, x ? 'Receta encendida.' : 'Receta apagada.')} />
                    </div>
                  );
                })}
                <div style={{ border: '1.5px dashed #b8c2dc', borderRadius: 14, padding: 14, textAlign: 'center', color: ds.textMuted, fontSize: 13 }}>Próximamente: «Asistió» en el CRM → correo de propuesta en Brevo</div>
              </div>
            </section>
          ) : null}

          {tab === 'Campos y etapas' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16, alignItems: 'start' }}>
              <section style={card()}>
                <h2 style={h2}>Etapas: agenda → CRM</h2>
                <p style={sub}>A qué estado de tu CRM va cada momento. La lista sale de los estados reales de tu CRM.</p>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={th}>Momento</th>
                      <th style={th}>Estado en el CRM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Object.keys(MOMENTO) as RecetaKey[]).map((k) => (
                      <tr key={k}>
                        <td style={td}>{MOMENTO[k]}</td>
                        <td style={td}>
                          <select
                            style={select}
                            disabled={busy || !statuses.length}
                            value={cfg.recetas[k].status}
                            onChange={(e) => guardar({ ...cfg, recetas: { ...cfg.recetas, [k]: { ...cfg.recetas[k], status: e.target.value } } })}
                          >
                            <option value="">(no cambiar)</option>
                            {statuses.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p style={{ fontSize: 12, color: ds.textMuted, marginTop: 10 }}>¿Falta un estado? Créalo en Pancake CRM y vuelve a abrir esta pestaña.</p>
              </section>

              <section style={card()}>
                <h2 style={h2}>Campos: formulario → CRM</h2>
                <p style={sub}>Qué pregunta de la reserva va a qué campo del prospecto.</p>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={th}>En la reserva</th>
                      <th style={th}>Campo del CRM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.preguntas
                      .filter((p) => p.key !== 'eventTitle')
                      .map((p) => (
                        <tr key={p.key}>
                          <td style={td}>{p.label}</td>
                          <td style={td}>
                            <select
                              style={select}
                              disabled={busy}
                              value={cfg.campos[p.key] || ''}
                              onChange={(e) => {
                                const campos = { ...cfg.campos };
                                if (e.target.value) campos[p.key] = e.target.value;
                                else delete campos[p.key];
                                guardar({ ...cfg, campos });
                              }}
                            >
                              <option value="">(no pasar)</option>
                              {camposCrm.map((f) => (
                                <option key={f.name} value={f.name}>
                                  {f.label}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!preguntasPropias.length ? (
                  <p style={{ fontSize: 12, color: ds.textMuted, marginTop: 10 }}>Las preguntas propias de tu formulario aparecen aquí después de la primera reserva (puede ser una de prueba).</p>
                ) : null}
              </section>
            </div>
          ) : null}

          {tab === 'Actividad' ? (
            <section style={card()}>
              <h2 style={h2}>Actividad</h2>
              <p style={sub}>Todo lo que llega de tu agenda y lo que hizo KOVO. Si el CRM falla, se reintenta solo hasta 3 veces.</p>
              {!v.actividad.length ? (
                <p style={{ color: ds.textMuted, fontSize: 13 }}>Todavía no ha llegado nada. Pega la dirección en Cal.com y haz una reserva de prueba.</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        {['Cuándo', 'Origen', 'Contacto', 'Qué hizo KOVO', 'Resultado', ''].map((h) => (
                          <th key={h} style={th}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {v.actividad.map((f) => (
                        <tr key={f.id}>
                          <td style={{ ...td, whiteSpace: 'nowrap' }}>{fecha(f.created_at)}</td>
                          <td style={td}>Cal.com · {f.evento_label}</td>
                          <td style={td}>{f.contacto || '—'}</td>
                          <td style={td}>
                            {f.accion}
                            {f.detalle ? <span style={{ display: 'block', fontSize: 12, color: ds.textMuted }}>{f.detalle}</span> : null}
                          </td>
                          <td style={td}>
                            <Badge kind={f.resultado === 'ok' ? 'ok' : f.resultado === 'error' ? 'err' : 'off'}>{f.resultado === 'ok' ? 'OK' : f.resultado === 'error' ? 'ERROR' : 'OMITIDO'}</Badge>
                          </td>
                          <td style={td}>
                            {f.resultado === 'error' && f.puede_reintentar ? (
                              <button type="button" style={btn()} disabled={busy} onClick={() => send(`/api/automatizacion/actividad/${f.id}/reintentar`, 'POST', {}, 'Reintentado.')}>
                                Reintentar
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

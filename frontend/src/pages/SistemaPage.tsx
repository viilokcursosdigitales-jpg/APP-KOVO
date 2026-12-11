import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ds } from '../design-system/ds';
import { LEVEL_COLOR, useSystemReport, type Level } from '../sistema';

const panel: React.CSSProperties = {
  background: ds.bgCard,
  border: `1px solid ${ds.borderCard}`,
  borderRadius: 12,
  padding: 18,
};

const h2: React.CSSProperties = { margin: '0 0 10px', fontSize: 15, fontWeight: 700, color: ds.textPrimary };
const muted: React.CSSProperties = { fontSize: 12, color: ds.textMuted, margin: 0 };
const grid: React.CSSProperties = { display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' };

const STATUS_TEXT: Record<Level, string> = { ok: 'Bien', warning: 'Atención', critical: 'Urgente' };

const num = (n: number) => n.toLocaleString('es-CO', { maximumFractionDigits: 1 });

function uptime(seconds: number) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days) return `${days} d ${hours} h`;
  if (hours) return `${hours} h ${Math.floor((seconds % 3600) / 60)} min`;
  return `${Math.floor(seconds / 60)} min`;
}

/** Empresas que prestan cada servicio del que depende KOVO. */
const PROVIDERS = [
  ['Render', 'Servidor: la app que abren tú y tus clientes'],
  ['Supabase', 'Base de datos: toda la información guardada'],
  ['Resend', 'Correo: códigos e invitaciones'],
  ['GitHub', 'Código: desde ahí se publican los cambios'],
  ['Tu equipo', 'Copia de seguridad semanal de la base (el plan gratis de Supabase no la incluye)'],
];

/** Lo que KOVO no puede comprobar por sí mismo. */
const MANUAL_CHECKS = [
  ['Copias de seguridad', 'Se hacen solas cada lunes a las 10:00 en la carpeta «Copias KOVO» de tu disco D:. Esta pantalla no puede verlas: abre registro.txt y confirma que la última dice OK.'],
  ['Plan de Render', 'En el plan gratis el servidor se duerme tras 15 minutos sin visitas y las tareas automáticas se detienen.'],
  ['Dominio kovo.services', 'Deja activada la renovación automática y la tarjeta al día.'],
  ['Pagos de Render, Supabase y correo', 'Una tarjeta vencida puede apagar el servicio.'],
];

export default function SistemaPage() {
  const { user, organization } = useAuth();
  const allowed = String(user?.email || '').trim().toLowerCase() === 'cavimo25@gmail.com' && Number(organization?.id) === 14;
  const { report, error, loading, reload } = useSystemReport(allowed);

  if (!user) return null; // la sesión todavía está cargando
  if (!allowed) return <Navigate to="/inicio" replace />;

  const worst: Level = report?.alerts.some((a) => a.level === 'critical') ? 'critical' : report?.alerts.length ? 'warning' : 'ok';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ ...panel, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: '1 1 260px' }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: ds.textPrimary }}>Estado del sistema</h1>
          {report ? (
            <p style={muted}>
              Revisado a las {new Date(report.generatedAt).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}
            </p>
          ) : null}
        </div>
        {report ? (
          <span style={{ fontSize: 13, fontWeight: 700, color: LEVEL_COLOR[worst] }}>
            ● {report.alerts.length ? `${report.alerts.length} ${report.alerts.length === 1 ? 'aviso' : 'avisos'}` : 'Todo funciona bien'}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void reload()}
          disabled={loading}
          style={{ border: 0, borderRadius: 8, padding: '9px 14px', background: ds.brand, color: '#fff', fontWeight: 600, cursor: 'pointer', opacity: loading ? 0.6 : 1 }}
        >
          {loading ? 'Revisando…' : 'Revisar ahora'}
        </button>
      </div>

      {error ? <div style={{ ...panel, color: LEVEL_COLOR.critical, fontSize: 13 }}>{error}</div> : null}

      {report ? (
        <>
          <div style={grid}>
            {report.meters.map((m) => (
              <div key={m.id} style={panel}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <h2 style={h2}>
                    {m.label} <span style={{ fontWeight: 500, color: ds.textMuted }}>· {m.provider}</span>
                  </h2>
                  <span style={{ fontSize: 12, fontWeight: 700, color: LEVEL_COLOR[m.level] }}>{STATUS_TEXT[m.level]}</span>
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, color: ds.textPrimary }}>
                  {num(m.used)} {m.unit}
                  <span style={{ fontSize: 13, fontWeight: 500, color: ds.textMuted }}>
                    {' '}
                    de {num(m.max)} {m.unit}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={m.label}
                  aria-valuenow={Math.round(m.pct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  style={{ height: 8, borderRadius: 999, background: ds.bgSubtle, margin: '8px 0', overflow: 'hidden' }}
                >
                  <div style={{ width: `${Math.min(100, Math.max(2, m.pct))}%`, height: '100%', borderRadius: 999, background: LEVEL_COLOR[m.level] }} />
                </div>
                <p style={{ ...muted, color: ds.textSecondary }}>
                  {num(m.pct)} % usado · queda {num(Math.max(0, m.max - m.used))} {m.unit}
                </p>
                <p style={{ ...muted, marginTop: 6 }}>{m.help}</p>
              </div>
            ))}
          </div>

          {report.alerts.length ? (
            <div style={panel}>
              <h2 style={h2}>Qué revisar</h2>
              {report.alerts.map((a) => (
                <div key={a.id} style={{ borderLeft: `3px solid ${LEVEL_COLOR[a.level]}`, paddingLeft: 12, marginBottom: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: ds.textPrimary }}>{a.title}</div>
                  <div style={{ fontSize: 12, color: ds.textMuted, wordBreak: 'break-word' }}>{a.detail}</div>
                  <div style={{ fontSize: 12, color: ds.textSecondary }}>Qué hacer: {a.action}</div>
                </div>
              ))}
            </div>
          ) : null}

          <div style={grid}>
            <div style={panel}>
              <h2 style={h2}>Conexiones de clientes</h2>
              {report.integrations.map((i) => (
                <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '5px 0', color: ds.textSecondary }}>
                  <span>{i.label}</span>
                  <span style={{ color: i.problems.length ? LEVEL_COLOR.warning : LEVEL_COLOR.ok, fontWeight: 600, textAlign: 'right' }}>
                    {i.connected} {i.connected === 1 ? 'activa' : 'activas'}
                    {i.problems.length ? ` · ${i.problems.length} con problema` : ''}
                  </span>
                </div>
              ))}
            </div>

            <div style={panel}>
              <h2 style={h2}>Qué ocupa más en la base</h2>
              {report.tables.map((t) => (
                <div key={t.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '5px 0', color: ds.textSecondary }}>
                  <span>{t.name}</span>
                  <span style={{ fontWeight: 600 }}>{num(t.mb)} MB</span>
                </div>
              ))}
            </div>

            <div style={panel}>
              <h2 style={h2}>Servidor y uso</h2>
              {[
                ['Encendido sin reiniciarse', uptime(report.server.uptimeSeconds)],
                ['Respuesta de la base', `${report.server.dbMs} ms`],
                ['Empresas', report.totals ? String(report.totals.orgs) : '—'],
                ['Usuarios', report.totals ? String(report.totals.users) : '—'],
                ...report.dates.map((d) => [d.label, `vence en ${d.daysLeft} días`]),
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '5px 0', color: ds.textSecondary }}>
                  <span>{k}</span>
                  <span style={{ fontWeight: 600, textAlign: 'right' }}>{v}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}

      <div style={panel}>
        <h2 style={h2}>Quién presta cada servicio</h2>
        {PROVIDERS.map(([name, what]) => (
          <p key={name} style={{ margin: '0 0 6px', fontSize: 13, color: ds.textSecondary }}>
            <strong style={{ color: ds.textPrimary }}>{name}:</strong> {what}
          </p>
        ))}
      </div>

      <div style={panel}>
        <h2 style={h2}>Revisa a mano una vez al mes</h2>
        {MANUAL_CHECKS.map(([title, text]) => (
          <p key={title} style={{ margin: '0 0 8px', fontSize: 13, color: ds.textSecondary }}>
            <strong style={{ color: ds.textPrimary }}>{title}:</strong> {text}
          </p>
        ))}
        <p style={muted}>
          Los límites mostrados son los de los planes gratis (500 MB de base en Supabase y 512 MB de memoria en Render). Si cambias de plan, hay que actualizarlos.
        </p>
      </div>
    </div>
  );
}

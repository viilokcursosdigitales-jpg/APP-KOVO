import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../design-system/PageHeader';
import { ds } from '../../design-system/ds';
import { loadLogisticsSummary, type LogisticsSummary } from '../../fisico/data';
import { card, useFmt } from '../../fisico/format';
import { LinkButton, Notice, PeriodSelect, Pill } from '../../fisico/ui';

type Days = '7' | '30' | '90';

function Metric({ label, value, tone }: { label: string; value: ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: ds.textSecondary, marginBottom: 3 }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 700, color: tone === 'bad' ? ds.dangerText : tone === 'good' ? ds.successText : ds.textPrimary }}>
        {value}
      </div>
    </div>
  );
}

function PlatformCard({
  title,
  icon,
  badge,
  description,
  children,
  actions,
}: {
  title: string;
  icon: string;
  badge: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span aria-hidden style={{ fontSize: 22 }}>
          {icon}
        </span>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: ds.textPrimary, flex: 1 }}>{title}</h2>
        {badge}
      </div>
      {description ? <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>{description}</p> : null}
      {children ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 14 }}>{children}</div> : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto' }}>{actions}</div>
    </section>
  );
}

/** Logística: una tarjeta por plataforma conectada, el registro manual y el complementario. */
export default function LogisticaTableroPage() {
  const [days, setDays] = useState<Days>('30');
  const [data, setData] = useState<LogisticsSummary | null>(null);
  const [error, setError] = useState('');
  const fmt = useFmt();

  useEffect(() => {
    let cancelled = false;
    loadLogisticsSummary(Number(days))
      .then((d) => !cancelled && setData(d))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [days]);

  const d = data?.dropi;
  const m = data?.manual;
  const c = data?.complementario;
  const rateTone = (r: number | null | undefined) => (r == null ? undefined : r >= 70 ? 'good' : 'bad');

  return (
    <div>
      <PageHeader
        title="Tablero de logística"
        subtitle="Tus envíos por plataforma: lo que llega de la conexión y lo que anotas a mano."
        right={
          <PeriodSelect<Days>
            value={days}
            onChange={(d) => {
              setDays(d);
              setData(null);
              setError('');
            }}
            options={[
              { value: '7', label: 'Últimos 7 días' },
              { value: '30', label: 'Últimos 30 días' },
              { value: '90', label: 'Últimos 90 días' },
            ]}
          />
        }
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!data && !error ? <p style={{ color: ds.textSecondary, fontSize: 14 }}>Cargando logística…</p> : null}

      {data && d && m && c ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          {d.connected ? (
            <PlatformCard
              title="Dropi"
              icon="🚚"
              badge={
                d.status === 'connected' ? <Pill tone="good">Conectado</Pill> : <Pill tone="bad">{d.status === 'error' ? 'Con error' : d.status}</Pill>
              }
              description={
                <>
                  {d.last_error ? <span style={{ color: ds.dangerText }}>{d.last_error} · </span> : null}
                  Última sincronización: {d.last_sync_at ? new Date(d.last_sync_at).toLocaleString() : 'nunca'}
                </>
              }
              actions={
                <>
                  <LinkButton to="/reporte-2-dropi" primary>
                    Ver reporte
                  </LinkButton>
                  <LinkButton to="/reporte-dropi">Reporte Dropi</LinkButton>
                </>
              }
            >
              <Metric label="Pedidos" value={fmt.n(d.pedidos)} />
              <Metric label="Entregados" value={fmt.n(d.entregados)} />
              <Metric label="Tasa de entrega" value={fmt.pct(d.tasa_entrega, 0)} tone={rateTone(d.tasa_entrega)} />
              <Metric label="Devoluciones" value={fmt.n(d.devoluciones)} tone={d.devoluciones > 0 ? 'bad' : undefined} />
              <Metric label="En tránsito" value={fmt.n(d.en_transito)} />
              <Metric label="Cancelados" value={fmt.n(d.cancelados)} />
              <Metric label="Ventas entregadas" value={fmt.money(d.ventas_entregadas)} />
              <Metric
                label="Utilidad estimada"
                value={d.utilidad_estimada == null ? '—' : fmt.money(d.utilidad_estimada)}
                tone={d.utilidad_estimada == null ? undefined : d.utilidad_estimada >= 0 ? 'good' : 'bad'}
              />
            </PlatformCard>
          ) : (
            <PlatformCard
              title="Dropi"
              icon="🚚"
              badge={<Pill>Sin conectar</Pill>}
              description="Conecta Dropi para traer tus pedidos, entregas y devoluciones automáticamente."
              actions={
                <LinkButton to="/integraciones" primary>
                  Conectar Dropi
                </LinkButton>
              }
            />
          )}

          <PlatformCard
            title="Manual"
            icon="✍️"
            badge={m.registros ? <Pill tone="info">{m.registros} registros</Pill> : <Pill>Sin registros</Pill>}
            description="Para la transportadora o la mensajería que no está conectada: anota cuántos pedidos despachaste, entregaste y te devolvieron."
            actions={
              <LinkButton to="/logistica/manual" primary>
                {m.registros ? 'Ver y anotar' : 'Anotar envíos'}
              </LinkButton>
            }
          >
            {m.registros ? (
              <>
                <Metric label="Despachados" value={fmt.n(m.despachados)} />
                <Metric label="Entregados" value={fmt.n(m.entregados)} />
                <Metric label="Tasa de entrega" value={fmt.pct(m.tasa_entrega, 0)} tone={rateTone(m.tasa_entrega)} />
                <Metric label="Devueltos" value={fmt.n(m.devueltos)} tone={m.devueltos > 0 ? 'bad' : undefined} />
                <Metric label="Flete" value={fmt.money(m.flete)} />
                <Metric label="Recaudo" value={fmt.money(m.recaudo)} />
              </>
            ) : null}
          </PlatformCard>

          <PlatformCard
            title="Complementario"
            icon="🧩"
            badge={
              c.productos_sin_costo ? (
                <Pill tone="warn">{c.productos_sin_costo} sin costo</Pill>
              ) : c.guardados ? (
                <Pill tone="good">Completo</Pill>
              ) : (
                <Pill>Pendiente</Pill>
              )
            }
            description="Lo que la conexión no trae: Dropi no envía el costo del producto ni el flete promedio. Escríbelos una vez por producto para calcular tu utilidad."
            actions={
              <LinkButton to="/logistica/complementario" primary>
                Completar datos
              </LinkButton>
            }
          >
            <Metric label="Productos con costo" value={fmt.n(c.completos)} />
            <Metric label="Sin costo" value={c.productos_sin_costo == null ? '—' : fmt.n(c.productos_sin_costo)} tone={c.productos_sin_costo ? 'bad' : undefined} />
          </PlatformCard>
        </div>
      ) : null}

      <p style={{ fontSize: 12, color: ds.textMuted, marginTop: 16 }}>
        ¿Usas mensajería propia? Mira el <Link to="/estado-resultado-motico">Estado de resultado Motico</Link>.
      </p>
    </div>
  );
}

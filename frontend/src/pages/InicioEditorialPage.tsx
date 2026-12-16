import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconAlertTriangle,
  IconChartBar,
  IconCircleCheck,
  IconCurrencyDollar,
  IconMovie,
  IconPackage,
  IconPlug,
  IconSparkles,
  IconSpeakerphone,
  IconTrendingUp,
} from '@tabler/icons-react';
import { apiFetch } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { canAccessPath } from '../appModules';

type ContentItem = {
  id: number;
  type: 'banner' | 'alert' | 'news';
  title: string;
  description: string;
  image_url: string | null;
  link_url: string | null;
  link_text: string | null;
  color: 'green' | 'yellow' | 'red' | 'blue';
  active: boolean;
  order_index: number;
};

type DashboardContentPayload = {
  banners: ContentItem[];
  alerts: ContentItem[];
  news: ContentItem[];
};

const ALERT_STYLES = {
  green: { c: '#1f9d55', b: '#c9ebd7', f: '#f2fbf6', Icon: IconCircleCheck },
  yellow: { c: '#e08a14', b: '#f8e2bd', f: '#fffaf0', Icon: IconPlug },
  red: { c: '#dc2626', b: '#f6cccc', f: '#fef5f5', Icon: IconAlertTriangle },
  blue: { c: '#1d5bd8', b: '#cfe0fb', f: '#f3f8ff', Icon: IconChartBar },
};

const NEWS_GRADIENTS = [
  { bg: 'linear-gradient(135deg, #5b2bb5, #9b4de0 55%, #e0569f)', t: '#7c2fc0' },
  { bg: 'linear-gradient(135deg, #081134, #1d5bd8 58%, #14b4cf)', t: '#0a5f8f' },
  { bg: 'linear-gradient(135deg, #0e5c3a, #1f9d55 55%, #3fbf9a)', t: '#146c40' },
  { bg: 'linear-gradient(135deg, #9a4a06, #e08a14 58%, #f2b134)', t: '#9a5607' },
];

/** Estilo de una novedad según su título; las que no coinciden rotan de color. */
function newsStyle(title: string, index: number) {
  if (/producci[oó]n creativa/i.test(title)) {
    return { ...NEWS_GRADIENTS[0], Icon: IconMovie, tags: ['Ideas', 'Guiones', 'Edición', 'Publicación'] };
  }
  if (/operaciones con (ai|ia)\b/i.test(title)) {
    return { ...NEWS_GRADIENTS[1], Icon: IconSparkles, tags: ['Alertas inteligentes', 'Seguimiento', 'Tareas automáticas'] };
  }
  return { ...NEWS_GRADIENTS[index % NEWS_GRADIENTS.length], Icon: IconSpeakerphone, tags: [] as string[] };
}

const SOON_PREFIX = /^\s*muy pronto\s*[:\-–—]?\s*/i;

const HERO_NODES = [
  { label: 'Marketing', color: '#7c4ddb', Icon: IconSpeakerphone, x: 370, y: 38 },
  { label: 'Ventas', color: '#1f9d55', Icon: IconTrendingUp, x: 415, y: 113 },
  { label: 'Logística', color: '#e08a14', Icon: IconPackage, x: 415, y: 188 },
  { label: 'Finanzas', color: '#2f6fe4', Icon: IconCurrencyDollar, x: 370, y: 263 },
];

function InicioHero() {
  const { moduleAccess } = useAuth();
  return (
    <section className="ki-hero">
      <div className="ki-hero-copy">
        <div className="ki-kick">
          <i />
          Bienvenido a KOVO
        </div>
        <h1>
          Todo tu negocio<b>en un solo lugar</b>
        </h1>
        <p>
          KOVO junta tus anuncios, ventas, entregas y finanzas para que sepas{' '}
          <strong>dónde ganas, dónde pierdes y qué hacer hoy.</strong>
        </p>
        <div className="ki-btns">
          {canAccessPath(moduleAccess, '/pedidos') ? (
            <Link className="ki-btn ki-btn-a" to="/pedidos">
              Ir a pedidos →
            </Link>
          ) : null}
          {canAccessPath(moduleAccess, '/integraciones') ? (
            <Link className="ki-btn ki-btn-b" to="/integraciones">
              Conectar mis canales
            </Link>
          ) : null}
        </div>
      </div>
      <div className="ki-art" aria-hidden>
        <svg viewBox="0 0 610 350" fill="none">
          <defs>
            <linearGradient id="ki-roots" x1="120" x2="420" gradientUnits="userSpaceOnUse">
              <stop stopColor="#22d3ee" />
              <stop offset="1" stopColor="#ff7ac6" />
            </linearGradient>
          </defs>
          <g stroke="url(#ki-roots)" strokeWidth="2.4" strokeLinecap="round">
            <path d="M190 175C300 175 270 63 385 63" />
            <path d="M190 175C300 175 310 138 420 138" />
            <path d="M190 175C300 175 310 213 420 213" />
            <path d="M190 175C300 175 270 288 385 288" />
          </g>
        </svg>
        <div className="ki-logo">
          <img src="/brand/kovo-logo-256.png" alt="" />
        </div>
        {HERO_NODES.map(({ label, color, Icon, x, y }) => (
          <div key={label} className="ki-node" style={{ left: x, top: y }}>
            <i style={{ background: color }}>
              <Icon size={16} stroke={2.2} />
            </i>
            {label}
          </div>
        ))}
      </div>
    </section>
  );
}

function linkProps(url: string | null) {
  const href = String(url || '').trim();
  if (!href) return null;
  const external = /^https?:\/\//i.test(href);
  return external ? { href, target: '_blank', rel: 'noreferrer noopener' } : { href };
}

export default function InicioEditorialPage() {
  const [payload, setPayload] = useState<Pick<DashboardContentPayload, 'alerts' | 'news'>>({ alerts: [], news: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch('/api/dashboard-content');
        const data = (await res.json().catch(() => ({}))) as Partial<DashboardContentPayload>;
        if (cancelled || !res.ok) return;
        setPayload({
          alerts: Array.isArray(data.alerts) ? data.alerts : [],
          news: Array.isArray(data.news) ? data.news : [],
        });
      } catch {
        if (!cancelled) setPayload({ alerts: [], news: [] });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const { alerts, news } = payload;

  return (
    <div className="ki-page">
      <InicioHero />

      {alerts.length > 0 ? (
        <section className="ki-sec">
          <div className="ki-sh">
            <i />
            <h2>Alertas</h2>
            <em>{alerts.length === 1 ? '1 aviso' : `${alerts.length} avisos`}</em>
          </div>
          <div className="ki-grid">
            {alerts.map((item) => {
              const { c, b, f, Icon } = ALERT_STYLES[item.color] ?? ALERT_STYLES.blue;
              return (
                <div key={item.id} className="ki-alert" style={{ borderColor: b, borderLeftColor: c, background: f }}>
                  <span style={{ background: c }}>
                    <Icon size={23} />
                  </span>
                  <div>
                    <b>{item.title}</b>
                    <p>{item.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="ki-sec">
        <div className="ki-sh">
          <i />
          <h2>Novedades y actualizaciones</h2>
        </div>
        {loading ? (
          <div className="ki-empty">Cargando novedades…</div>
        ) : news.length === 0 ? (
          <div className="ki-empty">Pronto compartiremos novedades y actualizaciones aquí.</div>
        ) : (
          <div className="ki-grid">
            {news.map((item, index) => {
              const { bg, t, Icon, tags } = newsStyle(item.title, index);
              const soon = SOON_PREFIX.test(item.title);
              return (
                <article key={item.id} className="ki-news" style={{ background: bg }}>
                  {soon ? (
                    <span className="ki-pill" style={{ color: t }}>
                      Muy pronto
                    </span>
                  ) : null}
                  <span className="ki-news-ic">
                    <Icon size={25} />
                  </span>
                  <h3>{soon ? item.title.replace(SOON_PREFIX, '') || item.title : item.title}</h3>
                  <p>{item.description}</p>
                  {tags.length ? (
                    <div className="ki-tags">
                      {tags.map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </div>
                  ) : null}
                  {item.link_url ? (
                    <a className="ki-link" {...linkProps(item.link_url)}>
                      {item.link_text || 'Ver más'} →
                    </a>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

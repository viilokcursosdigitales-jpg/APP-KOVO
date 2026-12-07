import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  IconArrowRight,
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandTiktok,
  IconBrandWhatsapp,
  IconCalculator,
  IconChartBar,
  IconChevronDown,
  IconCoin,
  IconFilter,
  IconPackage,
  IconTruck,
} from '@tabler/icons-react';
import { PublicHeader } from '../components/PublicHeader';
import { PublicPricing } from '../components/PublicPricing';

const BLUE = '#1d5bd8';
const INK = '#1f2329';
const MUTED = '#5b6270';

const CSS = `
  .kovo-home { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: ${INK}; background: #fff; }
  .kovo-home a { -webkit-tap-highlight-color: transparent; }
  .kh-hero { display: grid; grid-template-columns: 1.05fr 0.95fr; gap: 40px; align-items: center; }
  .kh-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
  .kh-grid4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
  .kh-flow { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
  @media (max-width: 980px) {
    .kh-hero { grid-template-columns: 1fr; }
    .kh-orbit-wrap { order: -1; }
    .kh-grid3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .kh-grid4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .kh-flow { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 560px) {
    .kh-grid3, .kh-grid4 { grid-template-columns: 1fr; }
  }
  @keyframes khFloat { 0%, 100% { transform: translate(-50%, -50%) translateY(0); } 50% { transform: translate(-50%, -50%) translateY(-7px); } }
  .kh-orbit-item { animation: khFloat 5s ease-in-out infinite; }
  @media (prefers-reduced-motion: reduce) { .kh-orbit-item { animation: none; } }
`;

/* ---------- Logos ---------- */

type Brand = { key: string; name: string; node: ReactNode; bg?: string };

const imgLogo = (src: string, alt: string, size = 34) => (
  <img src={src} alt={alt} width={size} height={size} style={{ objectFit: 'contain', borderRadius: 6 }} />
);

const BRANDS: Brand[] = [
  { key: 'shopify', name: 'Shopify', node: imgLogo('/integraciones/shopify.png', 'Shopify') },
  { key: 'meta', name: 'Meta Ads', node: imgLogo('/integraciones/meta.jpg', 'Meta Ads') },
  { key: 'pancake', name: 'Pancake', node: imgLogo('/integraciones/pancake.webp', 'Pancake') },
  { key: 'whatsapp', name: 'WhatsApp', node: <IconBrandWhatsapp size={34} color="#25d366" stroke={1.8} /> },
  { key: 'instagram', name: 'Instagram', node: <IconBrandInstagram size={34} color="#e1306c" stroke={1.8} /> },
  { key: 'facebook', name: 'Facebook', node: <IconBrandFacebook size={34} color="#1877f2" stroke={1.8} /> },
  { key: 'tiktok', name: 'TikTok', node: <IconBrandTiktok size={34} color="#111" stroke={1.8} /> },
  { key: 'dropi', name: 'Dropi', node: <IconTruck size={32} color="#f97316" stroke={1.8} /> },
];

function Orbit() {
  const size = 440;
  const rings = [0.36, 0.62, 0.9];
  // Posiciones en dos anillos (grados, anillo)
  const spots: [number, number][] = [
    [-60, 2], [0, 1], [55, 2], [150, 1], [215, 2], [270, 1], [120, 2], [330, 2],
  ];
  return (
    <div className="kh-orbit-wrap" style={{ display: 'grid', placeItems: 'center' }}>
      <div style={{ position: 'relative', width: 'min(440px, 88vw)', aspectRatio: '1 / 1' }}>
        {rings.map((r) => (
          <div
            key={r}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: `${r * 100}%`,
              height: `${r * 100}%`,
              transform: 'translate(-50%, -50%)',
              borderRadius: '50%',
              border: '1.5px solid rgba(29,91,216,0.16)',
              background: r === rings[0] ? 'rgba(255,255,255,0.7)' : 'transparent',
            }}
          />
        ))}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: '22%',
            aspectRatio: '1 / 1',
            borderRadius: '50%',
            background: '#fff',
            boxShadow: '0 12px 34px rgba(29,91,216,0.22)',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <img src="/brand/kovo-icon-512.png?v=3" alt="Kovo" style={{ width: '62%' }} />
        </div>
        {BRANDS.map((b, i) => {
          const [deg, ring] = spots[i];
          const radius = (rings[ring] * 100) / 2;
          const rad = (deg * Math.PI) / 180;
          const left = 50 + radius * Math.cos(rad);
          const top = 50 + radius * Math.sin(rad);
          return (
            <div
              key={b.key}
              className="kh-orbit-item"
              title={b.name}
              style={{
                position: 'absolute',
                left: `${left}%`,
                top: `${top}%`,
                transform: 'translate(-50%, -50%)',
                width: size * 0.14,
                maxWidth: '15%',
                aspectRatio: '1 / 1',
                borderRadius: 18,
                background: '#fff',
                boxShadow: '0 10px 26px rgba(17,24,39,0.12)',
                display: 'grid',
                placeItems: 'center',
                animationDelay: `${i * 0.6}s`,
              }}
            >
              {b.node}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Secciones ---------- */

const section = (bg: string): CSSProperties => ({ background: bg, padding: 'clamp(56px, 8vw, 96px) 24px' });
const wrap: CSSProperties = { maxWidth: 1200, margin: '0 auto' };
const h2: CSSProperties = {
  textAlign: 'center',
  margin: '0 0 12px',
  fontSize: 'clamp(26px, 3.4vw, 38px)',
  fontWeight: 800,
  letterSpacing: '-0.02em',
  color: INK,
};
const lead: CSSProperties = { textAlign: 'center', margin: '0 auto 44px', fontSize: 17, color: MUTED, maxWidth: 680, lineHeight: 1.55 };
const card: CSSProperties = {
  background: '#fff',
  borderRadius: 18,
  padding: '24px 22px',
  border: '1px solid #eef0f3',
  boxShadow: '0 8px 28px rgba(17,24,39,0.05)',
};
const eyebrow: CSSProperties = {
  textAlign: 'center',
  fontSize: 13,
  fontWeight: 800,
  letterSpacing: 1.2,
  color: BLUE,
  textTransform: 'uppercase',
  marginBottom: 10,
};

const FLOW = [
  { label: 'Anuncio', value: 'Gasto, clics y CTR', color: '#1877f2' },
  { label: 'Conversación', value: 'WhatsApp, Instagram, Facebook, TikTok', color: '#25d366' },
  { label: 'Pedido', value: 'Shopify o Pancake POS', color: '#7c3aed' },
  { label: 'Entrega', value: 'Confirmados, despachados, devueltos', color: '#f97316' },
  { label: 'Ganancia', value: 'Lo que te queda de verdad', color: '#12a150' },
];

const INTEGRATIONS = [
  { brand: 'shopify', what: 'Pedidos, productos, variantes y ventas de tu tienda.' },
  { brand: 'meta', what: 'Gasto, campañas y anuncios de tu BM, con cuentas publicitarias ilimitadas.' },
  { brand: 'pancake', what: 'Chats de tus redes sociales y pedidos de Pancake POS.' },
  { brand: 'whatsapp', what: 'Conversaciones que llegan por WhatsApp, también desde anuncios.' },
  { brand: 'instagram', what: 'Mensajes de Instagram conectados a través de Pancake.' },
  { brand: 'facebook', what: 'Mensajes de tu página de Facebook a través de Pancake.' },
  { brand: 'tiktok', what: 'Conversaciones de TikTok a través de Pancake.' },
  { brand: 'dropi', what: 'Sube tu reporte y ve efectividad, devoluciones y resultados.' },
];

const MODULES = [
  { icon: <IconChartBar size={24} />, title: 'ROAS real por producto', desc: 'Cruza Meta con tus ventas por SKU y ve qué producto paga el anuncio y cuál solo gasta.' },
  { icon: <IconFilter size={24} />, title: 'Ciclo de venta por red social', desc: 'Del anuncio a la conversación, al pedido, a la entrega y a la recompra, separado por WhatsApp, Instagram, Facebook y TikTok.' },
  { icon: <IconPackage size={24} />, title: 'Pedidos e inventario', desc: 'Todos tus pedidos y existencias en un solo lugar, sin saltar entre plataformas.' },
  { icon: <IconCoin size={24} />, title: 'Ganancia diaria', desc: '¿Hoy ganaste o perdiste? Ventas, gasto en anuncios y utilidad del día en segundos.' },
  { icon: <IconTruck size={24} />, title: 'Logística con Dropi', desc: 'Efectividad de entrega, devoluciones y estado de resultados sin hojas de cálculo.' },
  { icon: <IconCalculator size={24} />, title: 'Calculadora de rentabilidad', desc: 'Simula precio, costo, envío y devoluciones antes de lanzar un producto o campaña.' },
];

const FAQ = [
  {
    q: '¿Qué es una «empresa» en Kovo?',
    a: 'Es una tienda o marca. Cada empresa incluye 1 tienda de Shopify, 1 conexión de Pancake con tus redes sociales y POS, 1 plataforma logística, 1 BM de Facebook con cuentas publicitarias ilimitadas y usuarios ilimitados. Si tienes otra marca, creas otra empresa.',
  },
  {
    q: '¿Cómo funciona la prueba de 3 días?',
    a: 'Creas tu cuenta y activas la prueba con tu tarjeta. No se cobra nada durante los 3 días. Si no cancelas, el día 4 empieza el plan mensual de 20 USD. También puedes pagar antes cualquier plan desde Kovo.',
  },
  {
    q: '¿Puedo cambiar de plan o cancelar?',
    a: 'Sí. Puedes pasar del mensual a 3, 6 o 12 meses cuando quieras. No hay permanencia: si cancelas, mantienes el acceso hasta el final del periodo que ya pagaste.',
  },
  {
    q: '¿Kovo envía mensajes o cambia mis pedidos?',
    a: 'No. Kovo solo lee tus datos para mostrarte métricas. Tus claves se guardan cifradas.',
  },
];

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ ...card, padding: 0, boxShadow: 'none' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          width: '100%',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          padding: '18px 22px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          fontSize: 16,
          fontWeight: 700,
          color: INK,
          textAlign: 'left',
          fontFamily: 'inherit',
        }}
      >
        {q}
        <IconChevronDown size={20} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s', flexShrink: 0 }} />
      </button>
      {open ? <div style={{ padding: '0 22px 18px', fontSize: 15, lineHeight: 1.6, color: MUTED }}>{a}</div> : null}
    </div>
  );
}

const ctaPrimary: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 12,
  padding: '14px 14px 14px 26px',
  borderRadius: 999,
  background: BLUE,
  color: '#fff',
  fontWeight: 700,
  fontSize: 17,
  textDecoration: 'none',
  boxShadow: '0 10px 26px rgba(29,91,216,0.32)',
};
const ctaArrow: CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: 999,
  background: '#fff',
  color: BLUE,
  display: 'grid',
  placeItems: 'center',
};
const ctaSecondary: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '15px 28px',
  borderRadius: 999,
  border: `1.5px solid ${BLUE}`,
  color: BLUE,
  fontWeight: 700,
  fontSize: 17,
  textDecoration: 'none',
  background: '#fff',
};

export default function HomePage() {
  const brandByKey = Object.fromEntries(BRANDS.map((b) => [b.key, b]));
  return (
    <div className="kovo-home">
      <style>{CSS}</style>
      <PublicHeader active="inicio" />

      {/* Hero */}
      <section
        id="producto"
        style={{
          background: 'linear-gradient(120deg, #e3fbf3 0%, #e8f2ff 55%, #f4f8ff 100%)',
          padding: 'clamp(40px, 7vw, 84px) 24px clamp(48px, 7vw, 90px)',
          scrollMarginTop: 70,
        }}
      >
        <div style={wrap} className="kh-hero">
          <div>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 14px',
                borderRadius: 999,
                background: '#fff',
                fontSize: 14,
                fontWeight: 600,
                color: INK,
                boxShadow: '0 4px 14px rgba(17,24,39,0.06)',
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 999, background: '#12a150' }} />
              Para tiendas online que venden por chat y redes sociales
            </span>
            <h1
              style={{
                margin: '20px 0 18px',
                fontSize: 'clamp(34px, 5vw, 58px)',
                lineHeight: 1.08,
                fontWeight: 800,
                letterSpacing: '-0.03em',
              }}
            >
              <span style={{ background: 'linear-gradient(90deg, #1d5bd8, #3b8bff)', WebkitBackgroundClip: 'text', color: 'transparent' }}>
                Del anuncio a la entrega,
              </span>
              <br />
              todo tu ecommerce en un panel
            </h1>
            <p style={{ margin: '0 0 30px', fontSize: 'clamp(17px, 1.6vw, 20px)', lineHeight: 1.55, color: MUTED, maxWidth: 560 }}>
              Kovo conecta Shopify, Meta Ads y Pancake para mostrarte cuánto te cuesta cada pedido <b style={{ color: INK }}>entregado</b>, no
              solo cada clic. Ves qué anuncio, qué red social y qué producto te dejan ganancia de verdad.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
              <Link to="/register" style={ctaPrimary}>
                Prueba 3 días gratis
                <span style={ctaArrow}>
                  <IconArrowRight size={18} stroke={2.4} />
                </span>
              </Link>
              <Link to="/precios" style={ctaSecondary}>
                Ver precios
              </Link>
            </div>
            <div style={{ marginTop: 18, fontSize: 14, color: MUTED }}>
              Desde 15 USD/mes por empresa · Sin permanencia · Usuarios ilimitados
            </div>
          </div>
          <Orbit />
        </div>
      </section>

      {/* Promesa */}
      <section style={section('#fff')}>
        <div style={wrap}>
          <div style={eyebrow}>Por qué Kovo</div>
          <h2 style={h2}>Deja de medir clics. Mide pedidos entregados.</h2>
          <p style={lead}>
            Meta te dice cuántos mensajes generó tu anuncio. Kovo te dice cuántos de esos mensajes terminaron en un pedido que llegó y se
            pagó. Así decides con la ganancia real, no con la que parece.
          </p>
          <div className="kh-flow">
            {FLOW.map((s, i) => (
              <div key={s.label} style={{ ...card, padding: '20px 18px', borderTop: `5px solid ${s.color}` }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: s.color, marginBottom: 6 }}>PASO {i + 1}</div>
                <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 6 }}>{s.label}</div>
                <div style={{ fontSize: 14, color: MUTED, lineHeight: 1.45 }}>{s.value}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Integraciones */}
      <section id="integraciones" style={{ ...section('#f5f8ff'), scrollMarginTop: 70 }}>
        <div style={wrap}>
          <div style={eyebrow}>Integraciones</div>
          <h2 style={h2}>Conecta las plataformas que ya usas</h2>
          <p style={lead}>Te conectas en minutos con tus propias cuentas. Kovo solo lee tus datos: no envía mensajes ni cambia pedidos.</p>
          <div className="kh-grid4">
            {INTEGRATIONS.map((it) => {
              const b = brandByKey[it.brand];
              return (
                <div key={it.brand} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 16,
                      background: '#fff',
                      boxShadow: '0 6px 18px rgba(17,24,39,0.1)',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    {b.node}
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 800 }}>{b.name}</div>
                  <div style={{ fontSize: 14, color: MUTED, lineHeight: 1.5 }}>{it.what}</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Módulos */}
      <section style={section('#fff')}>
        <div style={wrap}>
          <div style={eyebrow}>Producto</div>
          <h2 style={h2}>Todo lo que necesitas para decidir con números</h2>
          <p style={lead}>Cada módulo responde una pregunta que hoy te quita horas de hojas de cálculo.</p>
          <div className="kh-grid3">
            {MODULES.map((m) => (
              <div key={m.title} style={card}>
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    background: '#e8f0fe',
                    color: BLUE,
                    display: 'grid',
                    placeItems: 'center',
                    marginBottom: 14,
                  }}
                >
                  {m.icon}
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>{m.title}</div>
                <div style={{ fontSize: 15, color: MUTED, lineHeight: 1.55 }}>{m.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Precios */}
      <section id="precios" style={{ ...section('linear-gradient(180deg, #eef4ff 0%, #f7faff 100%)'), scrollMarginTop: 70 }}>
        <div style={eyebrow}>Precios</div>
        <PublicPricing />
      </section>

      {/* Preguntas */}
      <section id="preguntas" style={{ ...section('#fff'), scrollMarginTop: 70 }}>
        <div style={{ maxWidth: 820, margin: '0 auto' }}>
          <h2 style={h2}>Preguntas frecuentes</h2>
          <div style={{ display: 'grid', gap: 12, marginTop: 32 }}>
            {FAQ.map((f) => (
              <FaqItem key={f.q} q={f.q} a={f.a} />
            ))}
          </div>
        </div>
      </section>

      {/* CTA final */}
      <section style={{ background: BLUE, color: '#fff', padding: 'clamp(56px, 8vw, 88px) 24px', textAlign: 'center' }}>
        <h2 style={{ margin: '0 auto 14px', fontSize: 'clamp(26px, 3.6vw, 40px)', fontWeight: 800, maxWidth: 760, letterSpacing: '-0.02em' }}>
          Sabe hoy qué anuncio te deja ganancia
        </h2>
        <p style={{ margin: '0 auto 30px', fontSize: 17, opacity: 0.9, maxWidth: 560 }}>
          Conecta tu tienda en 5 minutos y prueba Kovo 3 días gratis.
        </p>
        <Link to="/register" style={{ ...ctaPrimary, background: '#fff', color: BLUE, boxShadow: 'none' }}>
          Empezar gratis
          <span style={{ ...ctaArrow, background: BLUE, color: '#fff' }}>
            <IconArrowRight size={18} stroke={2.4} />
          </span>
        </Link>
      </section>

      <footer style={{ padding: '28px 24px', borderTop: '1px solid #eef0f3' }}>
        <div style={{ ...wrap, display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between', fontSize: 14, color: MUTED }}>
          <span>© {new Date().getFullYear()} Kovo</span>
          <span style={{ display: 'flex', gap: 20 }}>
            <Link to="/precios" style={{ color: MUTED }}>
              Precios
            </Link>
            <Link to="/privacy" style={{ color: MUTED }}>
              Privacidad
            </Link>
            <Link to="/login" style={{ color: MUTED }}>
              Iniciar sesión
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}

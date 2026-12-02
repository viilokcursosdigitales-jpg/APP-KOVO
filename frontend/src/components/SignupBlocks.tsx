import type { ReactNode } from 'react';
import {
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandTiktok,
  IconBrandWhatsapp,
  IconCash,
  IconCreditCard,
  IconLock,
  IconMessageCircle,
  IconPackage,
  IconPlugConnected,
  IconSpeakerphone,
  IconTruckDelivery,
  IconEye,
  IconChartPie,
} from '@tabler/icons-react';

const BLUE = '#1d5bd8';
const INK = '#1f2329';
const MUTED = '#5b6270';

const CSS = `
  @keyframes kvMarquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
  @keyframes kvTravel { 0% { left: 0%; opacity: 0; } 8% { opacity: 1; } 92% { opacity: 1; } 100% { left: 100%; opacity: 0; } }
  @keyframes kvPop { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.08); } }
  @keyframes kvGlow { 0%, 100% { box-shadow: 0 0 0 0 rgba(29,91,216,.35); } 50% { box-shadow: 0 0 0 10px rgba(29,91,216,0); } }
  .kv-marquee-track { display: flex; gap: 18px; width: max-content; animation: kvMarquee 26s linear infinite; }
  .kv-marquee:hover .kv-marquee-track { animation-play-state: paused; }
  .kv-flow-step { animation: kvPop 4s ease-in-out infinite; }
  .kv-flow-dot { position: absolute; top: 50%; width: 12px; height: 12px; margin-top: -6px; border-radius: 999px; animation: kvTravel 4s linear infinite; }
  .kv-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
  .kv-pay { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
  @media (max-width: 900px) { .kv-steps { grid-template-columns: 1fr; } .kv-pay { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 480px) { .kv-pay { grid-template-columns: 1fr; } }
  @media (prefers-reduced-motion: reduce) {
    .kv-marquee-track, .kv-flow-step, .kv-flow-dot, .kv-glow { animation: none !important; }
  }
`;

/** Estilos de animación compartidos por los bloques (se pinta una vez por página). */
export function SignupBlocksStyles() {
  return <style>{CSS}</style>;
}

/* ---------- Logos en movimiento ---------- */

type Logo = { name: string; node: ReactNode };

const img = (src: string, alt: string) => (
  <img src={src} alt={alt} width={30} height={30} style={{ objectFit: 'contain', borderRadius: 6 }} />
);

const LOGOS: Logo[] = [
  { name: 'Shopify', node: img('/integraciones/shopify.png', 'Shopify') },
  { name: 'Pancake', node: img('/integraciones/pancake.webp', 'Pancake') },
  { name: 'Meta Ads', node: img('/integraciones/meta.jpg', 'Meta Ads') },
  { name: 'WhatsApp', node: <IconBrandWhatsapp size={30} color="#25d366" stroke={1.8} /> },
  { name: 'Instagram', node: <IconBrandInstagram size={30} color="#e1306c" stroke={1.8} /> },
  { name: 'Facebook', node: <IconBrandFacebook size={30} color="#1877f2" stroke={1.8} /> },
  { name: 'TikTok', node: <IconBrandTiktok size={30} color="#111" stroke={1.8} /> },
  { name: 'Dropi', node: <IconTruckDelivery size={30} color="#f97316" stroke={1.8} /> },
];

/** Cinta de logos que se mueve sola: las plataformas que Kovo conecta. */
export function LogoMarquee({ dark = false }: { dark?: boolean }) {
  const items = [...LOGOS, ...LOGOS];
  return (
    <div
      className="kv-marquee"
      style={{
        overflow: 'hidden',
        maskImage: 'linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent)',
        WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent)',
      }}
    >
      <div className="kv-marquee-track">
        {items.map((l, i) => (
          <div
            key={`${l.name}-${i}`}
            aria-hidden={i >= LOGOS.length}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 18px',
              borderRadius: 999,
              background: dark ? 'rgba(255,255,255,0.08)' : '#fff',
              border: dark ? '1px solid rgba(255,255,255,0.14)' : '1px solid #eef0f3',
              boxShadow: dark ? 'none' : '0 4px 14px rgba(17,24,39,0.06)',
              whiteSpace: 'nowrap',
              fontWeight: 700,
              fontSize: 15,
              color: dark ? '#fff' : INK,
            }}
          >
            <span style={{ width: 30, height: 30, display: 'grid', placeItems: 'center', background: '#fff', borderRadius: 8 }}>{l.node}</span>
            {l.name}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Del anuncio al dinero (animado) ---------- */

const FLOW = [
  { icon: <IconSpeakerphone size={24} />, label: 'Anuncio', color: '#1877f2' },
  { icon: <IconMessageCircle size={24} />, label: 'Mensaje', color: '#25d366' },
  { icon: <IconPackage size={24} />, label: 'Pedido', color: '#7c3aed' },
  { icon: <IconTruckDelivery size={24} />, label: 'Entrega', color: '#f97316' },
  { icon: <IconCash size={24} />, label: 'Ganancia', color: '#12a150' },
];

/** El recorrido de una venta: un punto viaja del anuncio a la ganancia. */
export function SaleFlow({ dark = false }: { dark?: boolean }) {
  return (
    <div style={{ position: 'relative', padding: '6px 4px' }}>
      <div style={{ position: 'absolute', left: '10%', right: '10%', top: 30, height: 4, borderRadius: 4, background: dark ? 'rgba(255,255,255,0.18)' : '#e3e8f2' }}>
        <span className="kv-flow-dot" style={{ background: '#f4c430', boxShadow: '0 0 12px #f4c430' }} />
        <span className="kv-flow-dot" style={{ background: '#fff', boxShadow: '0 0 10px #fff', animationDelay: '2s' }} />
      </div>
      <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
        {FLOW.map((s, i) => (
          <div key={s.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <div
              className="kv-flow-step"
              style={{
                width: 60,
                height: 60,
                borderRadius: 18,
                background: '#fff',
                color: s.color,
                display: 'grid',
                placeItems: 'center',
                boxShadow: '0 8px 22px rgba(17,24,39,0.16)',
                animationDelay: `${i * 0.8}s`,
              }}
            >
              {s.icon}
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: dark ? '#fff' : INK, textAlign: 'center' }}>{s.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Explicado fácil ---------- */

const STEPS = [
  {
    n: 1,
    icon: <IconPlugConnected size={30} />,
    title: 'Conectas tus cuentas',
    text: 'Unes tu tienda Shopify, tus anuncios de Facebook e Instagram y tus chats de Pancake. Son unos clics y no tienes que saber de tecnología.',
    color: '#1d5bd8',
  },
  {
    n: 2,
    icon: <IconChartPie size={30} />,
    title: 'Kovo junta todo',
    text: 'Kovo une cada anuncio con sus mensajes, sus pedidos y sus entregas. Lo que antes estaba en 5 pantallas, ahora está en una.',
    color: '#7c3aed',
  },
  {
    n: 3,
    icon: <IconEye size={30} />,
    title: 'Ves dónde ganas dinero',
    text: 'En verde lo que te deja ganancia, en rojo lo que solo gasta. Así sabes qué anuncio apagar y qué producto empujar.',
    color: '#12a150',
  },
];

/** «Kovo en 3 pasos», con palabras de todos los días. */
export function ExplainSimple() {
  return (
    <div className="kv-steps">
      {STEPS.map((s) => (
        <div
          key={s.n}
          style={{
            position: 'relative',
            background: '#fff',
            borderRadius: 20,
            padding: '26px 22px 24px',
            border: '1px solid #eef0f3',
            boxShadow: '0 10px 30px rgba(17,24,39,0.06)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: -14,
              left: 22,
              width: 30,
              height: 30,
              borderRadius: 999,
              background: s.color,
              color: '#fff',
              fontWeight: 800,
              display: 'grid',
              placeItems: 'center',
              fontSize: 15,
            }}
          >
            {s.n}
          </div>
          <div style={{ width: 58, height: 58, borderRadius: 16, background: `${s.color}14`, color: s.color, display: 'grid', placeItems: 'center', marginBottom: 14 }}>
            {s.icon}
          </div>
          <div style={{ fontSize: 19, fontWeight: 800, color: INK, marginBottom: 8 }}>{s.title}</div>
          <div style={{ fontSize: 15, lineHeight: 1.6, color: MUTED }}>{s.text}</div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Cómo pagas ---------- */

const PAY = [
  { when: 'Hoy', amount: '0 USD', text: 'Creas tu cuenta y pones tu tarjeta. No se cobra nada.', color: '#12a150' },
  { when: 'Días 1 a 3', amount: 'Gratis', text: 'Usas Kovo completo. Si no te sirve, cancelas y no pagas.', color: '#1d5bd8' },
  { when: 'Día 4', amount: '20 USD', text: 'Empieza tu plan mensual por empresa. Se renueva cada mes.', color: '#7c3aed' },
  { when: 'Cuando quieras', amount: 'Desde 15 USD/mes', text: 'Pasa a 3, 6 o 12 meses y ahorra hasta 3 meses.', color: '#f59e0b' },
];

/** Línea de tiempo del pago, para que nadie tenga dudas de cuándo y cuánto se cobra. */
export function HowToPay() {
  return (
    <div>
      <div className="kv-pay">
        {PAY.map((p, i) => (
          <div key={p.when} style={{ background: '#fff', borderRadius: 18, padding: '20px 18px', border: '1px solid #eef0f3', borderTop: `5px solid ${p.color}` }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: p.color, letterSpacing: 0.5, textTransform: 'uppercase' }}>
              {i + 1}. {p.when}
            </div>
            <div style={{ fontSize: 26, fontWeight: 800, color: INK, margin: '8px 0 6px' }}>{p.amount}</div>
            <div style={{ fontSize: 14, color: MUTED, lineHeight: 1.5 }}>{p.text}</div>
          </div>
        ))}
      </div>
      <div
        style={{
          marginTop: 18,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 12,
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 14,
          color: MUTED,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, color: INK }}>
          <IconCreditCard size={20} color={BLUE} /> Pagas con tarjeta de crédito o débito
        </span>
        {['Visa', 'Mastercard', 'American Express'].map((c) => (
          <span key={c} style={{ padding: '4px 10px', borderRadius: 8, border: '1px solid #e3e8f2', background: '#fff', fontWeight: 700, color: INK, fontSize: 13 }}>
            {c}
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <IconLock size={18} color="#12a150" /> Pago seguro procesado por Whop · Cancelas con un clic
        </span>
      </div>
    </div>
  );
}

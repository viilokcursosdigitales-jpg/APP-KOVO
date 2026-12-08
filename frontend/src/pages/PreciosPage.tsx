import { PublicHeader } from '../components/PublicHeader';
import { PublicPricing } from '../components/PublicPricing';

/** Página pública de precios (menú «Precios»). */
export default function PreciosPage() {
  return (
    <div style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", minHeight: '100vh', background: 'linear-gradient(180deg, #eef4ff 0%, #f7faff 100%)' }}>
      <PublicHeader active="precios" />
      <main style={{ padding: 'clamp(40px, 6vw, 72px) 24px clamp(56px, 8vw, 96px)' }}>
        <PublicPricing />
      </main>
    </div>
  );
}

import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { scrollToSignupFormIfHere } from '../utils/signup';

const CSS = `
  .kovo-pub-nav { display: flex; gap: 30px; align-items: center; }
  .kovo-pub-nav a { color: #1f2329; text-decoration: none; font-size: 15px; font-weight: 500; }
  .kovo-pub-nav a:hover, .kovo-pub-nav a[aria-current="page"] { color: #1d5bd8; }
  .kovo-pub-mobile-prices { display: none; color: #1f2329; text-decoration: none; font-size: 15px; font-weight: 600; }
  @media (max-width: 860px) {
    .kovo-pub-nav { display: none; }
    .kovo-pub-trial { display: none !important; }
    .kovo-pub-mobile-prices { display: inline; }
  }
`;

/** Menú de la web pública (inicio y precios). */
export function PublicHeader({ active }: { active?: 'inicio' | 'precios' }) {
  const { isAuthenticated } = useAuth();
  return (
    <header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        background: 'rgba(255,255,255,0.92)',
        backdropFilter: 'blur(10px)',
        borderBottom: '1px solid #eef0f3',
      }}
    >
      <style>{CSS}</style>
      <div
        style={{
          maxWidth: 1200,
          margin: '0 auto',
          padding: '14px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 20,
        }}
      >
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }} aria-label="Kovo, inicio">
          <img src="/brand/kovo-icon-512.png?v=4" alt="" width={36} height={36} style={{ objectFit: 'contain' }} />
          <span style={{ fontWeight: 800, fontSize: 22, color: '#1f2329', letterSpacing: '-0.02em' }}>Kovo</span>
        </Link>

        <nav className="kovo-pub-nav" aria-label="Menú principal">
          <a href="/#producto" aria-current={active === 'inicio' ? 'page' : undefined}>
            Producto
          </a>
          <a href="/#integraciones">Integraciones</a>
          <Link to="/precios" aria-current={active === 'precios' ? 'page' : undefined}>
            Precios
          </Link>
          <a href="/#preguntas">Preguntas</a>
        </nav>

        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <Link to="/precios" className="kovo-pub-mobile-prices">
            Precios
          </Link>
          {isAuthenticated ? (
            <Link
              to="/"
              style={{
                padding: '10px 18px',
                borderRadius: 999,
                background: '#1d5bd8',
                color: '#fff',
                fontWeight: 700,
                fontSize: 14,
                textDecoration: 'none',
                whiteSpace: 'nowrap',
              }}
            >
              Ir a mi cuenta
            </Link>
          ) : (
          <>
          <Link
            to="/login"
            style={{
              padding: '10px 18px',
              borderRadius: 999,
              border: '1px solid #1d5bd8',
              color: '#1d5bd8',
              fontWeight: 700,
              fontSize: 14,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            Iniciar sesión
          </Link>
          <Link
            to="/register"
            className="kovo-pub-trial"
            onClick={(e) => {
              if (scrollToSignupFormIfHere()) e.preventDefault();
            }}
            style={{
              padding: '10px 18px',
              borderRadius: 999,
              background: '#1d5bd8',
              color: '#fff',
              fontWeight: 700,
              fontSize: 14,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            Prueba 3 días gratis
          </Link>
          </>
          )}
        </div>
      </div>
    </header>
  );
}

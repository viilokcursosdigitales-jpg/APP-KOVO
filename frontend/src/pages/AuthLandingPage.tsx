import { UserPhotoPicker } from '../components/UserPhotoPicker';
import { useState, type CSSProperties, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { IconArrowRight, IconCheck, IconChevronDown, IconQuote, IconShieldCheck } from '@tabler/icons-react';
import { postLoginPath } from '../appModules';
import { useAuth, type SessionPayload } from '../auth/AuthContext';
import { apiUrl } from '../auth/api';
import { ds } from '../design-system/ds';
import { PublicHeader } from '../components/PublicHeader';
import { PublicPricing } from '../components/PublicPricing';
import { BusinessModelPicker } from '../components/BusinessModelPicker';
import { isBusinessModelChoiceComplete, type BusinessModelChoice } from '../businessModels';
import { ExplainSimple, HowToPay, LogoMarquee, SaleFlow, SignupBlocksStyles } from '../components/SignupBlocks';

/** Marca Kovo en la web pública (igual que la página de inicio). */
const K = {
  blue: '#1d5bd8',
  blueDark: '#0f3fa8',
  ink: '#1f2329',
  muted: '#5b6270',
  line: '#e3e8f2',
  green: '#12a150',
  greenBg: '#e8f8ef',
} as const;

const CSS = `
  @keyframes kovoAuthSpin { to { transform: rotate(360deg); } }
  .ra-hero {
    display: grid;
    grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
    grid-template-areas: "head form" "extra form";
    column-gap: 48px;
    row-gap: 26px;
    align-items: start;
  }
  .ra-head { grid-area: head; }
  .ra-form { grid-area: form; }
  .ra-extra { grid-area: extra; min-width: 0; }
  @media (max-width: 980px) {
    .ra-hero { grid-template-columns: 1fr; grid-template-areas: "head" "form" "extra"; }
  }
  @media (max-width: 600px) { .ra-bullets { display: none !important; } }
  .ra-input:focus { outline: none; border-color: ${K.blue}; box-shadow: 0 0 0 3px rgba(115,34,236,0.15); }
  .ra-cta { transition: transform .15s ease, box-shadow .15s ease; }
  .ra-cta:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 12px 26px rgba(115,34,236,0.35); }
`;

function Spinner() {
  return (
    <span
      style={{
        width: 18,
        height: 18,
        border: '2px solid #fff6',
        borderTopColor: '#fff',
        borderRadius: '50%',
        animation: 'kovoAuthSpin 0.65s linear infinite',
      }}
    />
  );
}

function parseModuleAccessFromLoginBody(data: Record<string, unknown>): string[] | null {
  const m = data.module_access;
  if (m === undefined || m === null) return null;
  if (Array.isArray(m)) return m.filter((x): x is string => typeof x === 'string');
  return null;
}

const labelSt: CSSProperties = { display: 'block', fontWeight: 600, color: K.ink, fontSize: 13, marginTop: 14 };
const inputBase: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  marginTop: 6,
  padding: '12px 14px',
  borderRadius: 12,
  border: `1px solid ${K.line}`,
  fontSize: 15,
  color: K.ink,
  background: '#fff',
  fontFamily: 'inherit',
};
const primaryCta: CSSProperties = {
  width: '100%',
  marginTop: 20,
  padding: '16px 18px',
  borderRadius: 14,
  border: 'none',
  background: `linear-gradient(90deg, ${K.blue}, #3b7bff)`,
  color: '#fff',
  fontWeight: 800,
  fontSize: 16,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  boxShadow: '0 8px 20px rgba(115,34,236,0.28)',
  fontFamily: 'inherit',
};
const sectionTitle: CSSProperties = {
  textAlign: 'center',
  margin: '0 0 10px',
  fontSize: 'clamp(26px, 3.4vw, 38px)',
  fontWeight: 800,
  letterSpacing: '-0.02em',
  color: K.ink,
};
const sectionLead: CSSProperties = { textAlign: 'center', margin: '0 auto 40px', fontSize: 17, color: K.muted, maxWidth: 640, lineHeight: 1.55 };
const eyebrow: CSSProperties = {
  textAlign: 'center',
  fontSize: 13,
  fontWeight: 800,
  letterSpacing: 1.2,
  color: K.blue,
  textTransform: 'uppercase',
  marginBottom: 10,
};
const alertBox = (bg: string, color: string): CSSProperties => ({
  margin: '10px 0 4px',
  padding: '12px 14px',
  borderRadius: 12,
  background: bg,
  color,
  fontSize: 14,
  lineHeight: 1.45,
});

const FAQ = [
  {
    q: '¿Tengo que saber de tecnología?',
    a: 'No. Conectas tus cuentas con unos clics, igual que cuando inicias sesión en una app. Si te trabas, te ayudamos por chat en español.',
  },
  {
    q: '¿Cuándo me cobran?',
    a: 'Hoy no. Pones tu tarjeta para activar los 3 días gratis. Si no cancelas, el día 4 se cobran 20 USD y se renueva cada mes. Si prefieres, pagas 3, 6 o 12 meses por adelantado y ahorras.',
  },
  {
    q: '¿Puedo cancelar?',
    a: 'Sí, cuando quieras y sin permanencia. Si cancelas en la prueba no pagas nada; si ya pagaste, mantienes el acceso hasta el final de ese periodo.',
  },
  {
    q: '¿Kovo toca mis anuncios o mis pedidos?',
    a: 'No. Kovo solo lee tus datos para mostrarte los números. No envía mensajes, no cambia pedidos y tus claves se guardan cifradas.',
  },
];

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ background: '#fff', borderRadius: 16, border: '1px solid #eef0f3' }}>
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
          color: K.ink,
          textAlign: 'left',
          fontFamily: 'inherit',
        }}
      >
        {q}
        <IconChevronDown size={20} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s', flexShrink: 0 }} />
      </button>
      {open ? <div style={{ padding: '0 22px 18px', fontSize: 15, lineHeight: 1.6, color: K.muted }}>{a}</div> : null}
    </div>
  );
}

type TabMode = 'register' | 'login';

export default function AuthLandingPage() {
  const { login, isAuthenticated, isLoading: authLoading, moduleAccess } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const state = location.state as { from?: string } | undefined;

  const registered = params.get('registered') === '1';
  const pathname = location.pathname;
  const mode: TabMode = pathname === '/login' ? 'login' : 'register';

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  /** Verificación en dos pasos: pase temporal tras la contraseña y código de la app. */
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);

  const [organizationName, setOrganizationName] = useState('');
  const [businessChoice, setBusinessChoice] = useState<BusinessModelChoice | null>(null);
  const [name, setName] = useState('');
  const [regPhoto, setRegPhoto] = useState<string | null>(null);
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState(false);
  const [regLoading, setRegLoading] = useState(false);

  if (!authLoading && isAuthenticated) {
    return <Navigate to={postLoginPath(moduleAccess, undefined)} replace />;
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoginError(typeof data.error === 'string' ? data.error : 'No se pudo iniciar sesión');
        return;
      }
      if (data.two_factor_required && typeof data.challenge === 'string') {
        setTwoFactorChallenge(data.challenge);
        setTwoFactorCode('');
        setUseRecoveryCode(false);
        return;
      }
      finishLogin(data);
    } catch {
      setLoginError('Error de red. Comprueba que el servidor esté en marcha.');
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleTwoFactor(e: FormEvent) {
    e.preventDefault();
    setLoginError('');
    const code = twoFactorCode.trim();
    if (!useRecoveryCode && !/^\d{6}$/.test(code.replace(/\s/g, ''))) {
      setLoginError('Escribe los 6 dígitos que muestra tu app de autenticación.');
      return;
    }
    if (useRecoveryCode && code.replace(/[^a-z0-9]/gi, '').length !== 8) {
      setLoginError('El código de respaldo tiene 8 caracteres, por ejemplo abcd-efgh.');
      return;
    }
    setLoginLoading(true);
    try {
      const res = await fetch(apiUrl('/api/auth/login/2fa'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge: twoFactorChallenge, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoginError(typeof data.error === 'string' ? data.error : 'No se pudo verificar el código');
        if (data.restart) {
          setTwoFactorChallenge(null);
          setTwoFactorCode('');
        }
        return;
      }
      if (typeof data.recovery_codes_left === 'number' && data.recovery_codes_left <= 2) {
        window.alert(
          `Te quedan ${data.recovery_codes_left} códigos de respaldo. Genera otros nuevos en Cuenta → Verificación en dos pasos.`,
        );
      }
      finishLogin(data);
    } catch {
      setLoginError('Error de red. Comprueba que el servidor esté en marcha.');
    } finally {
      setLoginLoading(false);
    }
  }

  // Misma forma que la respuesta JSON del servidor (sesión + token).
  function finishLogin(data: Awaited<ReturnType<Response['json']>>) {
    const r = data.role as string;
    const rt = data.role_tier as string | undefined;
    const role_tier: SessionPayload['role_tier'] =
      rt === 'owner' || rt === 'admin' || rt === 'member'
        ? rt
        : r === 'owner' || r === 'admin' || r === 'member'
          ? r
          : 'member';
    const modAccess = parseModuleAccessFromLoginBody(data as Record<string, unknown>);
    const session: SessionPayload = {
      user: data.user,
      organization: data.organization,
      role: r,
      role_tier,
      limits: data.limits,
      module_access: modAccess,
    };
    login(data.token, session);
    navigate(postLoginPath(modAccess, typeof state?.from === 'string' ? state.from : undefined), { replace: true });
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setRegError('');
    if (regPassword.length < 8) {
      setRegError('La contraseña debe tener al menos 8 caracteres');
      return;
    }
    if (!organizationName.trim() || organizationName.trim().length < 2) {
      setRegError('Indica el nombre de tu tienda');
      return;
    }
    if (!name.trim() || name.trim().length < 2) {
      setRegError('Indica tu nombre completo');
      return;
    }
    if (!isBusinessModelChoiceComplete(businessChoice)) {
      setRegError(
        businessChoice?.model === 'fisico'
          ? 'Elige si trabajas con dropshipping o con producto propio'
          : 'Elige el modelo de negocio de tu empresa',
      );
      return;
    }
    setRegLoading(true);
    try {
      const res = await fetch(apiUrl('/api/auth/register'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationName: organizationName.trim(),
          name: name.trim(),
          photo_data_url: regPhoto,
          email: regEmail.trim(),
          password: regPassword,
          business_model: businessChoice?.model,
          physical_variant: businessChoice?.variant ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRegError(typeof data.error === 'string' ? data.error : 'No se pudo crear la cuenta');
        return;
      }
      setRegSuccess(true);
      window.setTimeout(() => {
        navigate('/login?registered=1', { replace: true });
      }, 1800);
    } catch {
      setRegError('Error de red. Comprueba que el servidor esté en marcha.');
    } finally {
      setRegLoading(false);
    }
  }

  function scrollToForm() {
    document.getElementById('kovo-auth-form-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const isRegister = mode === 'register';

  const tabStyle = (active: boolean): CSSProperties => ({
    flex: 1,
    textAlign: 'center',
    padding: '11px 14px',
    borderRadius: 10,
    fontWeight: 700,
    fontSize: 14,
    textDecoration: 'none',
    color: active ? K.ink : K.muted,
    background: active ? '#fff' : 'transparent',
    boxShadow: active ? '0 1px 4px rgba(17,24,39,0.08)' : 'none',
  });

  return (
    <div style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", color: K.ink, background: '#fff' }}>
      <style>{CSS}</style>
      <SignupBlocksStyles />
      <PublicHeader />

      {/* —— Hero + formulario —— */}
      <section
        style={{
          background: 'linear-gradient(120deg, #e3fbf3 0%, #e8f2ff 55%, #f4f8ff 100%)',
          padding: 'clamp(28px, 5vw, 64px) 20px clamp(40px, 6vw, 72px)',
        }}
      >
        <div className="ra-hero" style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div className="ra-head">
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
                boxShadow: '0 4px 14px rgba(17,24,39,0.06)',
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 999, background: K.green }} />
              {isRegister ? 'Para tiendas que venden con anuncios y por WhatsApp' : 'Tu panel de ventas te espera'}
            </span>
            <h1 style={{ margin: '18px 0 14px', fontSize: 'clamp(32px, 4.6vw, 54px)', lineHeight: 1.08, fontWeight: 800, letterSpacing: '-0.03em' }}>
              {isRegister ? (
                <>
                  Descubre qué anuncio{' '}
                  <span style={{ background: 'linear-gradient(90deg, #12a150, #1d5bd8)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
                    te deja dinero
                  </span>{' '}
                  y cuál te lo quita
                </>
              ) : (
                <>
                  Bienvenido de nuevo a <span style={{ color: K.blue }}>Kovo</span>
                </>
              )}
            </h1>
            <p style={{ margin: '0 0 18px', fontSize: 'clamp(17px, 1.6vw, 19px)', lineHeight: 1.55, color: K.muted, maxWidth: 560 }}>
              {isRegister
                ? 'Kovo junta tu tienda, tus anuncios y tus chats en una sola pantalla. Ves cuánto ganaste de verdad, pedido por pedido, sin hojas de cálculo.'
                : 'Entra para ver tus anuncios, pedidos y entregas en un solo lugar.'}
            </p>
            {isRegister ? (
              <div className="ra-bullets" style={{ display: 'grid', gap: 10 }}>
                {[
                  'Ves el gasto, los mensajes, los pedidos y las entregas de cada anuncio',
                  'Sabes qué producto te deja ganancia y cuál solo gasta',
                  'Lo conectas en 5 minutos, sin saber de tecnología',
                ].map((t) => (
                  <div key={t} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 16, fontWeight: 600 }}>
                    <span style={{ width: 24, height: 24, borderRadius: 999, background: K.greenBg, color: K.green, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                      <IconCheck size={15} stroke={3} />
                    </span>
                    {t}
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Formulario */}
          <div className="ra-form" id="kovo-auth-form-anchor" style={{ scrollMarginTop: 80 }}>
            <div
              style={{
                background: '#fff',
                borderRadius: 24,
                padding: 'clamp(22px, 3vw, 32px)',
                boxShadow: '0 24px 60px rgba(115,34,236,0.16)',
                border: '1px solid #eef0f3',
              }}
            >
              <div style={{ display: 'flex', marginBottom: 20, borderRadius: 12, padding: 4, background: '#f1f4f9' }}>
                <Link to="/register" style={tabStyle(isRegister)}>
                  Crear cuenta
                </Link>
                <Link to="/login" style={tabStyle(!isRegister)}>
                  Iniciar sesión
                </Link>
              </div>

              {isRegister ? (
                <>
                  <h2 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 800 }}>Prueba Kovo 3 días gratis</h2>
                  <p style={{ margin: '0 0 6px', fontSize: 14, color: K.muted, lineHeight: 1.5 }}>
                    <b style={{ color: K.green }}>Hoy no pagas nada.</b> Después, 20 USD/mes por empresa (o desde 15 USD/mes pagando por adelantado).
                  </p>

                  {regSuccess && <div style={alertBox(K.greenBg, '#0f6e3a')}>¡Cuenta creada! Te llevamos a iniciar sesión…</div>}
                  {regError && <div style={alertBox(ds.dangerBg, ds.dangerText)}>{regError}</div>}

                  <form onSubmit={handleRegister}>
                    <div style={{ ...labelSt, display: 'block' }}>
                      <div style={{ marginBottom: 8 }}>Tu foto (opcional)</div>
                      <UserPhotoPicker photo={regPhoto} name={name} disabled={regLoading || regSuccess} onChange={setRegPhoto} />
                    </div>
                    <label style={labelSt}>
                      Tu nombre
                      <input
                        className="ra-input"
                        type="text"
                        autoComplete="name"
                        required
                        minLength={2}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ej. Laura Gómez"
                        style={inputBase}
                      />
                    </label>
                    <label style={labelSt}>
                      Correo electrónico
                      <input
                        className="ra-input"
                        type="email"
                        autoComplete="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="tu@correo.com"
                        style={inputBase}
                      />
                    </label>
                    <label style={labelSt}>
                      Nombre de tu tienda
                      <input
                        className="ra-input"
                        type="text"
                        autoComplete="organization"
                        required
                        minLength={2}
                        value={organizationName}
                        onChange={(e) => setOrganizationName(e.target.value)}
                        placeholder="Ej. Mi tienda online"
                        style={inputBase}
                      />
                    </label>
                    <div style={{ ...labelSt, display: 'block' }}>
                      <div style={{ marginBottom: 8 }}>¿Qué vende tu empresa?</div>
                      <BusinessModelPicker
                        value={businessChoice}
                        onChange={(c) => {
                          setBusinessChoice(c);
                          setRegError('');
                        }}
                        disabled={regLoading || regSuccess}
                        minColumnWidth={160}
                      />
                    </div>
                    <label style={labelSt}>
                      Contraseña
                      <input
                        className="ra-input"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Mínimo 8 caracteres"
                        style={inputBase}
                      />
                    </label>
                    <button
                      type="submit"
                      className="ra-cta"
                      disabled={regLoading || regSuccess}
                      style={{ ...primaryCta, opacity: regLoading || regSuccess ? 0.88 : 1, cursor: regLoading || regSuccess ? 'wait' : 'pointer' }}
                    >
                      {regLoading ? (
                        <>
                          <Spinner />
                          Creando cuenta…
                        </>
                      ) : (
                        <>
                          Empezar mis 3 días gratis <IconArrowRight size={18} stroke={2.6} />
                        </>
                      )}
                    </button>
                  </form>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', justifyContent: 'center', marginTop: 12, fontSize: 13, color: K.muted }}>
                    {['Sin permanencia', 'Cancelas con un clic', 'Soporte en español'].map((t) => (
                      <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <IconCheck size={14} stroke={3} color={K.green} />
                        {t}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <h2 style={{ margin: '0 0 6px', fontSize: 24, fontWeight: 800 }}>
                    {twoFactorChallenge ? 'Verificación en dos pasos' : 'Inicia sesión'}
                  </h2>
                  {registered && (
                    <div style={alertBox('#e8f0fe', K.blueDark)}>
                      Cuenta creada. Entra con tu correo y contraseña y activa tus 3 días gratis (se pide tarjeta; no se cobra hasta el día 4).
                    </div>
                  )}
                  {loginError && <div style={alertBox(ds.dangerBg, ds.dangerText)}>{loginError}</div>}
                  {twoFactorChallenge ? (
                  <form onSubmit={handleTwoFactor}>
                    <p style={{ margin: '0 0 14px', fontSize: 14, lineHeight: 1.5, color: K.muted }}>
                      {useRecoveryCode
                        ? 'Escribe uno de tus códigos de respaldo. Cada código sirve una sola vez.'
                        : 'Tu cuenta tiene verificación en dos pasos. Abre tu app de autenticación y escribe el código de 6 dígitos de Kovo.'}
                    </p>
                    <label style={labelSt}>
                      {useRecoveryCode ? 'Código de respaldo' : 'Código de verificación'}
                      <input
                        key={useRecoveryCode ? 'recovery' : 'totp'}
                        className="ra-input"
                        type="text"
                        inputMode={useRecoveryCode ? 'text' : 'numeric'}
                        autoComplete="one-time-code"
                        autoFocus
                        required
                        maxLength={useRecoveryCode ? 12 : 7}
                        placeholder={useRecoveryCode ? 'abcd-efgh' : '123456'}
                        value={twoFactorCode}
                        onChange={(e) =>
                          setTwoFactorCode(useRecoveryCode ? e.target.value : e.target.value.replace(/[^\d]/g, ''))
                        }
                        style={{
                          ...inputBase,
                          textAlign: 'center',
                          fontSize: 22,
                          fontWeight: 700,
                          letterSpacing: useRecoveryCode ? '0.08em' : '0.4em',
                        }}
                      />
                    </label>
                    <button
                      type="submit"
                      className="ra-cta"
                      disabled={loginLoading}
                      style={{ ...primaryCta, marginTop: 16, opacity: loginLoading ? 0.88 : 1, cursor: loginLoading ? 'wait' : 'pointer' }}
                    >
                      {loginLoading ? (
                        <>
                          <Spinner />
                          Verificando…
                        </>
                      ) : (
                        <>
                          Verificar y entrar <IconArrowRight size={18} stroke={2.6} />
                        </>
                      )}
                    </button>
                    <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setUseRecoveryCode((v) => !v);
                          setTwoFactorCode('');
                          setLoginError('');
                        }}
                        style={{ padding: 0, border: 'none', background: 'transparent', color: K.blue, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
                      >
                        {useRecoveryCode ? 'Usar el código de la app' : 'No tengo el móvil: usar código de respaldo'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTwoFactorChallenge(null);
                          setTwoFactorCode('');
                          setLoginError('');
                        }}
                        style={{ padding: 0, border: 'none', background: 'transparent', color: K.muted, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
                      >
                        Volver
                      </button>
                    </div>
                  </form>
                  ) : (
                  <form onSubmit={handleLogin}>
                    <label style={labelSt}>
                      Correo electrónico
                      <input
                        className="ra-input"
                        type="email"
                        autoComplete="email"
                        required
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        style={inputBase}
                      />
                    </label>
                    <label style={labelSt}>
                      Contraseña
                      <div style={{ position: 'relative' }}>
                        <input
                          className="ra-input"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          style={{ ...inputBase, paddingRight: 46 }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                          style={{
                            position: 'absolute',
                            right: 10,
                            top: '50%',
                            transform: 'translateY(-40%)',
                            border: 'none',
                            background: 'transparent',
                            cursor: 'pointer',
                            fontSize: 16,
                            color: K.muted,
                          }}
                        >
                          👁
                        </button>
                      </div>
                    </label>
                    <div style={{ marginTop: 10, textAlign: 'right' }}>
                      <Link to="/forgot-password" style={{ fontSize: 13, fontWeight: 600, color: K.blue, textDecoration: 'none' }}>
                        ¿Olvidaste tu contraseña?
                      </Link>
                    </div>
                    <button
                      type="submit"
                      className="ra-cta"
                      disabled={loginLoading}
                      style={{ ...primaryCta, marginTop: 16, opacity: loginLoading ? 0.88 : 1, cursor: loginLoading ? 'wait' : 'pointer' }}
                    >
                      {loginLoading ? (
                        <>
                          <Spinner />
                          Iniciando sesión…
                        </>
                      ) : (
                        <>
                          Entrar a Kovo <IconArrowRight size={18} stroke={2.6} />
                        </>
                      )}
                    </button>
                  </form>
                  )}
                  <p style={{ margin: '16px 0 0', fontSize: 14, color: K.muted, textAlign: 'center' }}>
                    ¿Aún no tienes cuenta?{' '}
                    <Link to="/register" style={{ color: K.blue, fontWeight: 700 }}>
                      Pruébalo 3 días gratis
                    </Link>
                  </p>
                </>
              )}

              <p style={{ margin: '18px 0 0', fontSize: 12, lineHeight: 1.55, color: K.muted, textAlign: 'center' }}>
                Al continuar aceptas nuestros{' '}
                <Link to="/privacy" style={{ color: K.blue, fontWeight: 600 }}>
                  términos de uso
                </Link>{' '}
                y la{' '}
                <Link to="/privacy" style={{ color: K.blue, fontWeight: 600 }}>
                  política de privacidad
                </Link>
                .
              </p>
            </div>

            {isRegister ? (
              <div
                style={{
                  marginTop: 16,
                  display: 'flex',
                  gap: 12,
                  alignItems: 'flex-start',
                  padding: '14px 16px',
                  borderRadius: 16,
                  background: 'rgba(255,255,255,0.75)',
                  border: '1px solid #e3f1e8',
                }}
              >
                <IconShieldCheck size={26} color={K.green} style={{ flexShrink: 0 }} />
                <div style={{ fontSize: 14, lineHeight: 1.5, color: K.ink }}>
                  <b>Garantía total:</b> si Kovo no te ahorra tiempo en la primera semana, te ayudamos a configurarlo sin costo adicional.
                </div>
              </div>
            ) : null}
          </div>

          {/* Animación + logos */}
          <div className="ra-extra">
            <div
              style={{
                background: 'rgba(255,255,255,0.7)',
                borderRadius: 22,
                padding: '20px 14px 16px',
                border: '1px solid rgba(115,34,236,0.1)',
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 800, color: K.blue, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 14 }}>
                Así sigue Kovo cada venta
              </div>
              <SaleFlow />
            </div>
            <div style={{ marginTop: 20 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: K.muted, marginBottom: 10 }}>Se conecta con lo que ya usas:</div>
              <LogoMarquee />
            </div>
          </div>
        </div>
      </section>

      {isRegister ? (
        <>
          {/* —— Explicado fácil —— */}
          <section style={{ padding: 'clamp(56px, 8vw, 90px) 20px', background: '#fff' }}>
            <div style={{ maxWidth: 1100, margin: '0 auto' }}>
              <div style={eyebrow}>Así de fácil</div>
              <h2 style={sectionTitle}>¿Para qué sirve Kovo?</h2>
              <p style={sectionLead}>
                Hoy tus datos están regados: los anuncios en Meta, los chats en Pancake y los pedidos en Shopify. Kovo los junta para que
                veas, en un solo lugar, dónde ganas y dónde pierdes.
              </p>
              <ExplainSimple />
            </div>
          </section>

          {/* —— Cómo pagas —— */}
          <section style={{ padding: 'clamp(56px, 8vw, 90px) 20px', background: '#f5f8ff' }}>
            <div style={{ maxWidth: 1100, margin: '0 auto' }}>
              <div style={eyebrow}>Sin letra pequeña</div>
              <h2 style={sectionTitle}>¿Cómo pagas?</h2>
              <p style={sectionLead}>Primero pruebas gratis y solo pagas si te sirve.</p>
              <HowToPay />
            </div>
          </section>

          {/* —— Precios —— */}
          <section style={{ background: 'linear-gradient(180deg, #eef4ff 0%, #f7faff 100%)', padding: 'clamp(56px, 8vw, 90px) 20px' }}>
            <div style={eyebrow}>Precios</div>
            <PublicPricing />
          </section>

          {/* —— Testimonio —— */}
          <section style={{ padding: 'clamp(48px, 7vw, 80px) 20px', background: '#fff' }}>
            <div
              style={{
                maxWidth: 820,
                margin: '0 auto',
                textAlign: 'center',
                padding: '32px 28px',
                borderRadius: 24,
                background: 'linear-gradient(135deg, #1d5bd8, #3b7bff)',
                color: '#fff',
              }}
            >
              <IconQuote size={30} style={{ opacity: 0.8 }} />
              <p style={{ margin: '12px 0 0', fontSize: 'clamp(18px, 2.2vw, 22px)', lineHeight: 1.5, fontWeight: 600 }}>
                &ldquo;Antes tardaba 2 horas exportando datos. Ahora entro a Kovo y en 30 segundos sé qué campaña está funcionando.&rdquo;
              </p>
              <p style={{ margin: '14px 0 0', fontSize: 14, opacity: 0.85 }}>— Luis Viloria, Kindiu · Tienda de ropa infantil</p>
            </div>
          </section>

          {/* —— Preguntas —— */}
          <section style={{ padding: '0 20px clamp(56px, 8vw, 90px)', background: '#fff' }}>
            <div style={{ maxWidth: 820, margin: '0 auto' }}>
              <h2 style={sectionTitle}>Preguntas frecuentes</h2>
              <div style={{ display: 'grid', gap: 12, marginTop: 28 }}>
                {FAQ.map((f) => (
                  <FaqItem key={f.q} q={f.q} a={f.a} />
                ))}
              </div>
            </div>
          </section>

          {/* —— CTA final —— */}
          <section style={{ background: '#0f1b3d', color: '#fff', padding: 'clamp(56px, 8vw, 88px) 20px', textAlign: 'center' }}>
            <h2 style={{ margin: '0 auto 12px', fontSize: 'clamp(26px, 3.6vw, 40px)', fontWeight: 800, maxWidth: 720, letterSpacing: '-0.02em' }}>
              Deja de adivinar con tus anuncios
            </h2>
            <p style={{ margin: '0 auto 26px', fontSize: 17, opacity: 0.85, maxWidth: 560 }}>
              Crea tu cuenta en 1 minuto. Hoy no pagas nada y cancelas cuando quieras.
            </p>
            <button
              type="button"
              onClick={scrollToForm}
              className="ra-cta"
              style={{ ...primaryCta, width: 'auto', display: 'inline-flex', padding: '16px 30px', marginTop: 0 }}
            >
              Empezar mis 3 días gratis <IconArrowRight size={18} stroke={2.6} />
            </button>
            <div style={{ maxWidth: 900, margin: '34px auto 0' }}>
              <LogoMarquee dark />
            </div>
          </section>
        </>
      ) : null}

      <footer style={{ padding: '24px', borderTop: '1px solid #eef0f3', textAlign: 'center', fontSize: 14, color: K.muted }}>
        © {new Date().getFullYear()} Kovo ·{' '}
        <Link to="/" style={{ color: K.muted }}>
          Inicio
        </Link>{' '}
        ·{' '}
        <Link to="/precios" style={{ color: K.muted }}>
          Precios
        </Link>{' '}
        ·{' '}
        <Link to="/privacy" style={{ color: K.muted }}>
          Privacidad
        </Link>
      </footer>
    </div>
  );
}

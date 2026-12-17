/**
 * Envío transaccional: Resend (API) o SMTP (Nodemailer).
 *
 * Resend: RESEND_API_KEY (+ RESEND_FROM con dominio verificado, o onboarding@resend.dev para pruebas).
 * SMTP: SMTP_HOST, SMTP_USER, SMTP_PASS (+ opcionales en .env.example).
 * Enlaces: PUBLIC_APP_URL (o FRONTEND_URL / VITE_APP_URL).
 */

const nodemailer = require('nodemailer');

/** Quita comillas si Render/u otro panel las guardó como parte del valor. */
function trimEnvValue(v) {
  let s = String(v ?? '').trim();
  if (s.length >= 2) {
    const q = s[0];
    if ((q === '"' || q === "'") && s[s.length - 1] === q) {
      s = s.slice(1, -1).trim();
    }
  }
  return s;
}

function getSmtpConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  if (!host || !user || !pass) return null;
  const port = parseInt(String(process.env.SMTP_PORT || '587'), 10) || 587;
  const secure =
    process.env.SMTP_SECURE === '1' ||
    process.env.SMTP_SECURE === 'true' ||
    port === 465;
  return { host, port, secure, auth: { user, pass } };
}

function getResendConfig() {
  const key = trimEnvValue(process.env.RESEND_API_KEY);
  if (!key) return null;
  let from = trimEnvValue(process.env.RESEND_FROM) || 'KOVO <onboarding@resend.dev>';
  // Resend exige formato "Nombre <correo@dominio.com>" con espacio antes de <
  if (from.includes('<') && !/\s</.test(from)) {
    from = from.replace('<', ' <');
  }
  return { key, from };
}

/** Texto legible a partir del JSON de error de Resend (ver https://resend.com/docs/api-reference/errors ). */
function parseResendErrorPayload(data, httpStatus) {
  if (!data || typeof data !== 'object') {
    return httpStatus ? `Resend HTTP ${httpStatus}` : 'Error desconocido de Resend';
  }
  const main = typeof data.message === 'string' ? data.message.trim() : '';
  if (main) return main;
  if (Array.isArray(data.errors)) {
    const parts = data.errors.map((e) => {
      if (typeof e === 'string') return e;
      if (e && typeof e.message === 'string') return e.message;
      if (e && typeof e.path === 'string' && typeof e.message === 'string') return `${e.path}: ${e.message}`;
      try {
        return JSON.stringify(e);
      } catch {
        return String(e);
      }
    });
    const joined = parts.filter(Boolean).join(' · ');
    if (joined) return joined;
  }
  if (typeof data.name === 'string' && data.name) {
    return `${data.name}${main ? `: ${main}` : ''}`;
  }
  return httpStatus ? `Resend HTTP ${httpStatus}` : 'Error de Resend';
}

function getPublicAppUrl() {
  const u =
    String(process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || process.env.VITE_APP_URL || '').trim() ||
    'http://localhost:5173';
  return u.replace(/\/$/, '');
}

/** @returns {{ transport: 'resend' | 'smtp' | 'none', configured: boolean }} */
function getMailTransportInfo() {
  if (getResendConfig()) return { transport: 'resend', configured: true };
  if (getSmtpConfig()) return { transport: 'smtp', configured: true };
  return { transport: 'none', configured: false };
}

function isMailConfigured() {
  return getMailTransportInfo().configured;
}

/**
 * @param {{ to: string, subject: string, text: string, html: string }} opts
 * @returns {Promise<{ ok: boolean, error?: string, skipped?: boolean }>}
 */
async function sendViaResend(opts) {
  const cfg = getResendConfig();
  if (!cfg) return { ok: false, skipped: true };

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 25_000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: cfg.from,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      }),
      signal: ac.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = parseResendErrorPayload(data, res.status);
      console.error('[mail] Resend HTTP', res.status, msg, data && Object.keys(data).length ? JSON.stringify(data) : '');
      return { ok: false, error: String(msg), resend_status: res.status };
    }
    return { ok: true };
  } catch (e) {
    const msg = e && e.name === 'AbortError' ? 'Tiempo de espera agotado al contactar Resend' : e && e.message;
    console.error('[mail] Resend:', msg || e);
    return { ok: false, error: String(msg || 'send_failed') };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {{ to: string, subject: string, text: string, html: string }} opts
 * @returns {Promise<{ ok: boolean, error?: string, skipped?: boolean }>}
 */
async function sendViaSmtp(opts) {
  const cfg = getSmtpConfig();
  if (!cfg) return { ok: false, skipped: true };

  const from = String(process.env.MAIL_FROM || '').trim() || cfg.auth.user;
  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.auth,
      connectionTimeout: 18_000,
      greetingTimeout: 15_000,
      socketTimeout: 25_000,
    });
    await transporter.sendMail({
      from,
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    });
    return { ok: true };
  } catch (e) {
    console.error('[mail] SMTP:', e && e.message ? e.message : e);
    return { ok: false, error: e && e.message ? String(e.message) : 'send_failed' };
  }
}

/**
 * Prioridad: Resend si hay RESEND_API_KEY; si no, SMTP.
 * @param {{ to: string, subject: string, text: string, html: string }} opts
 */
async function sendTransactionalEmail(opts) {
  if (getResendConfig()) {
    return sendViaResend(opts);
  }
  if (getSmtpConfig()) {
    return sendViaSmtp(opts);
  }
  return { ok: false, skipped: true };
}

/** Bienvenida tras registrarse. Solo informa cómo activar la cuenta: no lleva ofertas. */
async function sendWelcomeEmail({ to, name }) {
  const url = `${getPublicAppUrl()}/login`;
  const first = String(name || '').trim().split(/\s+/)[0].replace(/[^\p{L}'-]/gu, '').slice(0, 30);
  const hello = first ? `Hola, ${first}:` : 'Hola:';
  const text = [
    hello,
    ``,
    `Tu cuenta de Kovo ya está creada.`,
    `Para empezar, entra con tu correo y activa tu empresa:`,
    url,
    ``,
    `Si no creaste esta cuenta, ignora este correo.`,
    ``,
    `— Kovo`,
  ].join('\n');
  const html = `
    <p>${escapeHtml(hello)}</p>
    <p>Tu cuenta de Kovo ya está creada. Para empezar, entra con tu correo y activa tu empresa.</p>
    <p><a href="${escapeAttr(url)}" style="display:inline-block;padding:10px 18px;background:#1d5bd8;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">Entrar a Kovo</a></p>
    <p style="font-size:13px;color:#666;">Si no creaste esta cuenta, ignora este correo.</p>
    <p>— Kovo</p>
  `;
  return sendTransactionalEmail({ to, subject: 'Tu cuenta de Kovo está lista', text, html });
}

function firstNameHello(name) {
  const first = String(name || '').trim().split(/\s+/)[0].replace(/[^\p{L}'-]/gu, '').slice(0, 30);
  return first ? `Hola, ${first}:` : 'Hola:';
}

function simpleAccessEmail({ to, name, subject, body }) {
  const url = `${getPublicAppUrl()}/login`;
  const hello = firstNameHello(name);
  const text = [hello, '', body, url, '', '— Kovo'].join('\n');
  const html = `
    <p>${escapeHtml(hello)}</p>
    <p>${escapeHtml(body)}</p>
    <p><a href="${escapeAttr(url)}" style="display:inline-block;padding:10px 18px;background:#1d5bd8;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">Entrar a Kovo</a></p>
    <p>— Kovo</p>
  `;
  return sendTransactionalEmail({ to, subject, text, html });
}

/** Constancia de entrega: se envía una vez, cuando Whop confirma la suscripción. */
function sendAccessActiveEmail({ to, name }) {
  return simpleAccessEmail({
    to,
    name,
    subject: 'Tu acceso a Kovo está activo',
    body: 'Recibimos tu suscripción y tu acceso a Kovo ya está activo. Entra con tu correo y conecta tus plataformas para empezar a ver tus números:',
  });
}

/** Aviso previo al borrado de lo importado por las integraciones de una empresa sin suscripción. */
function sendIntegrationPurgeWarningEmail({ to, name, company, deleteOn }) {
  const day = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: 'America/Bogota' }).format(new Date(deleteOn));
  return simpleAccessEmail({
    to,
    name,
    subject: `Tus datos conectados a Kovo se borrarán el ${day}`,
    body: `La suscripción de «${company}» en Kovo no está activa. A partir del ${day} borraremos lo importado de tus integraciones (Pancake, Dropi, Shopify, Meta y demás) y sus conexiones. Lo que escribiste tú en Kovo, como tus costos y gastos, no se borra. Si quieres conservarlo todo, reactiva tu plan antes de esa fecha:`,
  });
}

/** Recordatorio para quien pagó y todavía no usa Kovo. */
function sendAccessReminderEmail({ to, name }) {
  return simpleAccessEmail({
    to,
    name,
    subject: '¿Te ayudamos a empezar en Kovo?',
    body: 'Tu suscripción a Kovo está activa. Si algo te frenó para empezar o para conectar tus plataformas, escríbenos y te ayudamos. Puedes entrar aquí:',
  });
}

/**
 * @param {{ to: string, organizationName: string, inviterName: string, roleLabel: string, acceptUrl: string }} opts
 * @returns {Promise<{ ok: boolean, error?: string, skipped?: boolean }>}
 */
async function sendInvitationEmail(opts) {
  const subject = `Invitación a ${opts.organizationName} en KOVO`;
  const text = [
    `Hola,`,
    ``,
    `${opts.inviterName} te ha invitado a unirte al workspace «${opts.organizationName}» en KOVO con el rol: ${opts.roleLabel}.`,
    ``,
    `Para aceptar y crear tu cuenta, abre este enlace (válido unos días):`,
    opts.acceptUrl,
    ``,
    `Si no esperabas este correo, puedes ignorarlo.`,
    ``,
    `— KOVO`,
  ].join('\n');

  const html = `
    <p>Hola,</p>
    <p><strong>${escapeHtml(opts.inviterName)}</strong> te ha invitado a unirte al workspace
    <strong>${escapeHtml(opts.organizationName)}</strong> en KOVO con el rol: <strong>${escapeHtml(opts.roleLabel)}</strong>.</p>
    <p><a href="${escapeAttr(opts.acceptUrl)}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">Aceptar invitación</a></p>
    <p style="font-size:13px;color:#666;">O copia y pega esta URL en el navegador:<br/><span style="word-break:break-all;">${escapeHtml(opts.acceptUrl)}</span></p>
    <p style="font-size:13px;color:#666;">Si no esperabas este correo, puedes ignorarlo.</p>
    <p>— KOVO</p>
  `;

  return sendTransactionalEmail({ to: opts.to, subject, text, html });
}

/**
 * @param {{ to: string, resetUrl: string }} opts
 * @returns {Promise<{ ok: boolean, error?: string, skipped?: boolean }>}
 */
async function sendPasswordResetEmail(opts) {
  const subject = 'Restablecer contraseña en KOVO';
  const text = [
    `Hola,`,
    ``,
    `Has solicitado restablecer tu contraseña en KOVO.`,
    ``,
    `Abre este enlace (válido un tiempo limitado):`,
    opts.resetUrl,
    ``,
    `Si no fuiste tú, ignora este correo.`,
    ``,
    `— KOVO`,
  ].join('\n');

  const html = `
    <p>Hola,</p>
    <p>Has solicitado restablecer tu contraseña en KOVO.</p>
    <p><a href="${escapeAttr(opts.resetUrl)}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">Restablecer contraseña</a></p>
    <p style="font-size:13px;color:#666;">O copia esta URL:<br/><span style="word-break:break-all;">${escapeHtml(opts.resetUrl)}</span></p>
    <p style="font-size:13px;color:#666;">Si no fuiste tú, ignora este correo.</p>
    <p>— KOVO</p>
  `;

  return sendTransactionalEmail({ to: opts.to, subject, text, html });
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;');
}

module.exports = {
  getPublicAppUrl,
  getMailTransportInfo,
  isMailConfigured,
  sendInvitationEmail,
  sendPasswordResetEmail,
  sendWelcomeEmail,
  sendAccessActiveEmail,
  sendAccessReminderEmail,
  sendIntegrationPurgeWarningEmail,
};

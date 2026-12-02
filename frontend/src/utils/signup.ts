/** Id del formulario de registro en /register. */
export const SIGNUP_FORM_ID = 'kovo-auth-form-anchor';

/**
 * Si ya estamos en /register, baja hasta el formulario y pone el cursor en el primer campo.
 * Devuelve true si lo hizo (así el botón no intenta navegar a la misma página).
 */
export function scrollToSignupFormIfHere(): boolean {
  if (typeof window === 'undefined' || window.location.pathname !== '/register') return false;
  const el = document.getElementById(SIGNUP_FORM_ID);
  if (!el) return false;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  return true;
}

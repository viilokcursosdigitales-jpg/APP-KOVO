import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { apiFetch } from '../auth/api';
import { ds } from '../design-system/ds';

/** Marca puesta al iniciar sesión o abrir Kovo: decidir cuál es la primera vista. */
export const CHOOSE_COMPANY_KEY = 'kovo_elegir';

/** Con dos o más empresas se entra al Panel; con una sola, directo a ella. */
export function EntryGate({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  useEffect(() => {
    let alive = true;
    const done = () => {
      sessionStorage.removeItem(CHOOSE_COMPANY_KEY);
      onDone();
    };
    // Quien llegó con un destino concreto (unirse con código, volver de un pago) sigue ahí.
    if (pathname === '/unirse' || /[?&]pag(o|ar)=/.test(search)) {
      done();
      return;
    }
    apiFetch(`/api/organizations?_=${Date.now()}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('organizations');
        const j = (await r.json()) as { organizations?: unknown[] };
        if (!alive) return;
        if ((j.organizations || []).length > 1) navigate('/panel', { replace: true });
        done();
      })
      .catch(() => alive && done());
    return () => {
      alive = false;
    };
  }, []);

  return <div style={{ minHeight: '100vh', background: ds.bgApp }} />;
}

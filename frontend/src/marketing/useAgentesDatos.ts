import { useCallback, useEffect, useState } from 'react';
import { getJson } from '../control/api';
import { sendJson } from '../fisico/data';
import { AGENTES_API, type Datos } from './agentes';

/**
 * Datos del Sistema agéntico de la empresa activa. Se vuelven a leer al volver a la ventana.
 * Las lecturas van de una en una para no agotar las conexiones de la base.
 */
export function useAgentesDatos() {
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let off = false;
    let leyendo = false;
    const leer = () => {
      if (leyendo) return Promise.resolve();
      leyendo = true;
      return getJson<Datos>(`${AGENTES_API}?t=${Date.now()}`, 'No se pudo abrir el Sistema agéntico')
        .then((r) => {
          if (off) return;
          setD(r);
          setError('');
        })
        .catch((e: Error) => !off && setError(e.message))
        .finally(() => {
          leyendo = false;
        });
    };
    void leer();
    const onFocus = () => void leer();
    window.addEventListener('focus', onFocus);
    return () => {
      off = true;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  /** Manda un cambio y guarda lo que devuelve el servidor. Devuelve false si falló (y avisa con alFallar o en `error`). */
  const enviar = useCallback(async (path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown, alFallar?: (m: string) => void) => {
    try {
      setD(await sendJson<Datos>(`${AGENTES_API}${path}`, method, body));
      setError('');
      return true;
    } catch (e) {
      const m = (e as Error).message;
      if (alFallar) alFallar(m);
      else setError(m);
      return false;
    }
  }, []);

  return { d, setD, error, setError, enviar };
}

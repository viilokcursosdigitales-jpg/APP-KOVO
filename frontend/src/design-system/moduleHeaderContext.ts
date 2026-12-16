import { createContext, useContext, useLayoutEffect } from 'react';

export type ModuleHeaderText = { title: string; subtitle?: string };

export type ModuleHeaderApi = {
  /** Sitio del encabezado donde van los botones del módulo. */
  slot: HTMLElement | null;
  register: (text: ModuleHeaderText | null) => void;
};

export const ModuleHeaderContext = createContext<ModuleHeaderApi | null>(null);

/** Manda el título de la página al encabezado delgado. Devuelve null fuera de la app. */
export function useModuleHeader(title: string, subtitle?: string): ModuleHeaderApi | null {
  const api = useContext(ModuleHeaderContext);
  const register = api?.register;
  useLayoutEffect(() => {
    if (!register) return;
    register({ title, subtitle });
    return () => register(null);
  }, [register, title, subtitle]);
  return api;
}

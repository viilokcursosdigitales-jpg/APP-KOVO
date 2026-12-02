import { useEffect, useState } from 'react';
import { apiFetch } from '../auth/api';

/** Se lanza al cambiar el logo para que el menú lateral lo recargue. */
export const BRANDING_UPDATED_EVENT = 'kovo:branding-updated';

export type OrgBranding = { name: string | null; logo_data_url: string | null; has_own_logo: boolean };

export async function fetchOrgBranding(): Promise<OrgBranding | null> {
  try {
    const r = await apiFetch(`/api/organization/branding?_=${Date.now()}`);
    if (!r.ok) return null;
    return (await r.json()) as OrgBranding;
  } catch {
    return null;
  }
}

/** Logo y nombre de la empresa del usuario (se refresca al subir un logo nuevo). */
export function useOrgBranding(organizationId: number | null | undefined): OrgBranding | null {
  const [branding, setBranding] = useState<OrgBranding | null>(null);

  useEffect(() => {
    if (!organizationId) return undefined;
    let alive = true;
    const load = () => {
      fetchOrgBranding().then((b) => {
        if (alive) setBranding(b);
      });
    };
    load();
    window.addEventListener(BRANDING_UPDATED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(BRANDING_UPDATED_EVENT, load);
    };
  }, [organizationId]);

  return organizationId ? branding : null;
}

/** Reduce la imagen a un cuadrado de `size` px (fondo transparente) y la devuelve como PNG en data URL. */
export function resizeLogoFile(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(size / img.width, size / img.height, 1);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen'));
    };
    img.src = url;
  });
}

export function orgInitials(name: string | null | undefined): string {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return 'K';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}

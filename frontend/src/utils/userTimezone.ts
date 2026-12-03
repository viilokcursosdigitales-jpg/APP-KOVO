/** Zona horaria IANA del dispositivo (p. ej. «America/Bogota»); null si el navegador no la da. */
export function deviceTimezone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && typeof tz === 'string' ? tz : null;
  } catch {
    return null;
  }
}

/** Zonas más habituales para el selector (países hispanohablantes, España y EE. UU.). */
export const COMMON_TIMEZONES: Array<{ id: string; label: string }> = [
  { id: 'America/Bogota', label: 'Colombia (Bogotá)' },
  { id: 'America/Mexico_City', label: 'México (Ciudad de México)' },
  { id: 'America/Cancun', label: 'México (Cancún)' },
  { id: 'America/Monterrey', label: 'México (Monterrey)' },
  { id: 'America/Chihuahua', label: 'México (Chihuahua)' },
  { id: 'America/Hermosillo', label: 'México (Sonora)' },
  { id: 'America/Tijuana', label: 'México (Tijuana)' },
  { id: 'America/Panama', label: 'Panamá' },
  { id: 'America/Guayaquil', label: 'Ecuador (continental)' },
  { id: 'Pacific/Galapagos', label: 'Ecuador (Galápagos)' },
  { id: 'America/Lima', label: 'Perú (Lima)' },
  { id: 'America/Santiago', label: 'Chile (Santiago)' },
  { id: 'America/Punta_Arenas', label: 'Chile (Magallanes)' },
  { id: 'America/Asuncion', label: 'Paraguay (Asunción)' },
  { id: 'America/Caracas', label: 'Venezuela (Caracas)' },
  { id: 'America/Argentina/Buenos_Aires', label: 'Argentina (Buenos Aires)' },
  { id: 'America/Guatemala', label: 'Guatemala' },
  { id: 'America/Costa_Rica', label: 'Costa Rica' },
  { id: 'America/El_Salvador', label: 'El Salvador' },
  { id: 'America/Tegucigalpa', label: 'Honduras' },
  { id: 'America/Managua', label: 'Nicaragua' },
  { id: 'America/Santo_Domingo', label: 'República Dominicana' },
  { id: 'America/Puerto_Rico', label: 'Puerto Rico' },
  { id: 'America/Havana', label: 'Cuba' },
  { id: 'America/La_Paz', label: 'Bolivia' },
  { id: 'America/Montevideo', label: 'Uruguay' },
  { id: 'Europe/Madrid', label: 'España (península)' },
  { id: 'Atlantic/Canary', label: 'España (Canarias)' },
  { id: 'America/New_York', label: 'EE. UU. (Este)' },
  { id: 'America/Chicago', label: 'EE. UU. (Centro)' },
  { id: 'America/Denver', label: 'EE. UU. (Montaña)' },
  { id: 'America/Phoenix', label: 'EE. UU. (Arizona)' },
  { id: 'America/Los_Angeles', label: 'EE. UU. (Pacífico)' },
  { id: 'UTC', label: 'UTC' },
];

export function timezoneLabel(id: string | null | undefined): string {
  if (!id) return '';
  const hit = COMMON_TIMEZONES.find((z) => z.id === id);
  return hit ? `${hit.label} · ${id}` : id;
}

import { AREA_ICONS, iconKey } from './areaIcons';

const TAB_ICONS: Record<string, string[]> = {
  arbol: ['M10.500 3h3a1.500 1.500 0 0 1 1.500 1.500v2A1.500 1.500 0 0 1 13.500 8h-3A1.500 1.500 0 0 1 9 6.500v-2A1.500 1.500 0 0 1 10.500 3z', 'M4 16h3a1.500 1.500 0 0 1 1.500 1.500v2A1.500 1.500 0 0 1 7 21H4a1.500 1.500 0 0 1-1.500-1.500v-2A1.500 1.500 0 0 1 4 16z', 'M17 16h3a1.500 1.500 0 0 1 1.500 1.500v2A1.500 1.500 0 0 1 20 21h-3a1.500 1.500 0 0 1-1.500-1.500v-2A1.500 1.500 0 0 1 17 16z', 'M12 8v4M5.500 16v-4h13v4'],
  lista: ['M9 6h12M9 12h12M9 18h12M3.500 6h.01M3.500 12h.01M3.500 18h.01'],
  persona: ['M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8', 'M4 21a8 8 0 0 1 16 0'],
};

function Svg({ paths, size }: { paths: string[]; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flex: 'none' }}>
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function TabIcon({ view }: { view: string }) {
  return <Svg paths={TAB_ICONS[view] || []} size={17} />;
}

/** Icono de un área dentro de un cuadro suave. Un emoji que no tenga equivalente se muestra tal cual. */
export function AreaIcon({ value, size = 38 }: { value: string; size?: number }) {
  const icon = AREA_ICONS.find((i) => i.key === iconKey(value));
  return (
    <span aria-hidden style={{ width: size, height: size, flex: 'none', borderRadius: Math.round(size * 0.32), background: 'rgba(255,255,255,.18)', border: '1px solid rgba(255,255,255,.35)', display: 'grid', placeItems: 'center', color: '#fff', fontSize: Math.round(size * 0.55) }}>
      {icon ? <Svg paths={icon.paths} size={Math.round(size * 0.6)} /> : value}
    </span>
  );
}

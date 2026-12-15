import type { Funnel } from './api';
import { avatarColor, FUNNEL_INFO, initials } from './cards';

/** Logo de la red social (Instagram, Facebook, TikTok o YouTube). */
export function NetworkLogo({ network, size = 28 }: { network: string; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 32 32', role: 'img' as const, style: { flex: 'none' as const } };
  if (network === 'instagram')
    return (
      <svg {...common} aria-label="Instagram">
        <defs>
          <linearGradient id="kv-ig-grad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#feda75" />
            <stop offset=".35" stopColor="#fa7e1e" />
            <stop offset=".6" stopColor="#d62976" />
            <stop offset="1" stopColor="#4f5bd5" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="url(#kv-ig-grad)" />
        <rect x="7.5" y="7.5" width="17" height="17" rx="5" fill="none" stroke="#fff" strokeWidth="2" />
        <circle cx="16" cy="16" r="4.2" fill="none" stroke="#fff" strokeWidth="2" />
        <circle cx="21.3" cy="10.7" r="1.2" fill="#fff" />
      </svg>
    );
  if (network === 'facebook')
    return (
      <svg {...common} aria-label="Facebook">
        <circle cx="16" cy="16" r="16" fill="#1877f2" />
        <path d="M17.6 26v-8.4h2.8l.5-3.3h-3.3v-2.1c0-.9.4-1.7 1.8-1.7h1.6V7.6s-1.3-.2-2.5-.2c-2.6 0-4.2 1.6-4.2 4.4v2.5h-2.8v3.3h2.8V26z" fill="#fff" />
      </svg>
    );
  if (network === 'tiktok') {
    const d = 'M17.5 7h2.9c.2 1.9 1.4 3.4 3.3 3.6v3c-1.2 0-2.3-.4-3.3-1v6.1a5.2 5.2 0 1 1-5.2-5.2c.3 0 .6 0 .9.1v3.1a2.2 2.2 0 1 0 1.4 2.1z';
    return (
      <svg {...common} aria-label="TikTok">
        <rect width="32" height="32" rx="9" fill="#111" />
        <path d={d} fill="#25f4ee" transform="translate(-.8 -.6)" />
        <path d={d} fill="#fe2c55" transform="translate(.8 .6)" />
        <path d={d} fill="#fff" />
      </svg>
    );
  }
  if (network === 'youtube')
    return (
      <svg {...common} aria-label="YouTube">
        <rect x="1" y="6" width="30" height="20" rx="6" fill="#ff0000" />
        <path d="M13 11.5v9l8-4.5z" fill="#fff" />
      </svg>
    );
  return null;
}

/** Foto de la persona en círculo; sin foto, sus iniciales. */
export function Avatar({ id, name, photo, size = 30 }: { id: number; name: string; photo: string | null; size?: number }) {
  const ring = { width: size, height: size, borderRadius: '50%', flex: 'none' as const, border: '2px solid #fff', boxShadow: '0 0 0 1px #d4dae5' };
  if (photo) return <img src={photo} alt={name} draggable={false} style={{ ...ring, objectFit: 'cover' }} />;
  return (
    <span aria-label={name} style={{ ...ring, display: 'grid', placeItems: 'center', background: avatarColor(id), color: '#fff', fontSize: Math.round(size * 0.37), fontWeight: 800 }}>
      {initials(name)}
    </span>
  );
}

export function FunnelTag({ funnel }: { funnel: Funnel }) {
  const f = FUNNEL_INFO[funnel] || FUNNEL_INFO.atraer;
  return <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 9, background: f.tagBg, color: f.tagText }}>{f.label}</span>;
}

import type { CSSProperties } from 'react';
import { IconBolt, IconBrandWhatsapp, IconChartLine, IconCompass, IconFileText, IconPencil, IconShieldCheck, IconSpeakerphone, IconUser } from '@tabler/icons-react';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import type { Datos, Paso, TipoPaso } from '../../marketing/agentes';

const LOOK: Record<string, { color: string; Icon: typeof IconCompass }> = {
  estratega: { color: '#2f6fe4', Icon: IconCompass },
  contenido: { color: '#7c4ddb', Icon: IconPencil },
  whatsapp: { color: '#1f9d55', Icon: IconBrandWhatsapp },
  anuncios: { color: '#e08a14', Icon: IconSpeakerphone },
  analista: { color: '#0696be', Icon: IconChartLine },
  auditor: { color: '#e0457b', Icon: IconShieldCheck },
};

export const look = (slug: string) => LOOK[slug] || { color: '#2f6fe4', Icon: IconCompass };

export const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 };

export const primary: CSSProperties = { ...soft, background: ds.brand, borderColor: ds.brand, color: ds.textOnBrand };

export const muted: CSSProperties = { fontSize: 12.5, color: ds.textSecondary, lineHeight: 1.45 };

export const label: CSSProperties = { display: 'grid', gap: 6, fontSize: 12, fontWeight: 600, color: ds.textSecondary };

export const h2: CSSProperties = { margin: '0 0 10px', fontSize: 15.5, fontWeight: 700, color: ds.textPrimary };

export const fila: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: `1px solid ${ds.borderCard}`, fontSize: 13, flexWrap: 'wrap' };

export const pill = (ok?: boolean): CSSProperties => ({ fontSize: 11.5, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: ok ? ds.successBg : ds.bgSubtle, color: ok ? ds.successText : ds.textSecondary, whiteSpace: 'nowrap' });

export const fecha = (iso: string) => new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const TIPO_LOOK: Record<TipoPaso, { nombre: string; color: string; fondo: string; Icon: typeof IconCompass }> = {
  tu: { nombre: 'Tú', color: '#BA7517', fondo: '#fbf1dc', Icon: IconUser },
  auto: { nombre: 'Automático', color: '#5f6b7a', fondo: ds.bgSubtle, Icon: IconBolt },
  agente: { nombre: 'Agente', color: '#7c4ddb', fondo: '#f1ecfc', Icon: IconPencil },
  entregable: { nombre: 'Entregable', color: '#0c9a72', fondo: '#e0f6ee', Icon: IconFileText },
};

export const AREA_ICON: Record<string, typeof IconCompass> = { whatsapp: IconBrandWhatsapp, contenido: IconPencil, anuncios: IconSpeakerphone, estrategia: IconCompass };

export const SEMAFORO = { verde: '#1f9d55', amarillo: '#e08a14', rojo: '#d23c3c' } as const;

export const quienDe = (d: Datos) => (p: Paso) => (p.tipo === 'tu' ? 'Tú' : p.tipo === 'auto' ? 'Automático' : p.tipo === 'entregable' ? 'Entregable' : d.agentes.find((a) => a.slug === p.slug)?.nombre || p.slug || 'Agente');

export const apagadosDe = (d: Datos, pasos: Paso[]) => [...new Set(pasos.filter((p) => p.tipo === 'agente').map((p) => d.agentes.find((a) => a.slug === p.slug)).filter((a) => !a || !a.activo).map((a) => (a ? a.nombre : 'un agente')))];

export type AccionTarea = 'empezar' | 'enviar' | 'aprobar' | 'cambiar' | 'terminar';

export type Plan = { clave: string; nombre: string; descripcion: string; pasos: Paso[] };

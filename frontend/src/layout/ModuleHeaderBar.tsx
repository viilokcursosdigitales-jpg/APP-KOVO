import { ds } from '../design-system/ds';
import { LineIcon } from '../design-system/LineIcon';
import type { ModuleHeaderText } from '../design-system/moduleHeaderContext';
import { AREA_STYLE } from './menuAreas';
import type { ModuleHeaderMeta } from './moduleHeaderMeta';

/** Encabezado delgado de los módulos: icono del área, título, frase y botones a la derecha. */
export function ModuleHeaderBar({
  meta,
  text,
  mobile,
  slotRef,
}: {
  meta: ModuleHeaderMeta | null;
  text: ModuleHeaderText | null;
  mobile: boolean;
  slotRef: (el: HTMLElement | null) => void;
}) {
  const area = AREA_STYLE[meta?.area ?? 'configuracion'] ?? AREA_STYLE.configuracion;
  const title = text?.title || meta?.title || '';
  const subtitle = text ? text.subtitle : meta?.sub;
  return (
    <header
      className="kv-module-header"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '10px 13px',
        minHeight: 70,
        padding: mobile ? '13px 16px 10px' : '13px 24px 10px',
        background: ds.bgCard,
        borderBottom: `1px solid ${ds.borderCard}`,
        boxShadow: `inset 0 3px 0 ${area.c}`,
      }}
    >
      <span
        aria-hidden
        style={{
          width: 42,
          height: 42,
          flexShrink: 0,
          borderRadius: 13,
          display: 'grid',
          placeItems: 'center',
          color: '#fff',
          background: `linear-gradient(135deg, ${area.c}, ${area.c2})`,
          boxShadow: `0 6px 14px ${area.c}4d`,
        }}
      >
        <LineIcon name={area.icon} size={22} />
      </span>
      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: 19, fontWeight: 700, lineHeight: 1.2, color: ds.textPrimary }}>{title}</h1>
        {subtitle ? <p style={{ margin: '2px 0 0', fontSize: 12, color: ds.textSecondary }}>{subtitle}</p> : null}
      </div>
      <div ref={slotRef} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8, maxWidth: '100%' }} />
    </header>
  );
}

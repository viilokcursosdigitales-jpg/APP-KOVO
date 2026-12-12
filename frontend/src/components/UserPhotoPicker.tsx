import { useRef, useState } from 'react';
import { ds } from '../design-system/ds';
import { orgInitials, resizeLogoFile } from '../utils/orgBranding';

/** Foto redonda del usuario; sin foto, sus iniciales. */
export function UserPhoto({ photo, name, size = 64 }: { photo: string | null | undefined; name: string; size?: number }) {
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        overflow: 'hidden',
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: ds.brandBg,
        color: ds.brand,
        fontWeight: 700,
        fontSize: Math.round(size * 0.32),
        border: `1px solid ${ds.borderCard}`,
      }}
    >
      {photo ? <img src={photo} alt={`Foto de ${name}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : orgInitials(name)}
    </span>
  );
}

/** Elegir, cambiar o quitar la foto. */
export function UserPhotoPicker({
  photo,
  name,
  disabled,
  onChange,
}: {
  photo: string | null;
  name: string;
  disabled?: boolean;
  onChange: (photo: string | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      setError('Usa una imagen PNG, JPG o WebP.');
      return;
    }
    try {
      onChange(await resizeLogoFile(file));
      setError('');
    } catch {
      setError('No se pudo leer la imagen.');
    }
  };

  const link = { padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 13, fontWeight: 600 } as const;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <UserPhoto photo={photo} name={name || '?'} size={64} />
      <div>
        <div style={{ display: 'flex', gap: 14 }}>
          <button type="button" disabled={disabled} onClick={() => fileRef.current?.click()} style={{ ...link, color: ds.brand }}>
            {photo ? 'Cambiar foto' : 'Subir foto'}
          </button>
          {photo ? (
            <button type="button" disabled={disabled} onClick={() => onChange(null)} style={{ ...link, color: ds.textMuted }}>
              Quitar
            </button>
          ) : null}
        </div>
        {error ? <p style={{ margin: '6px 0 0', fontSize: 12, color: ds.dangerText }}>{error}</p> : null}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}

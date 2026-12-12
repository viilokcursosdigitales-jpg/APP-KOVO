import type { CSSProperties } from 'react';
import {
  BUSINESS_MODEL_IDS,
  BUSINESS_MODELS,
  PHYSICAL_VARIANT_IDS,
  PHYSICAL_VARIANTS,
  type BusinessModelChoice,
} from '../businessModels';
import { ds } from '../design-system/ds';

/**
 * Elige el modelo de negocio y, en productos físicos, si es dropshipping o producto propio.
 * Se usa al registrarse, al crear una empresa y en Configuración.
 */
export function BusinessModelPicker({
  value,
  onChange,
  disabled,
  minColumnWidth = 200,
  compact,
}: {
  value: BusinessModelChoice | null;
  onChange: (next: BusinessModelChoice) => void;
  disabled?: boolean;
  minColumnWidth?: number;
  /** Solo los nombres, sin descripción. */
  compact?: boolean;
}) {
  const grid: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: `repeat(auto-fill, minmax(${minColumnWidth}px, 1fr))`,
    gap: 8,
  };

  const card = (active: boolean): CSSProperties => ({
    textAlign: 'left',
    padding: '10px 12px',
    borderRadius: 10,
    border: `1px solid ${active ? ds.brand : ds.borderCard}`,
    background: active ? ds.brandBg : ds.bgCard,
    cursor: disabled ? 'wait' : 'pointer',
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
    font: 'inherit',
  });

  const title = (active: boolean): CSSProperties => ({
    fontSize: 13,
    fontWeight: 600,
    color: active ? ds.brand : ds.textPrimary,
  });

  const desc: CSSProperties = { fontSize: 12, color: ds.textSecondary, lineHeight: 1.4, fontWeight: 400 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div role="radiogroup" aria-label="Modelo de negocio" style={grid}>
        {BUSINESS_MODEL_IDS.map((id) => {
          const active = value?.model === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() =>
                onChange({
                  model: id,
                  variant: id === 'fisico' ? (value?.model === 'fisico' ? value.variant : null) : null,
                })
              }
              style={card(active)}
            >
              <span style={title(active)}>{BUSINESS_MODELS[id].label}</span>
              {compact ? null : <span style={desc}>{BUSINESS_MODELS[id].description}</span>}
            </button>
          );
        })}
      </div>

      {value?.model === 'fisico' ? (
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: ds.textPrimary, marginBottom: 8 }}>
            ¿Cómo trabajas tus productos?
          </div>
          <div role="radiogroup" aria-label="Tipo de producto físico" style={grid}>
            {PHYSICAL_VARIANT_IDS.map((id) => {
              const active = value.variant === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={disabled}
                  onClick={() => onChange({ model: 'fisico', variant: id })}
                  style={card(active)}
                >
                  <span style={title(active)}>{PHYSICAL_VARIANTS[id].label}</span>
                  {compact ? null : <span style={desc}>{PHYSICAL_VARIANTS[id].description}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

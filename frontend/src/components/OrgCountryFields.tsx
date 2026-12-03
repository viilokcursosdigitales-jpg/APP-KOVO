import { ds } from '../design-system/ds';
import { CURRENCY_NAMES, findOrgCountry, ORG_COUNTRIES } from '../utils/orgCurrency';

/**
 * País (obligatorio) y moneda de una empresa. La moneda sale del país; si el país
 * usa dos monedas (Venezuela) se elige entre ellas.
 */
export function CountryCurrencyFields({
  country,
  currency,
  onChange,
  disabled,
  centered,
}: {
  country: string;
  currency: string;
  onChange: (country: string, currency: string) => void;
  disabled?: boolean;
  centered?: boolean;
}) {
  const info = findOrgCountry(country);
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <style>{`
        .kovo-country-select:focus { border-color: ${ds.brand} !important; box-shadow: 0 0 0 3px ${ds.brandBg}; outline: none; }
        .kovo-currency-chip { transition: border-color 0.16s ease, background 0.16s ease; }
        .kovo-currency-chip:hover:not(:disabled) { border-color: ${ds.brand} !important; }
      `}</style>
      <select
        className="kovo-country-select"
        aria-label="País de la empresa"
        value={country}
        disabled={disabled}
        required
        onChange={(e) => {
          const next = findOrgCountry(e.target.value);
          onChange(next?.code ?? '', next?.currencies[0] ?? '');
        }}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: '11px 14px',
          borderRadius: 10,
          border: `1px solid ${ds.borderCard}`,
          background: ds.bgCard,
          color: country ? ds.textPrimary : ds.textMuted,
          fontSize: 14,
          fontFamily: ds.font,
          textAlign: centered ? 'center' : 'left',
          textAlignLast: centered ? 'center' : 'left',
          cursor: disabled ? 'default' : 'pointer',
          transition: 'border-color 0.16s ease, box-shadow 0.16s ease',
        }}
      >
        <option value="" disabled>
          País de la empresa
        </option>
        {ORG_COUNTRIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </select>

      {info ? (
        info.currencies.length > 1 ? (
          <div style={{ display: 'flex', gap: 8, justifyContent: centered ? 'center' : 'flex-start', flexWrap: 'wrap' }}>
            {info.currencies.map((cur) => {
              const on = cur === currency;
              return (
                <button
                  key={cur}
                  type="button"
                  className="kovo-currency-chip"
                  disabled={disabled}
                  aria-pressed={on}
                  onClick={() => onChange(info.code, cur)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 999,
                    border: `1.5px solid ${on ? ds.brand : ds.borderCard}`,
                    background: on ? ds.brandBg : ds.bgCard,
                    color: on ? ds.brand : ds.textSecondary,
                    fontSize: 13,
                    fontWeight: 600,
                    fontFamily: ds.font,
                    cursor: disabled ? 'default' : 'pointer',
                  }}
                >
                  {cur} · {CURRENCY_NAMES[cur] ?? cur}
                </button>
              );
            })}
          </div>
        ) : (
          <p
            style={{
              margin: 0,
              fontSize: 13,
              color: ds.textMuted,
              textAlign: centered ? 'center' : 'left',
            }}
          >
            Moneda: <strong style={{ color: ds.textPrimary }}>{currency}</strong> · {CURRENCY_NAMES[currency] ?? currency}
          </p>
        )
      ) : null}
    </div>
  );
}

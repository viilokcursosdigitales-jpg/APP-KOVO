import { useMemo, useState } from 'react';
import { ds } from '../../design-system/ds';
import { sendJson } from '../../fisico/data';
import { inputSt, td, th } from '../../fisico/format';
import { Pill } from '../../fisico/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { PAY_KIND_LABEL, autoKind, ruleKey, type PayRules, type Sale } from '../../whop/whopModels';
import { panel, small } from '../../whop/whopShared';

import { PAY_RULES_PATH as base } from './payRules';

type Opt = '' | 'anticipo' | 'final' | 'completo';

/** Productos y planes de Whop con pagos, y el tipo de pago que el usuario fija para cada uno. */
export default function TipoPagoCard({ sales, rules, onChange }: { sales: Sale[]; rules: PayRules; onChange: (r: PayRules) => void }) {
  const canEdit = useCanEdit();
  const [error, setError] = useState('');
  const rows = useMemo(() => {
    const m = new Map<string, { product: string; plan: string; n: number }>();
    for (const s of sales) {
      if (s.recurring) continue;
      const plan = (s.plan_title || '').trim();
      const k = ruleKey(s.productName, plan);
      const cur = m.get(k) || { product: s.productName, plan, n: 0 };
      cur.n += 1;
      m.set(k, cur);
    }
    return [...m.values()].sort((a, b) => a.product.localeCompare(b.product) || a.plan.localeCompare(b.plan));
  }, [sales]);
  if (!rows.length) return null;

  const pick = async (product: string, plan: string, kind: Opt) => {
    setError('');
    const k = ruleKey(product, plan);
    const prev = rules;
    const next = { ...rules };
    if (kind) next[k] = kind;
    else delete next[k];
    onChange(next);
    try {
      await sendJson(base, 'PUT', { product, plan, kind });
    } catch (e) {
      onChange(prev);
      setError((e as Error).message || 'No se pudo guardar');
    }
  };

  return (
    <div style={{ ...panel, marginTop: 16 }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>Tipo de pago de cada producto</div>
      <p style={{ ...small, margin: '2px 0 12px' }}>
        Dile a KOVO cómo se cobra cada producto de Whop. Por defecto lo deduce por el nombre y por el orden de los pagos. Lo que elijas aquí manda y se aplica a todos sus pagos.
      </p>
      {error ? <p style={{ color: ds.dangerText, fontSize: 13, margin: '0 0 8px' }}>{error}</p> : null}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={th}>Producto de Whop</th>
              <th style={th}>Plan</th>
              <th style={th}>Pagos</th>
              <th style={th}>Tipo de pago</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const fixed = rules[ruleKey(r.product, r.plan)] || '';
              const auto = autoKind(r.product, r.plan);
              return (
                <tr key={`${r.product}|${r.plan}`}>
                  <td style={{ ...td, fontWeight: 600, color: ds.textPrimary }}>{r.product}</td>
                  <td style={td}>{r.plan || '—'}</td>
                  <td style={td}>{r.n}</td>
                  <td style={td}>
                    <select
                      aria-label={`Tipo de pago de ${r.product} ${r.plan}`}
                      style={{ ...inputSt, width: 'auto', minWidth: 190 }}
                      value={fixed}
                      disabled={!canEdit}
                      onChange={(e) => void pick(r.product, r.plan, e.target.value as Opt)}
                    >
                      <option value="">Automático · {auto ? PAY_KIND_LABEL[auto] : 'por orden'}</option>
                      <option value="anticipo">Anticipo</option>
                      <option value="final">Pago final</option>
                      <option value="completo">Pago completo</option>
                    </select>
                    {!fixed && !auto ? (
                      <span style={{ marginLeft: 8 }}>
                        <Pill tone="warn">Sin nombre claro</Pill>
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

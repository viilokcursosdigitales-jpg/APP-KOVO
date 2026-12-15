import { getJson } from '../../control/api';
import { ruleKey, type PayRules } from '../../whop/whopModels';

export const PAY_RULES_PATH = '/api/whop-data/pay-rules';

export const loadPayRules = () =>
  getJson<{ rules: { product: string; plan: string; kind: 'anticipo' | 'final' | 'completo' }[] }>(PAY_RULES_PATH, 'No se pudieron leer los tipos de pago').then(
    (j) => Object.fromEntries(j.rules.map((r) => [ruleKey(r.product, r.plan), r.kind])) as PayRules,
  );

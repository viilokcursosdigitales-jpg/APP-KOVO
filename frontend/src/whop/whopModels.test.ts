import { describe, expect, it } from 'vitest';
import { autoKind, buildProjects, ruleKey, type Sale } from './whopModels';

const sale = (o: Partial<Sale>): Sale => ({
  id: 'p1', membership_id: null, status: 'paid', amount: 368, currency: 'USD', created_at: '2026-12-15T10:00:00Z', failure_message: null,
  customer: 'Ana', customerEmail: 'a@x.com', customerKey: 'u1', productName: 'Servicio de AutoEcom', plan_title: '$368.00', recurring: false, ...o,
});

describe('tipo de pago por producto', () => {
  it('sin regla, un pago único sin nombre claro se toma como anticipo', () => {
    const p = buildProjects([sale({})]);
    expect(p[0].status).toBe('esperando');
    expect(p[0].payments[0].kind).toBe('anticipo');
  });
  it('con regla «completo» el proyecto queda pagado', () => {
    const p = buildProjects([sale({})], { [ruleKey('Servicio de AutoEcom', '$368.00')]: 'completo' });
    expect(p[0].status).toBe('pagado');
    expect(p[0].final?.kind).toBe('completo');
  });
  it('la regla manda sobre el nombre', () => {
    const p = buildProjects([sale({ plan_title: 'Anticipo 50 %' })], { [ruleKey('Servicio de AutoEcom', 'Anticipo 50 %')]: 'completo' });
    expect(p[0].status).toBe('pagado');
  });
  it('la regla de otro plan no afecta', () => {
    const p = buildProjects([sale({})], { [ruleKey('Servicio de AutoEcom', '$500.00')]: 'completo' });
    expect(p[0].status).toBe('esperando');
  });
  it('autoKind deduce por el nombre', () => {
    expect(autoKind('Sistema Raíz', 'Anticipo 50 %')).toBe('anticipo');
    expect(autoKind('Sistema Raíz', 'Pago final')).toBe('final');
    expect(autoKind('Servicio', '$368.00')).toBeNull();
  });
});

import { ModuleKey as M } from './module-keys';
import { suggestPlans } from './upsell';

const plan = (
  slug: string,
  sortOrder: number,
  modules: M[],
  isActive = true,
) => ({
  slug,
  name: slug.toUpperCase(),
  sortOrder,
  modules,
  isActive,
});

describe('suggestPlans', () => {
  const plans = [
    plan('completo', 40, Object.values(M)),
    plan('essencial', 10, [M.CAIXA, M.PDV, M.ESTOQUE, M.NFCE]),
    plan('servicos', 30, [
      M.CAIXA,
      M.ESTOQUE,
      M.SERVICOS,
      M.NFSE,
      M.RECORRENCIA,
    ]),
    plan('velho', 5, [M.SERVICOS, M.NFSE], false),
  ];
  const effective = new Set([M.CAIXA, M.PDV, M.ESTOQUE, M.NFCE]);

  it('lowest sortOrder active plan containing the module and its dependencies', () => {
    const s = suggestPlans(plans, effective);
    expect(s[M.SERVICOS]).toEqual({ slug: 'servicos', name: 'SERVICOS' });
    expect(s[M.NFSE]).toEqual({ slug: 'servicos', name: 'SERVICOS' });
    expect(s[M.FINANCEIRO]).toEqual({ slug: 'completo', name: 'COMPLETO' });
  });

  it('omits effective modules and ignores inactive plans', () => {
    const s = suggestPlans(plans, effective);
    expect(M.PDV in s).toBe(false);
    expect(s[M.SERVICOS]?.slug).not.toBe('velho');
  });

  it('null when no active plan offers it (dependencies included)', () => {
    const s = suggestPlans([plan('so-nfse', 1, [M.NFSE])], new Set());
    expect(s[M.NFSE]).toBeNull();
  });
});

import { effectiveModules, effectiveSet } from './effective-modules';
import { ModuleKey as M } from './module-keys';

const eff = (plan: M[], ov: { module: M; enabled: boolean }[]) =>
  [...effectiveSet(effectiveModules(plan, ov))].sort();

describe('effectiveModules', () => {
  it('plan only', () => {
    const s = effectiveModules([M.CAIXA, M.PDV], []);
    expect(s.get(M.PDV)).toBe('plano');
    expect(s.get(M.NFSE)).toBe('off');
  });

  it('add-on and removed', () => {
    const s = effectiveModules(
      [M.CAIXA, M.PDV],
      [
        { module: M.ESTOQUE, enabled: true },
        { module: M.PDV, enabled: false },
      ],
    );
    expect(s.get(M.ESTOQUE)).toBe('addon');
    expect(s.get(M.PDV)).toBe('removido');
  });

  it('AC9: override off on a plan module', () => {
    const s = effectiveModules(
      [M.FINANCEIRO, M.COBRANCA],
      [{ module: M.COBRANCA, enabled: false }],
    );
    expect(s.get(M.COBRANCA)).toBe('removido');
    expect(s.get(M.FINANCEIRO)).toBe('plano');
  });

  it('AC10: add-on without its dependency is inativo_dependencia', () => {
    const s = effectiveModules([], [{ module: M.COBRANCA, enabled: true }]);
    expect(s.get(M.COBRANCA)).toBe('inativo_dependencia');
  });

  it('prunes transitively (nfce -> pdv -> caixa)', () => {
    const s = effectiveModules(
      [M.PDV, M.NFCE],
      [{ module: M.CAIXA, enabled: false }],
    );
    expect(s.get(M.PDV)).toBe('inativo_dependencia');
    expect(s.get(M.NFCE)).toBe('inativo_dependencia');
  });

  it('legado: no plan, overrides decide', () => {
    expect(
      eff(
        [],
        [M.PDV, M.CAIXA, M.ESTOQUE, M.NFCE].map((module) => ({
          module,
          enabled: true,
        })),
      ),
    ).toEqual([M.CAIXA, M.ESTOQUE, M.NFCE, M.PDV].sort());
  });
});

import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  assertToggleAllowed,
  DEFAULT_MODULES,
  MODULE_DEPENDENCIES,
  ModuleKey as K,
} from './module-keys';

const on = (...keys: K[]) => new Set(keys);

describe('assertToggleAllowed', () => {
  it('rejects enabling a module without its dependency (400)', () => {
    expect(() => assertToggleAllowed(on(K.CAIXA), K.NFCE, true)).toThrow(
      BadRequestException,
    );
    expect(() => assertToggleAllowed(on(), K.NFSE, true)).toThrow(
      BadRequestException,
    );
    expect(() => assertToggleAllowed(on(K.PDV), K.PDV, true)).toThrow(
      BadRequestException,
    );
  });

  it('allows enabling once dependencies are on', () => {
    expect(() =>
      assertToggleAllowed(on(K.SERVICOS), K.NFSE, true),
    ).not.toThrow();
    expect(() => assertToggleAllowed(on(K.CAIXA), K.PDV, true)).not.toThrow();
    expect(() => assertToggleAllowed(on(), K.SERVICOS, true)).not.toThrow();
  });

  it('rejects disabling a module while a dependent is on (409) with pt-BR message', () => {
    try {
      assertToggleAllowed(on(K.SERVICOS, K.NFSE), K.SERVICOS, false);
      fail('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(ConflictException);
      expect(JSON.stringify((e as ConflictException).getResponse())).toContain(
        'Não é possível desativar',
      );
    }
    expect(() =>
      assertToggleAllowed(on(K.CAIXA, K.PDV), K.CAIXA, false),
    ).toThrow(ConflictException);
  });

  it('allows disabling when no dependent is on', () => {
    expect(() =>
      assertToggleAllowed(on(K.SERVICOS, K.NFSE), K.NFSE, false),
    ).not.toThrow();
  });
});

describe('financeiro module key', () => {
  it('has no dependency and is not a default module (sold separately)', () => {
    expect(MODULE_DEPENDENCIES[K.FINANCEIRO]).toBeUndefined();
    expect(DEFAULT_MODULES).not.toContain(K.FINANCEIRO);
    expect(() => assertToggleAllowed(on(), K.FINANCEIRO, true)).not.toThrow();
  });
});

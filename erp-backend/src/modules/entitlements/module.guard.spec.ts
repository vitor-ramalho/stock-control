import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EntitlementsService } from './entitlements.service';
import { ModuleGuard } from './module.guard';
import { ModuleKey } from './module-keys';
import { RequiresModule } from './requires-module.decorator';

@RequiresModule(ModuleKey.ESTOQUE)
class Gated {
  handler() {}
}
class Open {
  handler() {}
}

const ctx = (cls: typeof Gated, user?: { tenantId?: string }) =>
  ({
    // eslint-disable-next-line @typescript-eslint/unbound-method
    getHandler: () => cls.prototype.handler,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

describe('ModuleGuard', () => {
  const isEnabled = jest.fn();
  const guard = new ModuleGuard(new Reflector(), {
    isEnabled,
  } as unknown as EntitlementsService);

  beforeEach(() => isEnabled.mockReset());

  it('passes through ungated routes', async () => {
    await expect(guard.canActivate(ctx(Open, { tenantId: 't' }))).resolves.toBe(
      true,
    );
    expect(isEnabled).not.toHaveBeenCalled();
  });

  it('allows an enabled module', async () => {
    isEnabled.mockResolvedValue(true);
    await expect(
      guard.canActivate(ctx(Gated, { tenantId: 't' })),
    ).resolves.toBe(true);
    expect(isEnabled).toHaveBeenCalledWith('t', ModuleKey.ESTOQUE);
  });

  it('throws MODULE_DISABLED for a disabled module', async () => {
    isEnabled.mockResolvedValue(false);
    const err = await guard
      .canActivate(ctx(Gated, { tenantId: 't' }))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect((err as ForbiddenException).getResponse()).toMatchObject({
      code: 'MODULE_DISABLED',
      module: 'estoque',
    });
  });

  it('denies when tenant context is missing', async () => {
    await expect(guard.canActivate(ctx(Gated, {}))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

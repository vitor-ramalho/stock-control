import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { FiscalDocumentsController } from './fiscal-documents.controller';
import { RecoverStuckEmissionsDto } from './dto/recover-stuck-emissions.dto';
import {
  FiscalTransmissionMode,
  FiscalTransmissionModeService,
} from './services/fiscal-transmission-mode.service';

describe('transmission mode hardening', () => {
  const originalEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('POST transmission-mode is SUPERADMIN only; class stays ADMIN+SUPERADMIN', () => {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const handler = FiscalDocumentsController.prototype.setTransmissionMode;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
      UserRole.SUPERADMIN,
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, FiscalDocumentsController)).toEqual([
      UserRole.ADMIN,
      UserRole.SUPERADMIN,
    ]);
  });

  it('rejects MOCK in production and leaves the mode unchanged', () => {
    const svc = new FiscalTransmissionModeService();
    svc.setMode(FiscalTransmissionMode.SEFAZ);
    process.env.NODE_ENV = 'production';
    expect(() => svc.setMode(FiscalTransmissionMode.MOCK)).toThrow(
      BadRequestException,
    );
    expect(svc.getMode()).toBe(FiscalTransmissionMode.SEFAZ);
    expect(svc.setMode(FiscalTransmissionMode.SEFAZ)).toBe(
      FiscalTransmissionMode.SEFAZ,
    );
  });

  it('allows MOCK in development', () => {
    const svc = new FiscalTransmissionModeService();
    process.env.NODE_ENV = 'development';
    expect(svc.setMode(FiscalTransmissionMode.MOCK)).toBe(
      FiscalTransmissionMode.MOCK,
    );
  });

  it('recover DTO rejects a transmissionMode property', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });
    await expect(
      pipe.transform(
        { transmissionMode: 'MOCK' },
        { type: 'body', metatype: RecoverStuckEmissionsDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

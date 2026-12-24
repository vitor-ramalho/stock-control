import { NotFoundException } from '@nestjs/common';
import { NfseService } from './nfse.service';

/** Only the repositories readiness() touches; the rest of the service is unused here. */
function service(establishments: unknown[]) {
  const repo = (rows: unknown[]) => ({
    find: jest.fn().mockResolvedValue(rows),
    findOne: jest.fn().mockResolvedValue(null),
  });
  return new (NfseService as unknown as new (...a: unknown[]) => NfseService)(
    repo([]),
    repo(establishments),
    repo([]),
    repo([]),
  );
}

describe('NfseService.readinessOrMissingEstablishment', () => {
  // Regression: the backoffice NFS-e tab crashed (municipality undefined) for tenants without an establishment.
  it('returns the full readiness shape when the tenant has no establishment', async () => {
    const r = await service([]).readinessOrMissingEstablishment('t1');
    expect(r).toMatchObject({
      establishmentId: null,
      environment: 'HOMOLOGATION',
      municipality: { ibgeCode: null, status: 'nao_verificado', name: null },
      ready: false,
      checks: [
        expect.objectContaining({
          key: 'establishment',
          ok: false,
          blocking: true,
          detail: 'Nenhum estabelecimento fiscal configurado',
        }),
      ],
    });
    expect(r.transmissionMode).toBeDefined();
  });

  it('returns the real readiness when an establishment exists', async () => {
    const r = await service([
      { id: 'e1', tenantId: 't1', cityIbgeCode: null },
    ]).readinessOrMissingEstablishment('t1');
    expect(r.establishmentId).toBe('e1');
    expect(r.municipality.status).toBe('nao_verificado');
  });

  it('does not swallow other errors', async () => {
    const s = service([]);
    jest
      .spyOn(s, 'readiness')
      .mockRejectedValue(new NotFoundException('x'));
    await expect(s.readinessOrMissingEstablishment('t1')).rejects.toThrow(
      NotFoundException,
    );
  });
});

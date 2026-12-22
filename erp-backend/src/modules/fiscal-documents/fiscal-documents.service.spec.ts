import { FindOperator } from 'typeorm';
import { FiscalDocumentModel } from '../fiscal-config/enums/fiscal.enums';
import { FiscalDocumentsService } from './fiscal-documents.service';

describe('FiscalDocumentsService.getDanfeHtml', () => {
  it('escapes user-controlled values', async () => {
    const doc = {
      id: 'd1',
      establishmentId: 'e1',
      number: 1,
      series: '1',
      documentModel: '65',
      state: 'AUTHORIZED',
      accessKey: null,
      protocolNumber: null,
      totalsSnapshot: {},
    };
    const items = [
      {
        lineNumber: 1,
        description: '<img src=x onerror=alert(1)>',
        quantity: 1,
        unitPrice: 1,
        grossTotal: 1,
      },
    ];
    const service = new FiscalDocumentsService(
      {
        getRepository: () => ({ find: jest.fn().mockResolvedValue(items) }),
      } as never,
      {} as never,
      {} as never,
      {
        findOne: jest
          .fn()
          .mockResolvedValue({
            legalName: '<script>alert(1)</script>',
            cnpj: '1',
          }),
      } as never,
      {} as never,
      { findOne: jest.fn().mockResolvedValue(doc) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const { html } = await service.getDanfeHtml('t1', 'd1');

    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
  });
});

describe('FiscalDocumentsService NFS-e isolation', () => {
  const build = (repo: object) =>
    new FiscalDocumentsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      repo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { getMode: () => 'STUB' } as never,
    );
  const whereOf = (call: unknown[]) =>
    (call[0] as { where: { documentModel?: FindOperator<string> } }).where;
  const excludesNfse = (where: { documentModel?: FindOperator<string> }) => {
    expect(where.documentModel).toBeInstanceOf(FindOperator);
    expect(where.documentModel?.type).toBe('not');
    expect(where.documentModel?.value).toBe(FiscalDocumentModel.NFSE);
  };

  it('getById treats NFS-e documents as not found', async () => {
    const findOne = jest.fn().mockResolvedValue(null);
    await expect(build({ findOne }).getById('t', 'd')).rejects.toThrow(
      'Fiscal document not found',
    );
    excludesNfse(whereOf(findOne.mock.calls[0]));
  });

  it('listDocuments and recoverStuckEmissions exclude NFS-e', async () => {
    const find = jest.fn().mockResolvedValue([]);
    const svc = build({ find });
    await svc.listDocuments('t');
    await svc.recoverStuckEmissions('t', 'u', { dryRun: true });
    expect(find).toHaveBeenCalledTimes(2);
    for (const c of find.mock.calls) excludesNfse(whereOf(c));
  });
});

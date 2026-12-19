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

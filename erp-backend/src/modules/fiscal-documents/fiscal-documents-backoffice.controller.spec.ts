import { Response } from 'express';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { FiscalDocumentsBackofficeController } from './fiscal-documents-backoffice.controller';
import { FiscalDocumentsService } from './fiscal-documents.service';
import { RecoverStuckEmissionsDto } from './dto/recover-stuck-emissions.dto';

describe('FiscalDocumentsBackofficeController', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const service = {
    listDocuments: jest.fn().mockResolvedValue([]),
    listPendingQueue: jest.fn().mockResolvedValue([]),
    recoverStuckEmissions: jest.fn().mockResolvedValue({}),
    getAuthorizedXmlDownload: jest
      .fn()
      .mockResolvedValue({ xml: '<nfe/>', fileName: 'nfe-1.xml' }),
    getDanfeHtml: jest.fn().mockResolvedValue({ html: '<p>danfe</p>' }),
  };
  const mockResponse = () => {
    const res = { setHeader: jest.fn(), send: jest.fn() };
    return { res, asResponse: res as unknown as Response };
  };
  const controller = new FiscalDocumentsBackofficeController(
    service as unknown as FiscalDocumentsService,
  );

  it('is restricted to SUPERADMIN', () => {
    expect(
      Reflect.getMetadata(ROLES_KEY, FiscalDocumentsBackofficeController),
    ).toEqual([UserRole.SUPERADMIN]);
  });

  it('lists documents for the path tenant with default and parsed limit', async () => {
    await controller.listDocuments(tenantId);
    expect(service.listDocuments).toHaveBeenCalledWith(tenantId, 20);
    await controller.listDocuments(tenantId, '5');
    expect(service.listDocuments).toHaveBeenLastCalledWith(tenantId, 5);
  });

  it('lists the pending queue for the path tenant', async () => {
    await controller.listPendingQueue(tenantId);
    expect(service.listPendingQueue).toHaveBeenCalledWith(tenantId);
  });

  it('recovers stuck emissions for the path tenant as the superadmin', async () => {
    const dto = {} as RecoverStuckEmissionsDto;
    await controller.recoverStuckEmissions(tenantId, dto, { userId: 'sa-1' });
    expect(service.recoverStuckEmissions).toHaveBeenCalledWith(
      tenantId,
      'sa-1',
      dto,
    );
  });

  it('downloads the authorized XML of the path tenant', async () => {
    const { res, asResponse } = mockResponse();
    await controller.downloadAuthorizedXml(tenantId, 'doc-1', asResponse);
    expect(service.getAuthorizedXmlDownload).toHaveBeenCalledWith(
      tenantId,
      'doc-1',
    );
    expect(res.send).toHaveBeenCalledWith('<nfe/>');
  });

  it('renders the DANFE of the path tenant', async () => {
    const { res, asResponse } = mockResponse();
    await controller.getDanfeHtml(tenantId, 'doc-1', asResponse);
    expect(service.getDanfeHtml).toHaveBeenCalledWith(tenantId, 'doc-1');
    expect(res.send).toHaveBeenCalledWith('<p>danfe</p>');
  });
});

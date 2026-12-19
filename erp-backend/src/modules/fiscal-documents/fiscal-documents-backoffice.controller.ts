import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../users/entities/user.entity';
import { FiscalDocumentsService } from './fiscal-documents.service';
import { RecoverStuckEmissionsDto } from './dto/recover-stuck-emissions.dto';

@Controller('backoffice/fiscal/tenants/:tenantId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPERADMIN)
export class FiscalDocumentsBackofficeController {
  constructor(
    private readonly fiscalDocumentsService: FiscalDocumentsService,
  ) {}

  @Get('documents')
  listDocuments(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : 20;
    return this.fiscalDocumentsService.listDocuments(tenantId, parsedLimit);
  }

  @Get('queue/pending')
  listPendingQueue(@Param('tenantId', ParseUUIDPipe) tenantId: string) {
    return this.fiscalDocumentsService.listPendingQueue(tenantId);
  }

  @Post('recovery/stuck-emissions')
  recoverStuckEmissions(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: RecoverStuckEmissionsDto,
    @CurrentUser() user: { userId?: string; id?: string },
  ) {
    const actorUserId = user.userId ?? user.id;
    if (!actorUserId) {
      throw new BadRequestException('Authenticated user id is missing');
    }

    return this.fiscalDocumentsService.recoverStuckEmissions(
      tenantId,
      actorUserId,
      dto,
    );
  }

  @Get('documents/:documentId/xml/download')
  async downloadAuthorizedXml(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('documentId') documentId: string,
    @Res() response: Response,
  ) {
    const payload = await this.fiscalDocumentsService.getAuthorizedXmlDownload(
      tenantId,
      documentId,
    );
    response.setHeader('Content-Type', 'application/xml; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${payload.fileName}"`,
    );
    response.send(payload.xml);
  }

  @Get('documents/:documentId/danfe')
  async getDanfeHtml(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('documentId') documentId: string,
    @Res() response: Response,
  ) {
    const payload = await this.fiscalDocumentsService.getDanfeHtml(
      tenantId,
      documentId,
    );
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.send(payload.html);
  }
}

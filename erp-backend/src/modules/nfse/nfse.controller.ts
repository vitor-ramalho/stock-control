import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ModuleGuard } from '../entitlements/module.guard';
import { ModuleKey } from '../entitlements/module-keys';
import { RequiresModule } from '../entitlements/requires-module.decorator';
import { UserRole } from '../users/entities/user.entity';
import {
  CancelNfseDto,
  EmitNfseDto,
  EstablishmentQueryDto,
  UpsertNfseConfigDto,
} from './dto/nfse.dto';
import { NfseService } from './nfse.service';
import { AllowWhenRestricted } from '../entitlements/allow-when-restricted.decorator';

interface AuthUserPayload {
  userId: string;
}

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)
@RequiresModule(ModuleKey.NFSE)
@Roles(UserRole.ADMIN, UserRole.MANAGER)
export class NfseController {
  constructor(private readonly service: NfseService) {}

  @Get('nfse/readiness')
  readiness(@TenantId() tenantId: string, @Query() q: EstablishmentQueryDto) {
    return this.service.readiness(tenantId, q.establishmentId);
  }

  @Get('nfse/config')
  @Roles(UserRole.ADMIN)
  getConfig(@TenantId() tenantId: string, @Query() q: EstablishmentQueryDto) {
    return this.service.getConfig(tenantId, q.establishmentId);
  }

  @Put('nfse/config')
  @Roles(UserRole.ADMIN)
  async putConfig(
    @TenantId() tenantId: string,
    @Body() dto: UpsertNfseConfigDto,
  ) {
    await this.service.upsertConfig(tenantId, dto);
    return this.service.getConfig(tenantId, dto.establishmentId);
  }

  @AllowWhenRestricted()
  @Post('service-orders/:id/nfse')
  async emit(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EmitNfseDto,
  ) {
    const doc = await this.service.requestEmissionForOrder(
      tenantId,
      id,
      user.userId,
      dto.establishmentId,
    );
    return this.service.toView(doc);
  }

  @Get('service-orders/:id/nfse')
  async forOrder(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.toView(await this.service.getForOrder(tenantId, id));
  }

  @AllowWhenRestricted()
  @Post('nfse/:id/cancel')
  async cancel(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelNfseDto,
  ) {
    return this.service.toView(
      await this.service.cancel(tenantId, id, dto, user.userId),
    );
  }

  @Get('nfse/:id/xml')
  async xml(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { xml, fileName } = await this.service.getXml(tenantId, id);
    res
      .set({
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      })
      .send(xml);
  }

  @Get('nfse/:id/pdf')
  async pdf(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { pdf, fileName } = await this.service.getPdf(tenantId, id);
    res
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${fileName}"`,
      })
      .send(pdf);
  }
}

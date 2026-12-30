import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CancelSaleDto } from './dto/cancel-sale.dto';
import { PosService } from './pos.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ModuleGuard } from '../entitlements/module.guard';
import { RequiresModule } from '../entitlements/requires-module.decorator';
import { ModuleKey } from '../entitlements/module-keys';
import { Roles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { UserRole } from '../users/entities/user.entity';

/**
 * Sales Controller - Alias for POS endpoints
 * Frontend uses /sales routes, so we provide them here
 */
@Controller('sales')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)
@RequiresModule(ModuleKey.PDV)
export class SalesController {
  constructor(private readonly posService: PosService) {}

  /**
   * GET /sales
   * Get all sales for tenant with pagination
   * ADMIN, MANAGER, and CASHIER can view sales
   */
  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER)
  findAll(
    @TenantId() tenantId: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const pageNum = Math.max(1, page ? +page : 1);
    const limitNum = Math.min(200, Math.max(1, limit ? +limit : 20));
    const offset = (pageNum - 1) * limitNum;

    return this.posService.findAll(
      tenantId,
      limitNum,
      offset,
      startDate,
      endDate,
    );
  }

  /**
   * GET /sales/stats
   * Get sales statistics
   * Only ADMIN and MANAGER can view stats
   */
  @Get('stats')
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  getStats(
    @TenantId() tenantId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.posService.getStats(tenantId, startDate, endDate);
  }

  /**
   * GET /sales/:id
   * Get sale details with all items
   * All authenticated users can view sales
   */
  @Get(':id')
  findOne(@Param('id') saleId: string, @TenantId() tenantId: string) {
    return this.posService.findOne(saleId, tenantId);
  }

  /**
   * POST /sales/:id/cancel — ADMIN and MANAGER only (409 if the register is closed or an NFC-e is live).
   */
  @Post(':id/cancel')
  @HttpCode(200)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  cancel(
    @Param('id', ParseUUIDPipe) saleId: string,
    @TenantId() tenantId: string,
    @CurrentUser() user: { userId: string },
    @Body() dto: CancelSaleDto,
  ) {
    return this.posService.cancelSale(
      saleId,
      tenantId,
      user.userId,
      dto.reason,
    );
  }
}

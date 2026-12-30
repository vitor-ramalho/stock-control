import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ModuleKey } from '../entitlements/module-keys';
import { ModuleGuard } from '../entitlements/module.guard';
import { RequiresModule } from '../entitlements/requires-module.decorator';
import { UserRole } from '../users/entities/user.entity';
import {
  AdjustDto,
  CreditDto,
  RedeemDto,
  SearchCardsQuery,
  UpsertProgramDto,
} from './dto/loyalty.dto';
import { LedgerResult, LoyaltyLedgerService } from './loyalty-ledger.service';
import { LoyaltyService } from './loyalty.service';

const STAFF = [UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER];
const MANAGERS = [UserRole.ADMIN, UserRole.MANAGER];
const Id = () => Param('id', ParseUUIDPipe);
type User = { userId: string };

/** At the counter an "ignored" credit is an operator error, not a silent no-op. */
function counter(r: LedgerResult): LedgerResult {
  if (r.status === 'ignored') {
    throw new ConflictException({
      code: r.reason,
      message:
        r.reason === 'PROGRAM_NOT_CONFIGURED'
          ? 'Configure o programa primeiro'
          : 'Cartão não encontrado',
    });
  }
  return r;
}

@Controller('loyalty')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)
@RequiresModule(ModuleKey.FIDELIDADE)
export class LoyaltyController {
  constructor(
    private readonly loyalty: LoyaltyService,
    private readonly ledger: LoyaltyLedgerService,
  ) {}

  @Get('program')
  @Roles(...STAFF)
  async program(@TenantId() tenantId: string) {
    const [program, slug] = await Promise.all([
      this.loyalty.getProgram(tenantId),
      this.loyalty.tenantSlug(tenantId),
    ]);
    return { program, slug };
  }

  @Put('program')
  @Roles(...MANAGERS)
  saveProgram(@TenantId() tenantId: string, @Body() dto: UpsertProgramDto) {
    return this.loyalty.upsertProgram(tenantId, dto);
  }

  @Get('metrics')
  @Roles(...STAFF)
  metrics(@TenantId() tenantId: string) {
    return this.loyalty.metrics(tenantId);
  }

  @Get('movements')
  @Roles(...STAFF)
  movements(@TenantId() tenantId: string, @Query() q: SearchCardsQuery) {
    return this.loyalty.movements(tenantId, { limit: q.limit });
  }

  @Get('cards')
  @Roles(...STAFF)
  cards(@TenantId() tenantId: string, @Query() q: SearchCardsQuery) {
    return this.loyalty.searchCards(tenantId, q.q, q.limit);
  }

  /** What the camera reads: the QR on the pass carries the card serial. */
  @Get('lookup/:serial')
  @Roles(...STAFF)
  lookup(
    @TenantId() tenantId: string,
    @Param('serial', ParseUUIDPipe) serial: string,
  ) {
    return this.loyalty.getCard(tenantId, { serial });
  }

  @Get('cards/:id')
  @Roles(...STAFF)
  card(@TenantId() tenantId: string, @Id() id: string) {
    return this.loyalty.getCard(tenantId, { id });
  }

  @Get('cards/:id/movements')
  @Roles(...STAFF)
  cardMovements(
    @TenantId() tenantId: string,
    @Id() id: string,
    @Query() q: SearchCardsQuery,
  ) {
    return this.loyalty.movements(tenantId, { cardId: id, limit: q.limit });
  }

  @Post('cards/:id/credit')
  @HttpCode(200)
  @Roles(...STAFF)
  async credit(
    @TenantId() tenantId: string,
    @CurrentUser() user: User,
    @Id() id: string,
    @Body() dto: CreditDto,
  ) {
    return counter(
      await this.ledger.credit({
        tenantId,
        card: { cardId: id },
        sourceRef: `manual:${dto.requestId}`,
        amountCents: dto.amountCents,
        origin: 'manual',
        actorUserId: user.userId,
      }),
    );
  }

  @Post('cards/:id/undo')
  @HttpCode(200)
  @Roles(...STAFF)
  undo(
    @TenantId() tenantId: string,
    @CurrentUser() user: User,
    @Id() id: string,
  ) {
    return this.ledger.undoLastManual(tenantId, id, user.userId);
  }

  @Post('cards/:id/redeem')
  @HttpCode(200)
  @Roles(...STAFF)
  redeem(
    @TenantId() tenantId: string,
    @CurrentUser() user: User,
    @Id() id: string,
    @Body() dto: RedeemDto,
  ) {
    return this.ledger.redeem({
      tenantId,
      cardId: id,
      sourceRef: `manual:redeem:${dto.requestId}`,
      origin: 'manual',
      actorUserId: user.userId,
    });
  }

  @Post('cards/:id/adjust')
  @HttpCode(200)
  @Roles(...MANAGERS)
  adjust(
    @TenantId() tenantId: string,
    @CurrentUser() user: User,
    @Id() id: string,
    @Body() dto: AdjustDto,
  ) {
    return this.ledger.adjust({
      tenantId,
      cardId: id,
      sourceRef: `manual:adjust:${dto.requestId}`,
      points: dto.points,
      reason: dto.reason,
      origin: 'manual',
      actorUserId: user.userId,
    });
  }

  /** LGPD exclusion at the customer's request, done at the counter. */
  @Delete('cards/:id')
  @Roles(...MANAGERS)
  remove(@TenantId() tenantId: string, @Id() id: string) {
    return this.loyalty.deleteCard(tenantId, { id });
  }
}

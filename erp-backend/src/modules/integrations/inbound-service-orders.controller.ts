import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpException,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { createRateLimiter } from '../../common/rate-limit';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { ModuleKey } from '../entitlements/module-keys';
import {
  ServiceOrderOrigin,
  formatOsNumber,
} from '../service-orders/entities/service-order.entity';
import { ServiceOrdersService } from '../service-orders/service-orders.service';
import { LoyaltyLedgerService } from '../loyalty/loyalty-ledger.service';
import { InboundLoyaltyEventDto } from './dto/inbound-loyalty-event.dto';
import { InboundOrderDto } from './dto/inbound-order.dto';
import { IntegrationKeysService } from './integration-keys.service';
import { verifySignature } from './signature';

const keyLimited = createRateLimiter(60);
const ipLimited = createRateLimiter(120);

@Controller('integrations/inbound')
@Public()
export class InboundServiceOrdersController {
  constructor(
    private readonly keys: IntegrationKeysService,
    private readonly entitlements: EntitlementsService,
    private readonly orders: ServiceOrdersService,
    private readonly ledger: LoyaltyLedgerService,
  ) {}

  /** Bearer key + HMAC of the raw body + rate limits + active tenant: shared by every inbound route. */
  private async authenticate(
    req: Request & { rawBody?: Buffer },
    auth: string | undefined,
    ts: string | undefined,
    signature: string | undefined,
  ): Promise<{ id: string; tenantId: string }> {
    // shortcut: coarse per-IP cap before key lookup (req.ip is the proxy behind one); same in-memory limits as above.
    if (ipLimited(`ip:${req.ip}`))
      throw new HttpException('Too many requests', 429);
    const presented = /^Bearer (\S+)$/.exec(auth ?? '')?.[1];
    const found = presented ? await this.keys.resolve(presented) : null;
    if (
      !found ||
      !req.rawBody ||
      !verifySignature(found.key, ts, signature, req.rawBody.toString('utf8'))
    ) {
      throw new UnauthorizedException('Credenciais inválidas');
    }
    if (keyLimited(found.id)) throw new HttpException('Too many requests', 429);
    if (!(await this.keys.isTenantActive(found.tenantId))) {
      throw new ForbiddenException({
        code: 'TENANT_INACTIVE',
        message: 'Tenant inativo',
      });
    }
    return found;
  }

  // Auth runs before body validation is meaningful: the signature covers the raw bytes.
  @Post('service-orders')
  async create(
    @Req() req: Request & { rawBody?: Buffer },
    @Res({ passthrough: true }) res: Response,
    @Headers('authorization') auth: string | undefined,
    @Headers('x-softv-timestamp') ts: string | undefined,
    @Headers('x-softv-signature') signature: string | undefined,
    @Body() dto: InboundOrderDto,
  ) {
    const found = await this.authenticate(req, auth, ts, signature);
    const { tenantId } = found;
    const [servicos, agendador] = await Promise.all([
      this.entitlements.isEnabled(tenantId, ModuleKey.SERVICOS),
      this.entitlements.isEnabled(tenantId, ModuleKey.INTEGRACAO_AGENDADOR),
    ]);
    if (!servicos || !agendador) {
      throw new ForbiddenException({
        code: 'MODULE_DISABLED',
        message: 'Módulo não contratado',
      });
    }
    const { externalRef, ...input } = dto;
    const { order, created } = await this.orders.createFromIntegration(
      tenantId,
      input,
      ServiceOrderOrigin.AGENDADOR,
      externalRef,
    );
    await this.keys.touch(found.id);
    res.status(created ? 201 : 200);
    return { id: order.id, number: formatOsNumber(order.number) };
  }

  /**
   * CONTRACT v1 §2: Agendador appointment completed → credit; undone → reversal. Needs only
   * `fidelidade` (not servicos / integracao_agendador). Always 200 with a status once authorized.
   */
  @Post('loyalty-events')
  @HttpCode(200)
  async loyaltyEvent(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('authorization') auth: string | undefined,
    @Headers('x-softv-timestamp') ts: string | undefined,
    @Headers('x-softv-signature') signature: string | undefined,
    @Body() dto: InboundLoyaltyEventDto,
  ) {
    const found = await this.authenticate(req, auth, ts, signature);
    const { tenantId } = found;
    if (!(await this.entitlements.isEnabled(tenantId, ModuleKey.FIDELIDADE))) {
      throw new ForbiddenException({
        code: 'MODULE_DISABLED',
        message: 'Módulo não contratado',
      });
    }
    const r =
      dto.type === 'credit'
        ? await this.ledger.credit({
            tenantId,
            card: { phone: dto.customer.phone },
            sourceRef: dto.externalRef,
            amountCents: dto.amountCents,
            origin: 'agendador',
          })
        : await this.ledger.reverse({
            tenantId,
            sourceRef: dto.externalRef,
            origin: 'agendador',
          });
    await this.keys.touch(found.id);
    return {
      status: r.status,
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.cardId ? { cardId: r.cardId, points: r.points } : {}),
    };
  }
}

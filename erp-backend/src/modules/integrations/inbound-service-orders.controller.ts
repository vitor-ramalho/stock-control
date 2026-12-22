import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpException,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { ModuleKey } from '../entitlements/module-keys';
import {
  ServiceOrderOrigin,
  formatOsNumber,
} from '../service-orders/entities/service-order.entity';
import { ServiceOrdersService } from '../service-orders/service-orders.service';
import { InboundOrderDto } from './dto/inbound-order.dto';
import { IntegrationKeysService } from './integration-keys.service';
import { verifySignature } from './signature';

const LIMIT_PER_MIN = 60;
const IP_LIMIT_PER_MIN = 120;
// shortcut: per-process in-memory counter (no throttler in app); use a shared store if the API is scaled out.
const hits = new Map<string, { windowStart: number; count: number }>();
function rateLimited(
  keyId: string,
  limit = LIMIT_PER_MIN,
  now = Date.now(),
): boolean {
  const h = hits.get(keyId);
  if (!h || now - h.windowStart >= 60_000) {
    hits.set(keyId, { windowStart: now, count: 1 });
    return false;
  }
  return ++h.count > limit;
}

@Controller('integrations/inbound')
@Public()
export class InboundServiceOrdersController {
  constructor(
    private readonly keys: IntegrationKeysService,
    private readonly entitlements: EntitlementsService,
    private readonly orders: ServiceOrdersService,
  ) {}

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
    // shortcut: coarse per-IP cap before key lookup (req.ip is the proxy behind one); same in-memory limits as above.
    if (rateLimited(`ip:${req.ip}`, IP_LIMIT_PER_MIN))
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
    if (rateLimited(found.id))
      throw new HttpException('Too many requests', 429);
    const { tenantId } = found;
    if (!(await this.keys.isTenantActive(tenantId))) {
      throw new ForbiddenException({
        code: 'TENANT_INACTIVE',
        message: 'Tenant inativo',
      });
    }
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
}

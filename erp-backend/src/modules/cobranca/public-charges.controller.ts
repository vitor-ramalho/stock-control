import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  HttpException,
  Param,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { createRateLimiter } from '../../common/rate-limit';
import { ChargesService } from './charges.service';

const limited = createRateLimiter(30);

@Controller('public')
@Public()
export class PublicChargesController {
  constructor(private readonly charges: ChargesService) {}

  @Get('charges/:token')
  view(
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.set({
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex',
      'Cache-Control': 'no-store',
    });
    if (limited(`ip:${req.ip}`))
      throw new HttpException('Too many requests', 429);
    return this.charges.publicView(token);
  }

  @Post('payments/webhook/:provider')
  @HttpCode(200)
  webhook(
    @Param('provider') provider: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    return this.charges.webhook(provider, headers, req.rawBody);
  }
}

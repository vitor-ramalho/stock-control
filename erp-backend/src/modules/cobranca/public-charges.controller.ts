import {
  Controller,
  Get,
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
}

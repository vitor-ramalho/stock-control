import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { createRateLimiter } from '../../common/rate-limit';
import { EnrollDto } from './dto/loyalty.dto';
import { ApplePassService } from './apple-pass.service';
import { GoogleWalletService } from './google-wallet.service';
import {
  firstName,
  maskPhone,
  passProgress,
  publicProgram,
} from './loyalty-view';
import { LoyaltyService } from './loyalty.service';

const appleUrl = (slug: string, token: string) =>
  `${(process.env.LOYALTY_PUBLIC_API_URL ?? '').replace(/\/$/, '')}/public/loyalty/${encodeURIComponent(slug)}/cards/${encodeURIComponent(token)}/pass.pkpass`;

const viewLimited = createRateLimiter(60);
// Ômega: enrollment is rate limited per IP (phone → existing card, so this also slows enumeration).
const writeLimited = createRateLimiter(10);

function guard(req: Request, res: Response, limiter: (k: string) => boolean) {
  res.set({
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex',
    'Cache-Control': 'no-store',
  });
  if (limiter(`ip:${req.ip}`))
    throw new HttpException('Too many requests', 429);
}

/** No login: enrollment page and web card (`/f?e=<slug>`, `/f/cartao?e=&t=`). */
@Controller('public/loyalty')
@Public()
export class PublicLoyaltyController {
  constructor(
    private readonly loyalty: LoyaltyService,
    private readonly google: GoogleWalletService,
    private readonly apple: ApplePassService,
  ) {}

  private async cardData(slug: string, token: string) {
    const tenant = await this.loyalty.tenantBySlug(slug);
    const d = await this.loyalty.passData({
      tenantId: tenant.id,
      authToken: token,
    });
    if (!d) throw new NotFoundException('Cartão não encontrado');
    return { tenant, d };
  }

  @Get(':slug')
  async program(
    @Param('slug') slug: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, viewLimited);
    const tenant = await this.loyalty.tenantBySlug(slug);
    const program = await this.loyalty.getProgram(tenant.id);
    if (!program || !(await this.loyalty.available(tenant.id))) {
      return { available: false, tenantName: tenant.name };
    }
    return {
      available: true,
      tenantName: tenant.name,
      program: publicProgram(program),
    };
  }

  @Post(':slug/enroll')
  @HttpCode(200)
  async enroll(
    @Param('slug') slug: string,
    @Body() dto: EnrollDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, writeLimited);
    const { card, created } = await this.loyalty.enroll(slug, dto);
    return { token: card.authToken, created };
  }

  @Get(':slug/cards/:token')
  async card(
    @Param('slug') slug: string,
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, viewLimited);
    const tenant = await this.loyalty.tenantBySlug(slug);
    const d = await this.loyalty.passData({
      tenantId: tenant.id,
      authToken: token,
    });
    if (!d) throw new NotFoundException('Cartão não encontrado');
    const available = await this.loyalty.available(tenant.id);
    return {
      available,
      tenantName: tenant.name,
      program: publicProgram(d.program),
      card: {
        firstName: firstName(d.card.customerName),
        phoneMasked: maskPhone(d.card.phoneE164),
        points: d.card.points,
        goal: d.program.goal,
        progressText: passProgress(d),
        serial: d.card.serial,
      },
      // Decision 4: while paused no new pass is handed out; the existing one stays in the Wallet.
      wallet: {
        google: available ? this.google.saveUrl(d) : null,
        apple: available && this.apple.config ? appleUrl(slug, token) : null,
      },
    };
  }

  /** Signed .pkpass (Apple, behind LOYALTY_APPLE_ENABLED); 404 while Apple is off or the program paused. */
  @Get(':slug/cards/:token/pass.pkpass')
  async pkpass(
    @Param('slug') slug: string,
    @Param('token') token: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    guard(req, res, viewLimited);
    const { tenant, d } = await this.cardData(slug, token);
    if (!this.apple.config || !(await this.loyalty.available(tenant.id))) {
      throw new NotFoundException('Apple Wallet indisponível');
    }
    res
      .set({
        'Content-Type': 'application/vnd.apple.pkpass',
        'Content-Disposition': 'attachment; filename="cartao.pkpass"',
      })
      .send(await this.apple.build(d));
  }

  /** LGPD: exclusion at the customer's request, from the web card. */
  @Delete(':slug/cards/:token')
  async remove(
    @Param('slug') slug: string,
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, writeLimited);
    const tenant = await this.loyalty.tenantBySlug(slug);
    return this.loyalty.deleteCard(tenant.id, { authToken: token });
  }
}

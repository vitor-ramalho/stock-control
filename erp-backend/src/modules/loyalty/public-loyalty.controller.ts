import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { createRateLimiter } from '../../common/rate-limit';
import { EnrollDto, ScanDto, SelfRedeemDto } from './dto/loyalty.dto';
import { safeEqualHex } from '../integrations/signature';
import { LoyaltyLedgerService } from './loyalty-ledger.service';
import { distanceM, LOCATION_SLACK_M } from './loyalty-rules';
import { ApplePassService } from './apple-pass.service';
import { GoogleWalletService } from './google-wallet.service';
import {
  firstName,
  maskPhone,
  PassData,
  passProgress,
  publicProgram,
} from './loyalty-view';
import { LoyaltyService } from './loyalty.service';
import { stampPng } from './stamp-image';

const appleUrl = (slug: string, token: string) =>
  `${(process.env.LOYALTY_PUBLIC_API_URL ?? '').replace(/\/$/, '')}/public/loyalty/${encodeURIComponent(slug)}/cards/${encodeURIComponent(token)}/pass.pkpass`;

const viewLimited = createRateLimiter(60);
// Ômega: enrollment is rate limited per IP (phone → existing card, so this also slows enumeration).
const writeLimited = createRateLimiter(10);
// Generous: Google fetches every card's image from few IPs; this only bounds rendering abuse.
const imageLimited = createRateLimiter(600);

function guard(req: Request, res: Response, limiter: (k: string) => boolean) {
  res.set({
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex',
    'Cache-Control': 'no-store',
  });
  if (limiter(`ip:${req.ip}`))
    throw new HttpException('Too many requests', 429);
}

// v1.3 identity: the card cookie, written only by the browser that enrolled (or scanned and enrolled).
const cardCookie = (slug: string) => `lfc_${slug}`;
// v1.3 anti-photo: one card per device cookie per cooldown.
const DEVICE_COOKIE = 'lf_dev';
const COOKIE_MAX_AGE = 365 * 24 * 3600_000; // 1 year (Ômega)
const MOUNT = '/public/loyalty';

/**
 * Cookies scoped to the public loyalty routes only: `/api/public/loyalty` behind main.ts's prefix. Taken
 * from the request so it follows the global prefix; assumes no proxy path rewrite (Caddy has none).
 */
function cookiePath(req: Request): string {
  const url = req.originalUrl.split('?')[0];
  const i = url.indexOf(MOUNT);
  return i >= 0 ? url.slice(0, i) + MOUNT : MOUNT;
}

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim()) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function setCookie(req: Request, res: Response, name: string, value: string) {
  res.cookie(name, value, {
    httpOnly: true,
    // Lax: the front (app domain) and the API (api domain) are same-site; the fetch sends credentials.
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: cookiePath(req),
    maxAge: COOKIE_MAX_AGE,
  });
}

/** Re-enrollment or scan by phone from a browser without the card cookie: no token, no name. */
function minimalCard(d: PassData) {
  return {
    initial: `${firstName(d.card.customerName).charAt(0).toUpperCase()}.`,
    points: d.card.points,
    goal: d.program.goal,
    progressText: passProgress(d),
  };
}

/** No login: enrollment page and web card (`/f?e=<slug>`, `/f/cartao?e=&t=`). */
@Controller('public/loyalty')
@Public()
export class PublicLoyaltyController {
  constructor(
    private readonly loyalty: LoyaltyService,
    private readonly google: GoogleWalletService,
    private readonly apple: ApplePassService,
    private readonly ledger: LoyaltyLedgerService,
  ) {}

  /** The card of this browser's cookie for the slug, if still active. */
  private async cookieCard(req: Request, slug: string, tenantId: string) {
    const token = readCookie(req, cardCookie(slug));
    if (!token) return null;
    return this.loyalty.passData({ tenantId, authToken: token });
  }

  private async cardView(slug: string, d: PassData, canManage: boolean) {
    const available = await this.loyalty.available(d.program.tenantId);
    return {
      available,
      tenantName: d.tenantName,
      program: publicProgram(d.program),
      card: {
        firstName: firstName(d.card.customerName),
        phoneMasked: maskPhone(d.card.phoneE164),
        points: d.card.points,
        goal: d.program.goal,
        progressText: passProgress(d),
        serial: d.card.serial,
      },
      /** Ômega: redeem and LGPD exclusion only from the browser holding the card cookie. */
      canManage,
      // Decision 4: while paused no new pass is handed out; the existing one stays in the Wallet.
      wallet: {
        google: available ? this.google.saveUrl(d) : null,
        apple:
          available && this.apple.config
            ? appleUrl(slug, d.card.authToken)
            : null,
      },
    };
  }

  private async cardData(slug: string, token: string) {
    const tenant = await this.loyalty.tenantBySlug(slug);
    const d = await this.loyalty.passData({
      tenantId: tenant.id,
      authToken: token,
    });
    if (!d) throw new NotFoundException('Cartão não encontrado');
    return { tenant, d };
  }

  /** Stamp grid for the Google Wallet hero image: no tenant or customer data, params only. */
  @Get('stamps/:goal/:filled.png')
  stamps(
    @Param('goal') goal: string,
    @Param('filled') filled: string,
    @Query('c') color: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (imageLimited(`ip:${req.ip}`))
      throw new HttpException('Too many requests', 429);
    if (
      !/^([1-9]|1[0-2])$/.test(goal) ||
      !/^(\d|1[0-2])$/.test(filled) ||
      Number(filled) > Number(goal) ||
      typeof color !== 'string' ||
      !/^[0-9a-fA-F]{6}$/.test(color)
    ) {
      throw new BadRequestException('Parâmetros inválidos');
    }
    res
      .set({
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
      })
      .send(stampPng(Number(goal), Number(filled), color));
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
      /** This browser already holds a card here (a scan credits it straight away). */
      hasCard: !!(await this.cookieCard(req, slug, tenant.id)),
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
    const own = readCookie(req, cardCookie(slug));
    if (created || (own && safeEqualHex(own, card.authToken))) {
      setCookie(req, res, cardCookie(slug), card.authToken);
      return { token: card.authToken, created };
    }
    // Ômega: a phone that already has a card, from a browser without its cookie → minimal view only.
    const d = await this.loyalty.passData({ cardId: card.id });
    if (!d) throw new NotFoundException('Cartão não encontrado');
    return {
      created: false,
      minimal: minimalCard(d),
      wallet: { google: this.google.saveUrl(d) },
    };
  }

  /**
   * v1.3 printed QR. Identity: card cookie → credit; else phone: card → credit (minimal view, no cookie);
   * no card → name + consent enrolls (cookie) and credits the first point. Location and the device
   * cookie are checked before any write; cooldown and device limit inside the ledger, under locks.
   */
  @Post(':slug/scan')
  @HttpCode(200)
  async scan(
    @Param('slug') slug: string,
    @Body() dto: ScanDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, writeLimited);
    const tenant = await this.loyalty.tenantBySlug(slug);
    const program = await this.loyalty.programWithQrKey(tenant.id);
    if (!program || !safeEqualHex(program.qrKey, dto.qrKey)) {
      throw new NotFoundException({
        code: 'QR_INVALID',
        message: 'QR inválido ou substituído. Peça o QR atual no balcão.',
      });
    }
    await this.ledger.assertAccess(tenant.id);
    if (program.locationCheck && program.lat != null && program.lng != null) {
      if (dto.lat == null || dto.lng == null) {
        throw new ForbiddenException({
          code: 'LOCATION_REQUIRED',
          message:
            'Permita a localização para pontuar: ela confirma que você está na loja.',
        });
      }
      const far = distanceM(
        { lat: program.lat, lng: program.lng },
        { lat: dto.lat, lng: dto.lng },
      );
      if (far > program.radiusM + LOCATION_SLACK_M) {
        throw new ForbiddenException({
          code: 'TOO_FAR',
          message: 'Você parece longe da loja. Pontue quando estiver lá.',
        });
      }
    }

    let device = readCookie(req, DEVICE_COOKIE);
    if (!device || device.length < 22) {
      device = randomBytes(16).toString('base64url');
      setCookie(req, res, DEVICE_COOKIE, device);
    }

    let d = await this.cookieCard(req, slug, tenant.id);
    let full = !!d;
    if (!d) {
      if (!dto.phone) return { status: 'need_phone' as const };
      const cardId = await this.loyalty.cardIdByPhone(tenant.id, dto.phone);
      if (cardId) d = await this.loyalty.passData({ cardId });
      else {
        if (!dto.name || dto.consent !== true) {
          return { status: 'need_enroll' as const };
        }
        const { card } = await this.loyalty.enroll(slug, {
          name: dto.name,
          phone: dto.phone,
          consent: true,
        });
        setCookie(req, res, cardCookie(slug), card.authToken);
        d = await this.loyalty.passData({ cardId: card.id });
        full = true;
      }
      if (!d) throw new NotFoundException('Cartão não encontrado');
    }

    const r = await this.ledger.qrCredit({
      tenantId: tenant.id,
      cardId: d.card.id,
      deviceHash: createHash('sha256').update(device).digest('hex'),
      sourceRef: `qr:${randomUUID()}`,
    });
    const after = {
      ...d,
      card: { ...d.card, points: r.points ?? d.card.points },
    };
    return {
      status: 'credited' as const,
      added: 1,
      ...(full
        ? {
            card: (await this.cardView(slug, after, true)).card,
            token: d.card.authToken,
          }
        : { minimal: minimalCard(after) }),
      wallet: { google: this.google.saveUrl(after) },
    };
  }

  /** The card of this browser's cookie (web card opened from a Wallet pass or without the token). */
  @Get(':slug/me')
  async me(
    @Param('slug') slug: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, viewLimited);
    const tenant = await this.loyalty.tenantBySlug(slug);
    const d = await this.cookieCard(req, slug, tenant.id);
    if (!d) throw new NotFoundException('Cartão não encontrado');
    return this.cardView(slug, d, true);
  }

  /** LGPD exclusion by the customer: only the browser holding the card cookie. */
  @Delete(':slug/me')
  async removeMe(
    @Param('slug') slug: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, writeLimited);
    return this.deleteOwn(slug, readCookie(req, cardCookie(slug)), req, res);
  }

  /** v1.3: the customer redeems in front of the attendant; only with the card cookie. */
  @Post(':slug/me/redeem')
  @HttpCode(200)
  async selfRedeem(
    @Param('slug') slug: string,
    @Body() dto: SelfRedeemDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, writeLimited);
    const tenant = await this.loyalty.tenantBySlug(slug);
    const d = await this.cookieCard(req, slug, tenant.id);
    if (!d) {
      throw new ForbiddenException({
        code: 'COOKIE_REQUIRED',
        message: 'Resgate só no celular onde o cartão foi criado.',
      });
    }
    const r = await this.ledger.redeem({
      tenantId: tenant.id,
      cardId: d.card.id,
      sourceRef: `web:redeem:${dto.requestId}`,
      origin: 'web',
    });
    return {
      status: r.status,
      reward: d.program.rewardDescription,
      points: r.points,
      redeemedAt: new Date().toISOString(),
    };
  }

  @Get(':slug/cards/:token')
  async card(
    @Param('slug') slug: string,
    @Param('token') token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    guard(req, res, viewLimited);
    const { d } = await this.cardData(slug, token);
    const own = readCookie(req, cardCookie(slug));
    return this.cardView(slug, d, !!own && safeEqualHex(own, token));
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
    return this.deleteOwn(slug, token, req, res);
  }

  /** Ômega: deletion only by the browser whose card cookie matches (re-enrolling never allows it). */
  private async deleteOwn(
    slug: string,
    token: string | null,
    req: Request,
    res: Response,
  ) {
    const own = readCookie(req, cardCookie(slug));
    if (!own || !token || !safeEqualHex(own, token)) {
      throw new ForbiddenException({
        code: 'COOKIE_REQUIRED',
        message: 'Peça a exclusão dos seus dados no estabelecimento.',
      });
    }
    const tenant = await this.loyalty.tenantBySlug(slug);
    const out = await this.loyalty.deleteCard(tenant.id, { authToken: token });
    res.clearCookie(cardCookie(slug), { path: cookiePath(req) });
    return out;
  }
}

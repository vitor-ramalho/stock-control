import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpException,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { Public } from '../../common/decorators/public.decorator';
import { createRateLimiter } from '../../common/rate-limit';
import { safeEqualHex } from '../integrations/signature';
import { ApplePassService } from './apple-pass.service';
import { LoyaltyService } from './loyalty.service';

const limited = createRateLimiter(120);

interface CardAuth {
  id: string;
  tenantId: string;
  updatedAt: Date;
}

/**
 * Apple PassKit Web Service (developer.apple.com "Wallet Passes" web service reference), under
 * `webServiceURL` = <LOYALTY_PUBLIC_API_URL>/passkit. 404 while Apple is disabled.
 */
@Controller('passkit/v1')
@Public()
export class PassKitController {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly apple: ApplePassService,
    private readonly loyalty: LoyaltyService,
  ) {}

  /** "ApplePass <authenticationToken>" must match the card with this serial (constant-time). */
  private async auth(
    req: Request,
    passTypeId: string,
    serial: string,
    header: string | undefined,
  ): Promise<CardAuth> {
    const c = this.apple.config;
    if (!c || passTypeId !== c.passTypeId) throw new NotFoundException();
    if (limited(`ip:${req.ip}`))
      throw new HttpException('Too many requests', 429);
    const token = /^ApplePass (\S+)$/.exec(header ?? '')?.[1];
    if (!token || !/^[0-9a-f-]{36}$/i.test(serial))
      throw new UnauthorizedException();
    const [card] = await this.ds.query<(CardAuth & { authToken: string })[]>(
      `SELECT id, "tenantId", "updatedAt", "authToken" FROM loyalty_cards WHERE serial = $1`,
      [serial],
    );
    if (!card || !safeEqualHex(card.authToken, token))
      throw new UnauthorizedException();
    return card;
  }

  @Post('devices/:device/registrations/:passTypeId/:serial')
  async register(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('device') device: string,
    @Param('passTypeId') passTypeId: string,
    @Param('serial') serial: string,
    @Headers('authorization') authz: string | undefined,
    @Body() body: { pushToken?: unknown },
  ) {
    const card = await this.auth(req, passTypeId, serial, authz);
    const pushToken = typeof body?.pushToken === 'string' ? body.pushToken : '';
    if (!/^[0-9a-f]{16,200}$/i.test(pushToken) || device.length > 128) {
      throw new HttpException('Bad request', 400);
    }
    const rows = await this.ds.query<{ inserted: boolean }[]>(
      `INSERT INTO loyalty_apple_devices ("tenantId","cardId","deviceLibraryId","pushToken")
       VALUES ($1,$2,$3,$4)
       ON CONFLICT ("deviceLibraryId","cardId") DO UPDATE SET "pushToken" = EXCLUDED."pushToken"
       RETURNING (xmax = 0) AS inserted`,
      [card.tenantId, card.id, device, pushToken],
    );
    res.status(rows[0]?.inserted ? 201 : 200);
    return {};
  }

  @Delete('devices/:device/registrations/:passTypeId/:serial')
  @HttpCode(200)
  async unregister(
    @Req() req: Request,
    @Param('device') device: string,
    @Param('passTypeId') passTypeId: string,
    @Param('serial') serial: string,
    @Headers('authorization') authz: string | undefined,
  ) {
    const card = await this.auth(req, passTypeId, serial, authz);
    await this.ds.query(
      `DELETE FROM loyalty_apple_devices WHERE "deviceLibraryId" = $1 AND "cardId" = $2`,
      [device, card.id],
    );
    return {};
  }

  /** Serials of this device's passes updated since the tag (tag = epoch ms of the newest update). */
  @Get('devices/:device/registrations/:passTypeId')
  async updated(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('device') device: string,
    @Param('passTypeId') passTypeId: string,
    @Query('passesUpdatedSince') since?: string,
  ) {
    const c = this.apple.config;
    if (!c || passTypeId !== c.passTypeId) throw new NotFoundException();
    if (limited(`ip:${req.ip}`))
      throw new HttpException('Too many requests', 429);
    const sinceMs = /^\d{1,15}$/.test(since ?? '') ? Number(since) : 0;
    const rows = await this.ds.query<{ serial: string; ms: string }[]>(
      `SELECT c.serial, floor(extract(epoch FROM c."updatedAt") * 1000)::bigint AS ms
       FROM loyalty_apple_devices d JOIN loyalty_cards c ON c.id = d."cardId"
       WHERE d."deviceLibraryId" = $1 AND floor(extract(epoch FROM c."updatedAt") * 1000) > $2`,
      [device, sinceMs],
    );
    if (!rows.length) {
      res.status(204);
      return;
    }
    return {
      serialNumbers: rows.map((r) => r.serial),
      lastUpdated: String(Math.max(...rows.map((r) => Number(r.ms)))),
    };
  }

  @Get('passes/:passTypeId/:serial')
  async pass(
    @Req() req: Request,
    @Res() res: Response,
    @Param('passTypeId') passTypeId: string,
    @Param('serial') serial: string,
    @Headers('authorization') authz: string | undefined,
    @Headers('if-modified-since') ims: string | undefined,
  ) {
    const card = await this.auth(req, passTypeId, serial, authz);
    const modified = new Date(
      Math.floor(new Date(card.updatedAt).getTime() / 1000) * 1000,
    );
    if (ims && new Date(ims).getTime() >= modified.getTime()) {
      res.status(304).end();
      return;
    }
    const data = await this.loyalty.passData({ cardId: card.id });
    if (!data) throw new NotFoundException();
    res
      .status(200)
      .set({
        'Content-Type': 'application/vnd.apple.pkpass',
        'Last-Modified': modified.toUTCString(),
        'Cache-Control': 'no-store',
      })
      .send(await this.apple.build(data));
  }

  /** Device error logs: acknowledged, never stored (they can carry pass contents). */
  @Post('log')
  @HttpCode(200)
  log() {
    return {};
  }
}

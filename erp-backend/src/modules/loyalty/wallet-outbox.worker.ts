import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ApplePassService } from './apple-pass.service';
import { GoogleWalletService } from './google-wallet.service';
import { LoyaltyService } from './loyalty.service';

export const MAX_ATTEMPTS = 10;
const LEASE = `interval '5 minutes'`;
const PAUSE = `interval '1 hour'`;

/** 30 s, 60 s, 2 min … capped at 6 h. */
export const backoffSeconds = (attempts: number) =>
  Math.min(30 * 2 ** Math.max(0, attempts - 1), 6 * 3600);

interface Job {
  id: string;
  tenantId: string;
  cardId: string;
  attempts: number;
  /** nextAt as text: keeps microseconds for the compare-and-set. */
  lease: string;
}

/**
 * Decision 6: Wallet updates (Google PATCH, APNs) leave the credit path. Each row is the card's
 * "dirty" flag; the worker always pushes the current state, so retries are idempotent.
 */
@Injectable()
export class WalletOutboxWorker
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly log = new Logger('LoyaltyOutbox');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly loyalty: LoyaltyService,
    private readonly google: GoogleWalletService,
    private readonly apple: ApplePassService,
  ) {}

  onApplicationBootstrap() {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.LOYALTY_OUTBOX_DISABLED === 'true'
    )
      return;
    const ms = Number(process.env.LOYALTY_OUTBOX_INTERVAL_MS) || 15_000;
    this.timer = setInterval(() => void this.tick(), ms);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.processDue();
    } catch (e) {
      this.log.error(e instanceof Error ? e.message : String(e));
    } finally {
      this.running = false;
    }
  }

  /** Claims due rows with a lease (SKIP LOCKED: safe with several instances). Returns how many ran. */
  async processDue(limit = 50): Promise<number> {
    const [jobs] = await this.ds.query<[Job[], number]>(
      `UPDATE loyalty_wallet_outbox o SET "nextAt" = now() + ${LEASE}
       WHERE o.id IN (SELECT id FROM loyalty_wallet_outbox WHERE "doneAt" IS NULL AND "nextAt" <= now()
                      ORDER BY "nextAt" LIMIT $1 FOR UPDATE SKIP LOCKED)
       RETURNING o.id, o."tenantId", o."cardId", o.attempts, o."nextAt"::text AS lease`,
      [limit],
    );
    for (const job of jobs) await this.run(job);
    return jobs.length;
  }

  private async run(job: Job) {
    // Decision 4: module off / tenant suspended → passes stay as they are; resume when back on.
    if (!(await this.loyalty.available(job.tenantId))) {
      await this.ds.query(
        `UPDATE loyalty_wallet_outbox SET "nextAt" = now() + ${PAUSE} WHERE id = $1 AND "nextAt" = $2::timestamptz`,
        [job.id, job.lease],
      );
      return;
    }
    try {
      const data = await this.loyalty.passData({ cardId: job.cardId });
      if (data) {
        await this.google.sync(data);
        await this.pushApple(job.cardId);
      }
      // Only if no newer change re-armed the row meanwhile (that resets nextAt to now()).
      await this.ds.query(
        `UPDATE loyalty_wallet_outbox SET "doneAt" = now(), "lastError" = NULL WHERE id = $1 AND "nextAt" = $2::timestamptz`,
        [job.id, job.lease],
      );
    } catch (e) {
      const attempts = job.attempts + 1;
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 250); // status codes only, no PII
      this.log.warn(`card update failed (attempt ${attempts}): ${msg}`);
      await this.ds.query(
        `UPDATE loyalty_wallet_outbox SET attempts = $3, "lastError" = $4,
           "nextAt" = now() + make_interval(secs => $5),
           "doneAt" = CASE WHEN $3 >= ${MAX_ATTEMPTS} THEN now() ELSE NULL END
         WHERE id = $1 AND "nextAt" = $2::timestamptz`,
        [job.id, job.lease, attempts, msg, backoffSeconds(attempts)],
      );
    }
  }

  private async pushApple(cardId: string) {
    if (!this.apple.config) return;
    const rows = await this.ds.query<{ pushToken: string }[]>(
      `SELECT DISTINCT "pushToken" FROM loyalty_apple_devices WHERE "cardId" = $1`,
      [cardId],
    );
    const { gone } = await this.apple.push(rows.map((r) => r.pushToken));
    if (gone.length) {
      await this.ds.query(
        `DELETE FROM loyalty_apple_devices WHERE "cardId" = $1 AND "pushToken" = ANY($2)`,
        [cardId, gone],
      );
    }
  }
}

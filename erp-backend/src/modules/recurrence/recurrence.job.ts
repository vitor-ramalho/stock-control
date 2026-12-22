import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { RecurrenceService } from './recurrence.service';

/** Hourly sweep. Off in tests or with RECURRENCE_JOB_DISABLED=true. Safe to overlap: runs are UNIQUE. */
@Injectable()
export class RecurrenceJob
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly log = new Logger(RecurrenceJob.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly recurrence: RecurrenceService) {}

  onApplicationBootstrap() {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.RECURRENCE_JOB_DISABLED === 'true'
    ) {
      return;
    }
    const ms = Number(process.env.RECURRENCE_JOB_INTERVAL_MS) || 3_600_000;
    this.timer = setInterval(() => void this.tick(), ms);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    try {
      const n = await this.recurrence.runDueForEnabledTenants();
      if (n) this.log.log(`${n} recurring run(s) processed`);
    } catch (err) {
      this.log.error(err instanceof Error ? err.message : String(err));
    }
  }
}

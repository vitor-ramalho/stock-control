import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { ModuleKey } from '../entitlements/module-keys';
import { LedgerResult, LoyaltyLedgerService } from './loyalty-ledger.service';

export type HookResult =
  | LedgerResult
  | { status: 'ignored'; reason: 'MODULE_DISABLED' | 'NO_CUSTOMER' | 'ERROR' };

export const saleRef = (saleId: string) => `caixa:sale:${saleId}`;

/**
 * PDV → Fidelidade. Called AFTER the sale transaction commits; never throws, so a loyalty problem
 * can never fail or roll back a sale or a cancellation (CONTRACT decision 6). Logs carry ids only.
 */
@Injectable()
export class LoyaltyHooksService {
  private readonly log = new Logger('LoyaltyHooks');

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly entitlements: EntitlementsService,
    private readonly ledger: LoyaltyLedgerService,
  ) {}

  /** Q2: the sale's Customer phone, normalized by the ledger; no card → ignored NO_CARD (decision 7). */
  async onSaleClosed(
    tenantId: string,
    saleId: string,
    total: number,
    customerId: string | null | undefined,
  ): Promise<HookResult> {
    return this.safe(
      saleId,
      async () => {
        if (!customerId) return { status: 'ignored', reason: 'NO_CUSTOMER' };
        const [c] = await this.ds.query<{ phone: string | null }[]>(
          `SELECT phone FROM customers WHERE id = $1 AND "tenantId" = $2`,
          [customerId, tenantId],
        );
        if (!c?.phone) return { status: 'ignored', reason: 'NO_CARD' };
        return this.ledger.credit({
          tenantId,
          card: { phone: c.phone },
          sourceRef: saleRef(saleId),
          amountCents: Math.round(total * 100),
          origin: 'caixa',
        });
      },
      tenantId,
    );
  }

  onSaleCancelled(tenantId: string, saleId: string, actorUserId: string) {
    return this.safe(
      saleId,
      () =>
        this.ledger.reverse({
          tenantId,
          sourceRef: saleRef(saleId),
          origin: 'caixa',
          actorUserId,
        }),
      tenantId,
    );
  }

  private async safe(
    saleId: string,
    fn: () => Promise<HookResult>,
    tenantId: string,
  ): Promise<HookResult> {
    try {
      if (
        !(await this.entitlements.isEnabled(tenantId, ModuleKey.FIDELIDADE))
      ) {
        return { status: 'ignored', reason: 'MODULE_DISABLED' };
      }
      return await fn();
    } catch (e) {
      this.log.warn(
        `sale ${saleId.slice(0, 8)}: ${e instanceof Error ? e.message : String(e)}`,
      );
      return { status: 'ignored', reason: 'ERROR' };
    }
  }
}

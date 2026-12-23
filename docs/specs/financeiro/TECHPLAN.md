# Tech plan: Financeiro (pagar/receber, baixa, fluxo de caixa, DRE)   (← PRD: ./PRD.md)
Status: **draft** (awaiting Orchestrator approval) · 2026-12-23

## Approach
- New NestJS module `erp-backend/src/modules/finance` (controller prefix `finance`), guarded at controller level
  `@UseGuards(JwtAuthGuard, RolesGuard, ModuleGuard)` + `@RequiresModule(ModuleKey.FINANCEIRO)` + `@Roles(ADMIN, MANAGER)`.
  Same shape as `service-orders`. No new dependency (no chart lib, no event emitter).
- **Money:** keep the DB convention `decimal` (titles/payments `decimal(12,2)`), but every computation runs in
  integer cents: `money.ts` → `toCents(v: string|number) = Math.round(Number(v)*100)`, `fromCents(c) = c/100`.
  pg returns decimals as strings; finance responses always map money to **numbers in reais (2 dp)**. SQL report
  sums are `SUM(...)::text` → `toCents`. DTO amounts: `@IsNumber({maxDecimalPlaces:2}) @Min(0.01) @Max(99_999_999.99)`.
- **Installments (pure `splitSchedule`)**: `parcelas` → each `floor(total/N)` cents, remainder added to #1;
  `repetir` → N × full amount. Due dates anchored to the first date's day (`min(day, lastDayOfMonth)`, never chained:
  01-31 → 02-28 → 03-31). N 2–60. Same function backs `POST /finance/titles/preview` (frontend never re-implements it).
- **Timezone:** reuse `localDay()` from `modules/recurrence/recurrence-schedule.ts` (import as-is, no move).
  `dueDate`/`paidAt` are `date` columns (local Sao_Paulo day). Timestamps (`sales.createdAt`, `financial_entries.createdAt`)
  are UTC-naive (`common/utc-timezone.ts`) → bucket with `("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date`.
  Pure `isOverdue(title, today)` = status ∈ {aberto, parcial} && dueDate < today.date.
- **Transactional settle:** `settle(tenantId, titleId, dto, actorUserId|null, manager?)` (pattern of
  `BackofficeAuditService.record`: joins the caller's tx when `manager` given, else opens one):
  1. if `externalRef`: existing payment with `(tenantId, externalRef)` → return `{title, payment, alreadyApplied:true}`;
  2. `SELECT … FOR UPDATE` the title (tenant-scoped → 404 cross-tenant); status pago/cancelado → 409 `TITLE_NOT_OPEN`;
  3. cents check `0 < amount ≤ amount − paidAmount` else 422 `AMOUNT_EXCEEDS_BALANCE`;
  4. insert payment; cash entry when `paymentMethod=cash && registerCash!==false && actor` has an open register
     (`in` receber / `out` pagar, `category` = category name, `titleId`, `paymentMethod:'cash'`);
  5. recompute `paidAmount` = sum of non-reversed payments, status, `paidAt` = max paidAt.
  Concurrent same-ref race: unique violation `23505` on `externalRef` → re-read and return `alreadyApplied:true`.
- **Estorno = soft reverse** (`reversedAt`, `reversedBy`), not delete. *Deviation from PRD F4 wording, decision below:*
  keeps the audit trail (Q5) and keeps the `externalRef` row, so a cobrança webhook replay after an estorno returns
  `alreadyApplied` instead of re-settling money. Every sum filters `"reversedAt" IS NULL`. Cash entry: register still
  open → delete entry; closed → 409 `CASH_REGISTER_CLOSED`; non-cash always reversible.
- **Categories seeding:** pure-SQL `seedFinanceCategories(manager, tenantId)` (in `finance/finance-categories.seed.ts`):
  inserts the 10 defaults only when the tenant has **no** category (`WHERE NOT EXISTS`), so enable→disable→enable and
  deleted defaults never come back. Called inside `EntitlementsService.set()`'s tx when `module===FINANCEIRO && enabled`
  (one line; toggle already audit-logged). `ensureSystemCategory(m, tenantId, 'Serviços'|'Vendas')` upserts
  (`ON CONFLICT DO NOTHING`) where the code needs it (OS billing) so tenants enabled by SQL/plans never break.
- **OS billing** (`ServiceOrdersService.bill`, inside the existing `transition` tx): `financeOn = entitlements.isEnabled`.
  Off → byte-for-byte today's path (paymentMethod required, inline FinancialEntry); `dueDate` given while off → 400.
  On → `finance.createTitles(…, m)` (receber, origin `os`, originId = OS id, category Serviços, customer, `o.total`);
  à vista → `finance.settle(…, {registerCash:true, source:'manual'}, userId, m)` (replaces the inline entry, so one entry);
  a prazo → title stays aberto. Partial unique index `(tenantId, originId) WHERE origin='os'` = one title per OS.
- **Recurrence:** `recurring_contracts.dueDays int default 5` (DTO 0–90). In `runContract`: `autoBill && !paymentMethod`
  and financeiro on → `bill({dueDate: addDays(today.date, dueDays)})`; financeiro off keeps today's note. Idempotency unchanged.
- **Reports** (`finance-reports.service.ts`, raw SQL, one query per source, no N+1): cash-flow, DRE, summary per PRD F6–F8.
  Realized-in "avulso" = `financial_entries` with `saleId IS NULL AND titleId IS NULL` (so a cash settle counts once).
  Closed sales by `createdAt` local day. Running balance starts at 0 at `from` (no bank accounts in v1).
  "Vencidos" = snapshot of all overdue open balance (independent of the range).
- **Rejected:** PDV sales as titles (Q1); a stored `vencido` status/job (Q3); expense recurrence job (Q4); chart lib
  (none installed → table only, per PRD UI contract).

## Impact map
**Backend (new)** `src/modules/finance/`: `finance.module.ts`, `finance.controller.ts`, `finance.service.ts`
(categories, titles, settle, reverse, cancel, listReceivables), `finance-reports.service.ts`, `money.ts`,
`finance-schedule.ts` (+`.spec`: splitSchedule, isOverdue, addMonthsClamped), `finance-categories.seed.ts`,
`finance.service.spec.ts`, `entities/{financial-category,financial-title,financial-title-payment}.entity.ts`, `dto/finance.dto.ts`.
`src/migrations/1768700000000-CreateFinance.ts` (next after `1768600000000-CreateRecurrence`): 3 tables + enums,
`financial_entries."titleId" uuid NULL` (FK SET NULL, index), `recurring_contracts."dueDays" int NOT NULL DEFAULT 5`.
Indexes: categories UNIQUE `(tenantId, kind, lower(name))`; titles `(tenantId, type, status, dueDate)`, `(tenantId, groupId)`,
UNIQUE partial `(tenantId, originId) WHERE origin='os'`; payments `(tenantId, titleId)`, UNIQUE partial `(tenantId, externalRef) WHERE externalRef IS NOT NULL`, `(tenantId, paidAt)`.
`src/commands/seed-financeiro.ts` (standalone `NestFactory.createApplicationContext(AppModule)`; refuses `NODE_ENV=production`).
**Backend (modified)** `entitlements/module-keys.ts` (+`FINANCEIRO`, no dependency, not default) + `module-keys.spec.ts`;
`entitlements/entitlements.service.ts` (seed call); `app.module.ts` (FinanceModule); `financial-entry/entities/financial-entry.entity.ts` (+titleId);
`service-orders/dto/service-order.dto.ts` (BillDto: `paymentMethod` `@ValidateIf(!dueDate)`, `dueDate?` `@IsDateString`);
`service-orders/service-orders.service.ts` + `.module.ts` (import FinanceModule); `recurrence/entities/recurring-contract.entity.ts`,
`recurrence/dto/recurrence.dto.ts`, `recurrence/recurrence.service.ts`; `package.json` script `seed:financeiro`.
`test/finance.e2e-spec.ts` (new); `test/service-orders.e2e-spec.ts`, `test/recurrence.e2e-spec.ts` stay green unchanged (AC17).
**Frontend (new)** `app/(dashboard)/financeiro/page.tsx` (tabs via `?tab=pagar|receber|fluxo|dre|categorias`, `ModuleGate`);
`hooks/use-finance.ts` (types + react-query hooks); `components/financeiro/{titles-table,title-form-dialog,settle-dialog,
title-detail-sheet,cash-flow-view,dre-view,categories-view,status-badge}.tsx`.
**Frontend (modified)** `lib/labels.ts` (`financeiro` in MODULE_KEYS/MODULE_INFO → backoffice toggle appears automatically;
title status/type labels); `components/layout/sidebar.tsx` (item, `canManageProducts`, `module:'financeiro'`);
`app/(dashboard)/dashboard/page.tsx` (3 cards when enabled); `app/(dashboard)/servicos/detalhe/page.tsx` + `hooks/use-service-orders.ts`
(à vista | a prazo radio, `dueDate`); `components/recorrencia/contract-form.tsx` + `hooks/use-recurrence.ts` (method optional + `dueDays` when financeiro on).
**Architecture note:** first module that other modules write into (`service-orders` → `finance`); dependency is one-way
(finance imports nothing from service-orders). Update `docs/` arch notes at curate.

## API contract (frozen for BACKEND ∥ FRONTEND)
All under `/finance`, JWT, ADMIN|MANAGER, module `financeiro`. Money = number (reais, ≤2 dp). Dates `YYYY-MM-DD`.
Errors: 400 validation (Nest default shape), 403 `{code:'MODULE_DISABLED',module:'financeiro'}` / role, 404 cross-tenant,
409 `{code}` ∈ `CATEGORY_DUPLICATE|CATEGORY_SYSTEM|TITLE_HAS_PAYMENTS|TITLE_NOT_OPEN|TITLE_LOCKED_FIELDS|CASH_REGISTER_CLOSED|PAYMENT_ALREADY_REVERSED`,
422 `{code:'AMOUNT_EXCEEDS_BALANCE', balance}`, 400 `{code:'CATEGORY_KIND_MISMATCH'|'CATEGORY_INACTIVE'}`. Every error has pt-BR `message`.
```ts
type Category = { id; name; kind:'receita'|'despesa'; active:boolean; isSystem:boolean; inUse:boolean };
type Title = { id; type:'pagar'|'receber'; description; categoryId; categoryName; customerId:string|null; customerName:string|null;
  counterpartyName:string|null; dueDate; amount:number; paidAmount:number; balance:number;
  status:'aberto'|'parcial'|'pago'|'cancelado'; overdue:boolean; paidAt:string|null; origin:'manual'|'os'|'recorrencia';
  originId:string|null; notes:string|null; groupId:string|null; installmentNumber:number|null; installmentCount:number|null;
  createdAt; updatedAt };
type Payment = { id; titleId; amount:number; paidAt; paymentMethod:'cash'|'credit_card'|'debit_card'|'pix';
  source:'manual'|'cobranca'; externalRef:string|null; cashEntryId:string|null; reversedAt:string|null; createdBy:string|null; createdAt };
```
| Method + path | Body / query | 2xx response |
|---|---|---|
| GET `/categories` | `?kind&includeInactive` | `Category[]` |
| POST `/categories` | `{name(1–60), kind}` | `Category` (409 duplicate) |
| PATCH `/categories/:id` | `{name?, active?}` | `Category` (409 system rename) |
| DELETE `/categories/:id` | – | `{deleted:true}` or `{deactivated:true}` (409 system) |
| GET `/titles` | `?type(req)&status(aberto,parcial,pago,cancelado,vencido)&dueFrom&dueTo&categoryId&search&page=1&pageSize=20(≤100)` | `{items:Title[], total, page, pageSize}` (order dueDate ASC) |
| GET `/titles/:id` | – | `Title & {payments:Payment[]}` |
| POST `/titles/preview` | same as create | `{dueDate, amount, installmentNumber, installmentCount}[]` |
| POST `/titles` | `{type, description(1–200), categoryId, customerId?, counterpartyName?(≤120), dueDate, amount, notes?, schedule?:{mode:'parcelas'|'repetir', count:2–60}}` | `Title[]` (201) |
| PATCH `/titles/:id` | `{description?, categoryId?, notes?, customerId?, counterpartyName?, dueDate?, amount?}` | `Title` (409 `TITLE_LOCKED_FIELDS` if money/date/party after a payment) |
| POST `/titles/:id/cancel` | – | `Title` (409 has payments / not open) |
| POST `/titles/:id/payments` | `{amount, paidAt?(≤today), paymentMethod, registerCash?=true}` | `{title, payment, alreadyApplied}` (source forced `manual`) |
| DELETE `/titles/:id/payments/:paymentId` | – | `Title` (estorno) |
| GET `/cash-flow` | `?from&to(≤366d)&groupBy=day|month` | `{buckets:{key, realizedIn, realizedOut, forecastIn, forecastOut, balance}[], overdue:{in, out}, totals:{realizedIn, realizedOut, forecastIn, forecastOut}}` |
| GET `/dre` | `?month=YYYY-MM` | `{month, receitas:{category, amount}[], despesas:{category, amount}[], totalReceitas, totalDespesas, result, previous:{same shape minus previous}}` |
| GET `/summary` | – | `{today, payToday:{count,sum}, receiveToday:{count,sum}, overduePay:{count,sum}, overdueReceive:{count,sum}, monthProjected}` |

Outside `/finance`: `POST /service-orders/:id/bill` body `{paymentMethod?, dueDate?}` (one of them required; `dueDate` only with
financeiro → else 400); recurrence create/update `dueDays?: 0–90`.
**Service contract for cobrança (in-process, exported by FinanceModule):**
`settle(tenantId, titleId, {amount, paidAt?, paymentMethod, source:'cobranca', externalRef, registerCash:false}, actorUserId|null, manager?) → {title, payment, alreadyApplied}`;
`listReceivables(tenantId, {status?: TitleStatus[], dueFrom?, dueTo?, overdue?: boolean}) → Title[]` (type receber only, dueDate ASC, cap 500);
`createTitles(tenantId, dto, actorUserId|null, manager?) → Title[]` (for the "Multa e juros" receivable); `getTitle(tenantId, id)`.

## Test strategy
- **Unit** (`finance-schedule.spec`, `finance.service.spec`, `module-keys.spec`): split 100,00/3 = 33,34/33,33/33,33 and dates
  01-31→02-28→03-31 (AC7); repetir 12 (AC8); 1,00/3 and 0,02/3 edge (remainder, no zero installment → 400 when floor=0);
  `isOverdue` at 2027-01-11T02:30Z vs 03:00Z, pago/cancelado never (AC9); toCents for `'0.1'+'0.2'` style sums (AC23);
  settle status transitions + exceeds balance (AC11) with a mocked manager.
- **e2e** `test/finance.e2e-spec.ts` (real Postgres, own tenants, pattern of `recurrence.e2e-spec.ts`; tenants A (all modules
  incl. financeiro via backoffice PUT), B (financeiro), C (servicos only, no financeiro)): AC1–22 one `it` per AC group, incl.
  concurrent double settle with same externalRef via `Promise.all` (one payment), DRE figures of AC19 with sales inserted by SQL
  at fixed Jan/2027 dates, cross-tenant 404 on every write (AC22), CASHIER 403 (AC3).
- **Regression AC17:** existing `service-orders.e2e-spec.ts` and `recurrence.e2e-spec.ts` must pass unmodified; plus one case in
  the finance spec: tenant C bills an OS → no row in `financial_titles`, one FinancialEntry as before.
- **Frontend:** no test runner exists → `npx tsc --noEmit`, `npm run lint`, `npm run build` (static export) + the GIF (AC24).
- Commands: `cd erp-backend && npm test && npm run test:e2e` (migrated DB, `npm run migration:run` first).

## Demo seed (`npm run seed:financeiro`, dev only)
Idempotent by slug `demo-financeiro` (deletes and recreates that tenant). Admin `admin@demo-financeiro.test` / `Demo@123`.
Modules via `EntitlementsService.set` (caixa, pdv, estoque, servicos, financeiro → seeds categories). All dates relative to `localDay(now)`.
- Payables via `FinanceService.createTitles`: Aluguel 1.500,00 repetir 12 from next day-5; Fornecedor X 900,00 parcelas 3 from +7d;
  Energia 280,00 due −3d (overdue); Internet 120,00 due today.
- Receivables: 2 OS via `ServiceOrdersService` create→start→conclude→`bill({dueDate})` (one with dueDate −2d via direct date: bill
  with +30d then `UPDATE financial_titles SET "dueDate"` — dueDate in the past is rejected by the API on purpose); a manual receber
  600,00 settled 200,00 pix (parcial); a manual receber 350,00 settled in full (pago).
- One paid payable this month (Aluguel #1 if due) so the DRE has despesas; 15 closed sales split this/last month inserted by SQL
  (closed register, backdated `createdAt`, mixed methods). Prints the expected DRE numbers for the GIF check.

## Task breakdown
| # | Task | Size | Owner | Acceptance test |
|---|---|---|---|---|
| B1 | Migration + entities + ModuleKey `financeiro` + seed hook in `EntitlementsService.set` + `money.ts` + `finance-schedule.ts` (+spec) | sr | backend | unit AC7–9, 23; e2e AC1, 2 |
| B2 | FinanceModule: categories CRUD, titles CRUD/preview/cancel, list filters, controller guards/roles | sr | backend | e2e AC3–6, 8, 10, 13 (cancel part), 22 |
| B3 | `settle` / reverse (row lock, idempotent externalRef, cash entry, soft reverse) + `listReceivables`/`createTitles` exports | sr | backend | unit AC11; e2e AC11–15, 22 |
| B4 | OS billing a prazo/à vista via finance + recurrence `dueDays` | sr | backend | e2e AC16–18; existing OS/recurrence e2e green |
| B5 | Reports: cash-flow, DRE, summary | sr | backend | e2e AC19–21 |
| B6 | `seed:financeiro` command | jr | backend | runs twice on dev DB without error; prints DRE that matches `/finance/dre` |
| F1 | labels + sidebar + `use-finance.ts` + `/financeiro` shell (tabs, ModuleGate) + Categorias tab | jr | frontend | AC1 (no sidebar item), AC4/5 via UI; tsc/lint/build |
| F2 | Pagar/Receber tables (filters, badges, pagination, states) + title form dialog with preview + detail sheet (payments, estorno, cancel) | sr | frontend | AC6–8, 13, 14 manual check on seed |
| F3 | Settle dialog ("Lançar no caixa" only cash + `useCurrentCashRegister` open) | jr | frontend | AC11, 12 manual |
| F4 | Fluxo de caixa + DRE views + dashboard cards (link `/financeiro?tab=receber&status=vencido`) | jr | frontend | AC19–21 numbers equal API |
| F5 | OS bill dialog à vista/a prazo + recurrence form `dueDays` | jr | frontend | AC16, 18 via UI |
| V | code-review, QA vs AC1–24, GIF on seed | — | orchestrator + qa | AC24 |

Order: B1 → (B2 ∥ F1) → B3 → (B4 ∥ B5 ∥ F2 ∥ F3) → (B6 ∥ F4 ∥ F5) → V. Frontend builds against the frozen contract above.

## Risks / rollout
- `planos` enabling `financeiro` must go through `EntitlementsService.set` (or call `seedFinanceCategories`), else a tenant
  gets only the lazily-ensured system categories. Flagged for the planos TECHPLAN.
- OS billing behaviour change is gated by entitlement; regression covered by unchanged e2e suites.
- Historical OS cash entries (pre-activation, no titleId) appear in cash-flow/DRE as "Caixa (avulso)" in — accepted (no backfill).
- Branch `feat/financeiro-cobranca`; cobrança builds on B3's exports, so B3 merges before cobrança's settle wiring. No push to main.

## Gate decision (2026-12-23, orchestrator)
APPROVED. Decision 2 (soft reverse with reversedAt/reversedBy instead of delete) accepted — it supersedes the PRD's
F4 "delete" wording for audit + webhook-replay safety. Decisions 1, 3–8 accepted. Notes:
- Branch feat/produtos-peso is introducing a shared `numeric` TypeORM transformer (erp-backend/src/common). Do not
  invent a second one; keep money in cents via toCents/fromCents in the service layer and reconcile with that
  transformer at merge time (orchestrator).
- planos must enable financeiro via EntitlementsService.set (category seed) — recorded for the planos TECHPLAN.
- Local DB for this worktree: database `erp_fin` (already created; erp-backend/.env points to it). Never use the
  `erp_demo` database of the other branch.

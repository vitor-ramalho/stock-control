# PRD: Financeiro (contas a pagar/receber, fluxo de caixa, DRE)
Status: **approved** · Stakeholder: Vitor · Date: 2026-12-23

## Problem / why
- **What exists today:** only cash-register entries (`financial_entries`, always tied to an open
  `cash_register`). PDV sales and billed OS write an `in` entry, and only when the user has a register open.
- **What is missing:** the shop cannot record what it owes (rent, supplier, energy) or what it will
  receive (OS fiado, monthly contract), cannot see what is due today or overdue, and has no view of the
  month's result.
- **Billing an OS today means "paid now":** `BillServiceOrderDto` only takes `paymentMethod`. There is no
  "a prazo". Recurrence with `autoBill` but no payment method leaves the OS concluded and unbilled.
- **Goal:** a small, sellable `financeiro` module that a small shop actually uses every day, and the
  receivables base the parallel `cobranca` PRD builds on.

## Users & job-to-be-done
- **Owner / manager (ADMIN, MANAGER):** register bills to pay and amounts to receive, settle them
  (fully or partially), see today's and overdue items, the cash-flow forecast and the month's result.
- **Cashier (CASHIER):** no access to the module. Cash received through a settle still shows in their
  register as today.
- **softV operator (backoffice):** turns `financeiro` on per tenant.

## Scope
### In
- **F1. Module key `financeiro`.**
  - Added to `ModuleKey`. No dependency (it works without `caixa`/`pdv`/`servicos` and reads them when present).
  - Not part of `DEFAULT_MODULES`: it is sold separately.
  - Enforced with `@RequiresModule(ModuleKey.FINANCEIRO)` on all new endpoints.
  - Sidebar item "Financeiro" (`module: 'financeiro'`, ADMIN/MANAGER only). Backoffice toggle works
    through the existing module list.
- **F2. Categories (plano de contas, one level).**
  - `financial_categories`: tenantId, name, kind `receita | despesa`, active, isSystem.
  - Seeded the first time the module is enabled, idempotent:
    - Receitas: Vendas (system), Serviços (system), Outras receitas.
    - Despesas: Aluguel, Fornecedores, Salários, Energia/Água/Internet, Impostos, Taxas de cartão,
      Outras despesas.
  - Name unique per tenant + kind. A category in use is deactivated, never deleted. System categories
    cannot be renamed or removed.
- **F3. Títulos (contas a pagar e a receber).**
  - Entity `financial_titles`:
    - type `pagar | receber`, description, categoryId;
    - counterparty: `customerId` (optional) or free-text `counterpartyName` (supplier);
    - dueDate (date only), amount (decimal 12,2), paidAmount, status `aberto | parcial | pago | cancelado`;
    - paidAt (last settle), origin `manual | os | recorrencia`, originId, notes;
    - installment fields: `groupId`, `installmentNumber`, `installmentCount`.
  - **`vencido` is derived, never stored:** `status ∈ {aberto, parcial}` and dueDate < today in
    America/Sao_Paulo (reuse `localDay()` from `recurrence-schedule.ts`). The API returns `overdue: boolean`.
  - **Parcelamento:** "N parcelas mensais" (2–60) splits the amount into N titles in cents. Each
    installment is `floor(total/N)`, and the remainder goes to the 1st one. Due dates are monthly from
    the first one; a missing day is clamped to the month's last day.
  - **Despesa fixa mensal:** "repetir por N meses" (2–60) creates N titles of the full amount up front.
    There is no job and nothing open-ended.
  - Edit is allowed while there are no payments (description, category, counterparty, dueDate, amount).
    After a payment, only description, category and notes can be edited.
  - Cancel is allowed only when `paidAmount = 0`. Otherwise 409 `TITLE_HAS_PAYMENTS`: reverse the
    payments first.
- **F4. Baixa (settle) and estorno.**
  - `financial_title_payments`:
    - titleId, amount, paidAt, paymentMethod (`PaymentMethod` enum);
    - source `manual | cobranca`, externalRef (unique per tenant when present);
    - cashEntryId (nullable), createdBy.
  - `FinanceService.settle()` does everything in one transaction:
    - validates `0 < amount ≤ amount − paidAmount`;
    - inserts the payment, updates paidAmount, status (`parcial`/`pago`) and paidAt.
  - **Cash register entry:** created only when `paymentMethod = cash`, the acting user has an open
    register and `registerCash` is set (default true). It is `in` for receber and `out` for pagar,
    with category = the title category name and `titleId` set. If there is no open register, the settle
    still succeeds with no cash entry.
  - **Estorno (reverse a payment):** deletes the payment and recomputes the status.
    - If the payment has a cash entry and that register is still open, the entry is deleted.
    - If that register is already closed, 409 `CASH_REGISTER_CLOSED`.
- **F5. Automatic receivables (only when the tenant has `financeiro`).**
  - **OS billing:**
    - `BillServiceOrderDto` gains an optional `dueDate`. With `dueDate` (a prazo), `paymentMethod` is
      optional.
    - Billing always creates one receber title: origin `os`, category Serviços, amount `o.total`,
      customer from the OS.
    - When billed à vista, the title is settled immediately through `settle()`. This replaces today's
      inline FinancialEntry, with the same cash-register behaviour.
    - When billed a prazo, the title stays `aberto` and no cash entry is made.
  - **Without `financeiro`:** OS billing behaves exactly as today.
  - **Recurrence:**
    - The contract gains `dueDays` (int, default 5).
    - A contract with `autoBill` and no `paymentMethod` is now billed a prazo with
      dueDate = run date + dueDays (financeiro on only).
    - With `paymentMethod`, it is billed à vista as today.
    - Idempotency is unchanged: one OS, and therefore one title, per contract per competence.
  - **PDV sales do not create titles.** Reports read closed `sales` directly. This avoids duplication.
- **F6. Fluxo de caixa** (`GET /finance/cash-flow?from&to&groupBy=day|month`).
  - Columns per bucket:
    - realized in: closed sales + receber payments + manual register `in` entries not linked to a sale
      or title;
    - realized out: pagar payments + manual register `out` entries;
    - forecast in/out: open balance (amount − paidAmount) of aberto/parcial titles by dueDate.
  - Overdue open balances fall into a separate "Vencidos" line, not today's bucket.
  - Plus the running balance of realized amounts. Buckets are dates in America/Sao_Paulo.
- **F7. DRE simplificado** (`GET /finance/dre?month=YYYY-MM`, cash basis).
  - Receitas by category: Vendas = closed sales of the month, plus receber payments by category.
  - Despesas by category: pagar payments, plus manual register `out` entries under "Caixa (avulso)".
  - Result = receitas − despesas, plus the same figures for the previous month for comparison.
- **F8. Dashboard and summary.**
  - `GET /finance/summary`: a pagar hoje, a receber hoje, vencidos (pagar/receber: count + sum) and the
    month's projected balance.
  - The dashboard shows these cards when `financeiro` is enabled.

### Out
- **Charges/reminders:** PIX BR Code, payment link, WhatsApp/email reminders and automatic settle
  on payment. These are the `cobranca` PRD; this PRD only gives the contract below.
- **Later (v2):** OFX/bank reconciliation; bank accounts/multiple wallets (only "caixa" vs "fora do
  caixa" now); accountant export (CSV/SPED); accrual-basis DRE; category hierarchy; attachments; card
  fee / receivable-date forecast for PDV card sales.
- **Not planned:** boleto issuing (bank integration; cobrança uses PIX); multi-currency; interest/fine
  on overdue titles (cobrança may add it on the charge); editing/deleting historical `financial_entries`.
- **No backfill:** past OS and entries are not turned into titles. Reports cover sales/entries
  historically and titles from activation onward.

## Contract for cobrança (stable interface owned by this PRD)
- **Receivable** = `financial_titles` with `type='receber'`. Fields cobrança may read:
  - `id, tenantId, description, customerId, counterpartyName`;
  - `amount, paidAmount`, open balance = `amount − paidAmount`;
  - `dueDate (YYYY-MM-DD, America/Sao_Paulo), status, overdue, origin, originId`;
  - `installmentNumber/installmentCount, createdAt, updatedAt`.
  - Cobrança must keep its own data (charges, txid, reminders) in its own tables keyed by `titleId`.
    It never writes title columns directly.
- **Settle** (the only write path):
  ```ts
  FinanceService.settle(tenantId, titleId, {
    amount, paidAt?, paymentMethod, source: 'cobranca', externalRef, registerCash: false,
  }, actorUserId | null)
  ```
  - Returns `{ title, payment, alreadyApplied }`.
  - **Idempotent on `(tenantId, externalRef)`:** a repeat returns the existing payment with
    `alreadyApplied: true` and no change.
  - Amount above the open balance gives 422 `AMOUNT_EXCEEDS_BALANCE`. A title that is `cancelado` or
    `pago` gives 409 `TITLE_NOT_OPEN`.
  - HTTP mirror for the UI: `POST /finance/titles/:id/payments`.
- **Status it can rely on:**
  - `aberto → parcial → pago`, and `aberto → cancelado` only with no payments;
  - estorno moves back from `pago`/`parcial`;
  - `overdue` is computed per request.
  - A cancelled title must stop its charges: cobrança checks status before sending.
- **Events:** none in the MVP (`@nestjs/event-emitter` is not a dependency; adding one is not justified).
  Cobrança reads `status`/`paidAmount` on demand; `settle()` is synchronous and returns the new state.
- **Listing** for reminders: `FinanceService.listReceivables(tenantId, { status?, dueFrom?, dueTo?, overdue? })`.

## Acceptance criteria
### F1 Module
1. Given a tenant without `financeiro`, when its user calls any `/finance/*` endpoint, then the API
   answers 403 `{code:"MODULE_DISABLED", module:"financeiro"}` and the sidebar has no "Financeiro".
2. Given the superadmin enables `financeiro`, then the default categories exist exactly once (enable →
   disable → enable creates no duplicates), and the toggle is audit-logged.
3. A CASHIER calling `/finance/*` gets 403. ADMIN and MANAGER get 200.

### F2 Categories
4. Creating a duplicate name in the same tenant and kind gives 409. The same name in another tenant is allowed.
5. Given a category used by a title, when it is deleted, then it is deactivated (hidden from pickers,
   kept on existing titles and reports). An unused one is removed. A system category gives 409.

### F3 Titles
6. Creating a pagar title of R$ 1.500,00 due 2027-01-10 ("Aluguel", supplier "Imobiliária X") gives
   status `aberto`, overdue false, paidAmount 0.
7. Installments: R$ 100,00 in 3x with the first due 2027-01-31 gives 33,34 / 33,33 / 33,33 (sum exactly
   100,00), due 2027-01-31, 2027-02-28 and 2027-03-31, with the same groupId and numbered 1/3..3/3.
8. "Repetir 12 meses" of R$ 1.500,00 creates 12 titles of 1.500,00 on consecutive months.
9. Overdue in America/Sao_Paulo, title due 2027-01-10: at 2027-01-11 02:30 UTC (01-10 23:30 local)
   overdue = false; at 2027-01-11 03:00 UTC overdue = true. A `pago` or `cancelado` title is never overdue.
10. Amount ≤ 0, more than 2 decimals, or N outside 2–60 gives 400. A customerId from another tenant gives 404.

### F4 Settle / estorno
11. A partial payment of 500,00 on a 1.500,00 title gives status `parcial` and paidAmount 500,00. Then
    1.000,00 gives `pago`, with paidAt = the last payment. A payment above the balance gives 422.
12. Settling a receber in `cash` with the user's register open creates one `in` FinancialEntry linked
    to the title, visible in that register's summary. With no open register, the settle succeeds and
    creates no entry. `pix`/card never create an entry.
13. Cancelling a title with payments gives 409 `TITLE_HAS_PAYMENTS`. After reversing all payments,
    cancel works. Cancelling a `pago` title through the API is impossible.
14. Reversing a cash payment whose register is closed gives 409 `CASH_REGISTER_CLOSED`. A non-cash
    payment can always be reversed.
15. Settling twice with the same externalRef creates one payment; the second returns `alreadyApplied: true`.

### F5 Automatic receivables
16. With `financeiro`, billing an OS of R$ 300,00 a prazo (dueDate +30d) creates one receber title
    (origin os, category Serviços, customer of the OS) `aberto`, with no FinancialEntry. Billing à vista
    in cash with a register open creates a `pago` title plus one `in` entry (not two).
17. Without `financeiro`, OS billing is unchanged: no title, and the existing tests pass.
18. A recurrence contract with autoBill and no paymentMethod, run twice on the same day, gives exactly
    one billed OS and one receber title due run date + dueDays.

### F6–F8 Reports
19. Given in Jan/2027 closed sales of 2.000,00, receber payments of 800,00 (Serviços) and pagar payments
    of 1.500,00 (Aluguel) + 300,00 (Energia), the DRE gives receitas 2.800,00, despesas 1.800,00,
    result 1.000,00. Open titles do not affect the DRE.
20. Cash-flow by day shows realized vs forecast. A cash settle that also wrote a register entry is
    counted once. Overdue open balances appear in "Vencidos".
21. Summary shows "a pagar hoje", "a receber hoje" and vencidos (count + sum) per America/Sao_Paulo today.

### Isolation & validation
22. Tenant A cannot read, settle, reverse or cancel tenant B's titles, payments or categories (404).
    Reports only aggregate the caller's tenant.
23. Backend unit + e2e tests cover 1–22. Money is computed in integer cents (no float sums).
24. A claude-in-chrome GIF on seeded data shows: dashboard cards; creating a 3x payable; a partial
    settle on a receivable; an OS billed a prazo appearing in Contas a receber; Fluxo de caixa and DRE.

## UI contract (Next.js, reuse `components/ui/*`, `currency-input`, `customer-picker`, `states`, `confirm-dialog`)
- **`/financeiro`** (tabs, `ModuleGate module="financeiro"`):
  - **Contas a pagar / Contas a receber:**
    - a table with filters (status incl. "vencido", period, category, search);
    - an overdue badge in red, parcial in amber;
    - row actions: Baixar, Estornar (in detail), Editar, Cancelar (confirm-dialog);
    - "Novo título" opens a dialog with an installment/repeat toggle and a preview of the generated
      installments before saving.
  - **Baixa dialog:** amount (prefilled with the balance), date, method, and the "Lançar no caixa"
    checkbox, visible only for cash with a register open.
  - **Fluxo de caixa:** period picker, day/month toggle, table (Entradas/Saídas realizadas, Previstas,
    Saldo) and a simple bar chart if one already exists, else the table only.
  - **DRE:** month picker, receitas/despesas by category, result, previous month column.
  - **Categorias:** list by kind, create/rename/deactivate.
- **States:** spinner; `EmptyState` ("Cadastre sua primeira conta"); `ErrorState`+retry; 403 → ModuleGate.
- **Dashboard:** 3 cards (A pagar hoje, A receber hoje, Vencidos) linking to the filtered list, only when enabled.
- **OS billing dialog:** a "Pagamento: à vista | a prazo" radio, shown when financeiro is on. A prazo
  shows dueDate (default +30d), and the method becomes optional.

## Seed / demo data (for the GIF)
- A demo tenant with `financeiro` + `servicos` + `pdv`/`caixa`. Data relative to "today":
  - **Payables:** Aluguel 1.500,00 monthly × 12 from the 5th; Fornecedor 900,00 in 3x; Energia 280,00
    overdue 3 days; Internet 120,00 due today.
  - **Receivables:** 2 OS a prazo (one overdue, one due in 10 days); one partial 200/600; one paid.
  - **Sales:** ~15 closed sales across this and last month, so the DRE and cash flow are non-trivial.
- Implemented as a dev-only seed command (`seed:financeiro`), never run in production.

## Success signal
On a seeded tenant the owner opens the dashboard, sees "Vencidos: 2", settles one, and the DRE for the
month matches the hand-computed figures in criterion 19.

## Open questions (with recommended answer)
- **Q1. Should PDV sales become titles?** No. They are read from `sales` (closed) in the reports. This
  avoids double records and migration.
- **Q2. Does `financeiro` depend on `caixa`?** No hard dependency. The cash entry on settle is optional.
  It is not in the defaults; enable it per tenant (the seed enables it).
- **Q3. Is "vencido" a stored status?** No, it is derived per request in America/Sao_Paulo. There is no
  nightly job and no drift.
- **Q4. Is an expense recurrence job needed?** No. Generate N titles up front (max 60). Open-ended
  recurrence is v2.
- **Q5. Can a paid title be cancelled?** No. Reverse the payments first (an audit trail via payments).
- **Q6. Can a settle exceed the balance (troco/juros)?** No (422). Interest/fines are cobrança's
  concern and are recorded as a separate receita title if needed.
- **Q7. Should past OS be backfilled?** No. Titles start at activation.
- **Q8. Does billing à vista create a title even without a prazo?** Yes, settled immediately, so the
  DRE "Serviços" uses one source. FinancialEntry is never counted twice: entries with `titleId` are
  excluded from the "avulso" lines.

## Gate decision (2026-12-23, orchestrator acting as Stakeholder by delegation)
APPROVED. Q1–Q8 recommendations accepted as written. The "Contract for cobrança" section is authoritative;
the cobrança PRD/TECHPLAN must conform to it (reconciled by the orchestrator at the cobrança gate).
`financeiro` will also be part of the plan tiers defined in docs/specs/planos/ (bundles of ModuleKeys).

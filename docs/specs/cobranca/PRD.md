# PRD: Cobrança (PIX charges, public charge link, reminder schedule, overdue view)
Status: **approved** · Stakeholder: Vitor · Date: 2026-12-23

## Problem / why
- **Today:** the Caixa records what a customer owes (OS billing, recurrence, and soon the receivables
  from `financeiro`). Collecting the money happens outside the system: the owner types a PIX key into
  WhatsApp, checks the bank app, and keeps a mental list of who is late.
- **The pain:** money is lost to forgotten reminders, nobody can tell at a glance who is late or by
  how much, and the customer gets no clean "pay here" link.
- **The goal:** each receivable becomes a charge that can be paid by PIX from a public link, with a
  reminder schedule and a view of overdue customers. MVP cost to the tenant: zero, so no gateway is
  needed. Automatic confirmation by a gateway comes in through a port, as a later adapter.

## Users & job-to-be-done
- **Owner/manager (Caixa admin/manager):** send a charge, see who paid and who is late, mark a charge
  paid.
- **Operator/receptionist:** resend reminders from a "to remind today" list with one click.
- **End customer (no login):** opens the link, sees the amount and due date, pays by PIX QR code or
  copia-e-cola.

## Dependency on financeiro (ASSUMPTION, for the Orchestrator to reconcile)
Cobrança builds on the receivables that `docs/specs/financeiro/PRD.md` owns. It never writes
receivable rows directly. It assumes the following:
- **Entity `Receivable`:** `id, tenantId, customerId?, description, dueDate, amount, paidAmount,
  status (aberto|pago|vencido|cancelado), origin (manual|os|recorrencia)`, with
  balance = `amount - paidAmount`.
- **Operation `settle(receivableId, amount, method, paidAt)`:**
  - Partial payment accumulates `paidAmount`; status → `pago` at balance 0. Rejects `pago` /
    `cancelado` with 409 and `amount > balance`. Transactional.
- **Creation hook:** financeiro calls `ChargeService.onReceivableCreated(r)` synchronously in the
  same flow (no-op when the module is off; a domain event also works; no queue).
- **Fees:** `settle(..., { fees })` records fees apart from principal; needed only if fees are on
  (Q4), otherwise fees are display-only.
- **Module key `financeiro`:** it exists in `ModuleKey`, and `cobranca` depends on it.

## Research summary (sources at the bottom)
- **Static PIX BR Code (option a)**
  - The BR Code is an EMV QRCPS-MPM TLV payload built locally from the tenant's PIX key. It needs no
    PSP or contract, and it costs nothing [1][2].
  - Fields: `00`=`01`; `26` = GUI `br.gov.bcb.pix` (00) + key (01) + optional info (02);
    `52`=`0000`; `53`=`986`; `54` amount (dot decimal, 2 places, ≤13 chars); `58`=`BR`;
    `59` name (≤25); `60` city (≤15); `62`/`05` txid (static: ≤25 of `[A-Za-z0-9]`, or `***`);
    `63` CRC16-CCITT (poly 0x1021, init 0xFFFF) over the payload incl. `6304`, 4 uppercase hex.
  - The static txid reaches the receiver's bank statement on a best-effort basis only. Confirmation
    is manual.
- **Gateways with a webhook (option b)**

  | | Asaas | Efí (Gerencianet) | Mercado Pago | Pagar.me |
  |---|---|---|---|---|
  | PIX fee (list price) | R$1,99/received (R$0,99 promo for 3 months) [3] | per contract, low fixed price | ~0,99% [6] | per contract (Stone), no public price found |
  | Boleto / card | R$1,99 / R$0,49+2,99% [3] | yes / yes | yes / yes | yes / yes |
  | Sandbox | separate account and key, `api-sandbox.asaas.com/v3`, webhooks work, payment confirmed in the web UI [4] | `pix-h.api.efipay.com.br`, needs an mTLS certificate [5] | yes | yes |
  | Webhook auth | `authToken` header, retries [4] | mTLS | signature | signature |
  | Account | CPF or CNPJ (MEI ok), no monthly fee | digital account + certificate | account | merchant onboarding with KYC |

- **Recommendation:**
  - Build **(a) now** behind a `PaymentProviderPort`, mirroring `erp-backend/src/modules/nfse`
    (`ports/` + `adapters/`, mode env var, STUB forbidden in production).
  - **Asaas** is the first gateway adapter, **next phase**: simplest auth (API key, no mTLS), CPF or
    CNPJ, no monthly fee, PIX + boleto + card in one API. Deferred because it needs a per-tenant
    Asaas account/key, a public webhook URL and KYC, none of which exist tonight.
  - MVP ships the port, `STATIC_PIX` (production default) and a dev-only `STUB` gateway that
    simulates the confirmation webhook, so the auto-confirm path is built and tested now.
- **Messaging:**
  - The Caixa has no mailer and no WhatsApp integration (the Cloud API one lives in the Agendador).
  - **MVP:** a `wa.me/55<phone>?text=<urlencoded>` link the operator sends; automated sending
    (WhatsApp Cloud or email) later via a `ReminderChannelPort`.
- **Late fees:**
  - Late fine on consumer debt ≤ **2%** (CDC art. 52 §1) [7]. Interest 1% a.m. is the market
    convention; the statutory rate changed with Lei 14.905/2024 (Selic−IPCA, CC art. 406) [8].
  - **Recommendation:** both configurable, interest simple pro rata per day, fine capped at 2%.

## Scope
### In
- **C1. Module `cobranca`:**
  - `ModuleKey.COBRANCA='cobranca'`, with `MODULE_DEPENDENCIES[cobranca]=[financeiro]`.
  - The guard covers the authenticated routes. The public endpoints check the entitlement themselves.
- **C2. Charge settings (per tenant, admin only):**
  - PIX key (type `cpf|cnpj|email|telefone|evp`, validated, stored normalized); beneficiary name
    (≤25) and city (≤15), uppercased without accents; message templates.
  - Reminder offsets (default D-3, D0, D+3, D+7); fees on/off, fine %, interest % a.m. (default off,
    2%, 1%); auto-create charges for OS/recurrence receivables (default on).
- **C3. Charge entity:**
  - Fields: `id, tenantId, receivableId, token (32 random bytes, base64url), txid (25 alnum),
    provider (STATIC_PIX|STUB|ASAAS), providerRef?, status (ativa|paga|cancelada|expirada),
    expiresAt (default dueDate+30d), createdBy`. One `ativa` per receivable (unique partial index).
    "Regenerar link" rotates the token.
- **C4. BR Code builder:**
  - A pure function `buildPixBrCode({key, name, city, amount, txid, info?})`, unit tested against the
    BCB manual's example payload.
  - The amount is the **current balance**, plus fees when they are enabled.
- **C5. Public charge page `/pagar?t=<token>`:**
  - Static-export route, so the token goes in the query string. Shows tenant trade name,
    description, due date, balance (+ fee breakdown), QR, copia-e-cola with copy button, status.
  - No customer document/address/phone/email; customer by first name only. `Referrer-Policy:
    no-referrer`, `noindex`. Public API rate limit 30 req/min per IP → 429.
- **C6. Charge management in the Caixa:**
  - "Gerar cobrança" on a receivable; charge list with filters (status, customer, due window);
    actions: copy link, WhatsApp, mark paid (calls `settle`), cancel, regenerate link.
- **C7. Reminder schedule:**
  - "Lembrar hoje" lists active charges whose due date hits an offset today, not yet reminded for
    it. The WhatsApp button opens wa.me with the filled template (name, amount, due date, link) and
    records `ChargeReminder(chargeId, offset, channel='whatsapp_manual', at, userId)`. No auto-send.
- **C8. Overdue view (inadimplência):**
  - Overdue balances with days late and fees to date (if enabled); totals per customer sorted by
    amount; KPI row: total overdue, customers, oldest overdue.
- **C9. OS / recurrence integration:** when financeiro creates a receivable with origin `os` or
  `recorrencia`, a charge is created. This requires the module to be on, auto-create to be on, and a
  PIX key to be set. Otherwise nothing is created and no error is raised.
- **C10. Provider port and webhook:**
  - `PaymentProviderPort.createCharge / cancelCharge / parseWebhook`. `POST
    /public/payments/webhook/:provider` authenticates per provider (STUB: shared-secret header), is
    idempotent on the provider event id, and calls `settle` on confirmation.
  - `PAYMENT_PROVIDER_MODE=STATIC_PIX|STUB`; STUB is rejected at boot in production.

### Out
- The Asaas adapter (next phase), boleto, card, dynamic PIX (cob/cobv with a location URL), PIX
  Automático.
- Automated WhatsApp or email sending, SMS.
- Reconciling against a bank statement (OFX/CNAB).
- Negativation (Serasa), protest, payment agreements and installments for overdue debt.
- Price per module, and charging softV's own tenants.
- Receivable CRUD and settle (owned by `financeiro`).

## Acceptance criteria
### C1 Entitlement
1. Given a tenant without `cobranca`, when its user calls `/charges`, then the API answers 403
   `MODULE_DISABLED`. Given `financeiro` is off, enabling `cobranca` fails with
   `MODULE_DEPENDENCY_MISSING`.
2. Given `cobranca` is disabled after a link was issued, when the public link is opened, then the
   page shows "Cobrança indisponível" (404) and nothing leaks.

### C2/C4 BR Code
3. Given the BCB manual example inputs, then `buildPixBrCode` returns exactly the manual's payload,
   CRC included.
4. For any output, recomputing CRC16-CCITT (0x1021, init 0xFFFF) over `payload[0..-4]` equals the
   last 4 characters, which are uppercase hex. Every TLV length field equals its value length (2
   digits).
5. Given amount 1234.5, then field 54 is `1234.50`. Given 0 or a negative amount, the builder
   throws. Given more than 13 characters (≥ 10^10), the builder throws. The amount never contains a
   comma.
6. Given a merchant name "Padaria São João Ltda ME" (24) and a longer one, then field 59 is
   uppercased, has accents stripped, and is truncated to 25. A city longer than 15 is truncated to
   15.
7. The txid matches `^[A-Za-z0-9]{1,25}$`. It is derived from the charge id without hyphens, and an
   input with other characters is rejected.
8. An invalid PIX key for its type is rejected with 400 in settings: a CPF/CNPJ with bad check
   digits, a malformed email, a phone not in `+55DDDNNNNNNNNN` format, or an EVP that is not a
   UUID.

### C3/C5/C6 Charge and public page
9. Given a tenant without a PIX key, when "Gerar cobrança" runs, then 422 `PIX_KEY_MISSING` with a
   link to settings. Auto-create (C9) silently skips.
10. Given a receivable that is `cancelado` or `pago`, when a charge is requested, then 409
    `RECEIVABLE_NOT_OPEN`. Given a receivable is cancelled while its charge is active, then the
    charge becomes `cancelada` and the link shows "Cobrança cancelada" with no QR code.
11. A second charge requested for a receivable with an active charge returns the existing one: no
    duplicate, and the unique index holds.
12. The public page for a valid token shows the tenant name, the description, the due date, the
    balance, the QR code and the copia-e-cola, and the copia-e-cola decodes to the balance. The
    response JSON contains no customer document, phone, email or address.
13. An unknown or rotated token returns 404, with a response time similar to a valid token's. Past
    `expiresAt`, it returns 410 "Link expirado" and a regenerated link works.
14. The 31st request within a minute from one IP returns 429.

### Payment
15. Given balance R$300 and the operator marks R$100 paid via PIX, then `settle` is called once.
    The receivable stays open with balance R$200, the charge stays `ativa`, and the page now shows
    R$200 with a new BR Code.
16. Given the charge is fully paid, then the charge becomes `paga` and the page shows "Pago em
    dd/mm/aaaa" with no QR code. Marking it paid again returns 409, so there is no double settle.
17. The STUB webhook delivered twice with the same event id calls `settle` exactly once and answers
    200 both times. A bad secret returns 401. With `NODE_ENV=production` and
    `PAYMENT_PROVIDER_MODE=STUB`, boot fails.
18. An amount greater than the balance on "mark paid" returns 400 and nothing is settled.

### C7/C8 Reminders and overdue view
19. Given offsets D-3/D0/D+3 and charges due in 3 days, today and 3 days ago, then "Lembrar hoje"
    lists all three with the right template (before due / due today / overdue). After the WhatsApp
    click, the item leaves the queue and a ChargeReminder row exists.
20. The wa.me link is `https://wa.me/55<digits>?text=<encoded>` and contains the amount, the due
    date and the link. A customer without a phone shows the button disabled with the tooltip "Cliente
    sem telefone".
21. The overdue view lists only open receivables past due. Days late are `today - dueDate` in the
    America/Sao_Paulo timezone. Totals per customer equal the sum of the rows.
22. With fees on at 2% + 1% a.m., a R$100 balance 15 days late shows fine R$2,00, interest R$0,50
    and total R$102,50, rounded half-up to cents. The page's BR Code carries R$102,50. A fine above
    2% is rejected in settings.

### C9 Integration and isolation
23. Billing an OS on credit, or a recurrence run that creates a receivable, auto-creates exactly one
    charge when the conditions hold, including on job re-runs.
24. Cross-tenant access to any charge by id returns 404. A token never resolves to another tenant's
    data.

### Validation
25. Backend unit tests cover criteria 3–8, 15–18 and 22. e2e tests cover 1, 9–14, 17, 19, 23 and
    24. The frontend build passes.
26. A claude-in-chrome GIF on seeded data shows: settings with a PIX key → overdue view → "Lembrar
    hoje" opening wa.me → public page with QR → partial payment → full payment and "Pago" state.

## UI contract
| Screen | Route | States |
|---|---|---|
| Configurações › Cobrança | `/configuracoes/cobranca` | empty (no key, CTA), filled, validation errors per field, saved toast |
| Cobranças (list) | `/cobrancas` | loading skeleton, empty ("Nenhuma cobrança" + CTA), list with status badges (ativa/paga/cancelada/expirada), filters, row actions |
| Lembrar hoje | tab on `/cobrancas` | empty ("Nada para lembrar hoje"), grouped by D-3/D0/D+n, sent badge |
| Inadimplência | `/cobrancas/inadimplencia` | KPI row, per-customer accordion with rows (days late, balance, fees), empty ("Ninguém em atraso") |
| Receivable detail (financeiro) | existing | gains a "Cobrança" card: Gerar / link / WhatsApp / Marcar pago (modal: amount defaults to the balance, method, date) / Cancelar / Regenerar |
| Public page | `/pagar?t=` | loading, ativa (QR + copia-e-cola + copy toast), paga, cancelada, expirada (410), não encontrada (404), 429 "Tente em instantes"; mobile-first, tenant name in the header, "Powered by softV" footer |

QR image: one justified new frontend dependency (`qrcode`, MIT); `nfce-qrcode.ts` only builds a URL.

## Seed / demo data (for the GIF)
Seed one tenant with `financeiro` and `cobranca` enabled:
- **Tenant:** "Oficina Ramalho", PIX key CNPJ `11.222.333/0001-81`, city PEDRO LEOPOLDO, fees on;
  5 customers with phones.
- **Receivables:** 2 due in 3 days; 1 due today; 3 overdue (4, 12, 35 days; one customer has 2);
  1 partially paid (R$300, R$100 received); 1 paid; 1 cancelled; 1 OS-origin and 1
  recurrence-origin, each with an auto-created charge.

## Success signal
On the demo tenant, the owner opens "Inadimplência" and sees who owes what in under 5 seconds,
sends three reminders from "Lembrar hoje" in under a minute, and the customer pays from the phone by
scanning a BR Code that banking apps accept (manual check: one real bank app accepts the copia-e-cola).

## Open questions (with recommendation)
- **Q1. First gateway, in this MVP?** Recommendation: Asaas, next phase; MVP = port + STATIC_PIX + STUB.
- **Q2. Reminder channel in the MVP?** Recommendation: manual wa.me link. Cloud API needs a Caixa
  Meta number + approved templates (later, `ReminderChannelPort`); email is out (no mailer).
- **Q3. Token plaintext or hashed?** Recommendation: plaintext; a 256-bit bearer capability
  operators must re-copy; never logged, rotatable.
- **Q4. Fees on by default?** Recommendation: off per tenant. Enabled needs `settle(..., {fees})`;
  without it fees are display-only and not added to the BR Code.
- **Q5. Link expiry?** Recommendation: `dueDate + 30d`, adjustable, regenerable; paid/cancelled
  charges show their final state until expiry.
- **Q6. Rate limiter?** Recommendation: reuse an existing one if present, else `@nestjs/throttler`
  on the public controller only.
- **Q7. "Mark paid" admin/manager only?** Recommendation: yes; operators only send reminders.

## Sources
1. BCB, Manual do BR Code: https://www.bcb.gov.br/content/estabilidadefinanceira/spb_docs/ManualBRCode.pdf
2. BCB, Manual de Padrões para Iniciação do Pix (QR estático, txid): https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/II_ManualdePadroesparaIniciacaodoPix.pdf
3. Asaas, preços e taxas: https://www.asaas.com/precos-e-taxas
4. Asaas docs, sandbox / webhooks: https://docs.asaas.com/docs/sandbox-1, https://docs.asaas.com/docs/receive-asaas-events-at-your-webhook-endpoint
5. Efí, credenciais e certificado (mTLS, sandbox `pix-h`): https://dev.efipay.com.br/en/docs/api-pix/credenciais/
6. Tecnoblog, MP/PagSeguro PIX fees (informal): https://tecnoblog.net/comunidade/t/pix-custa-ate-r-10-para-clientes-pj-no-itau-bb-bradesco-e-santander/30896.md
7. TJDFT, multa ≤2% (CDC art. 52 §1): https://www.tjdft.jus.br/institucional/imprensa/campanhas-e-produtos/direito-facil/edicao-semanal/multa-por-atraso-em-pagamento-de-boletos-nao-pode-ser-maior-que-2-da-prestacao
8. Jornal Contábil, limites de multa e juros: https://jornalcontabil.com.br/noticia/veja-qual-e-o-limite-permitido-para-a-cobranca-de-multa-por-atraso-e-juros/

## Gate decision (2026-12-23, orchestrator acting as Stakeholder by delegation)
APPROVED with the following RECONCILIATION against the approved financeiro PRD ("Contract for cobrança" there is
authoritative and wins over this PRD's "Dependency on financeiro" assumptions):
1. Receivable = `financial_titles` type `receber`; statuses are `aberto|parcial|pago|cancelado`; "vencido" is the
   computed `overdue` flag (America/Sao_Paulo), not a status. Partial payments are allowed.
2. Settle via `FinanceService.settle(tenantId, titleId, {amount, paidAt?, paymentMethod, source:'cobranca',
   externalRef, registerCash:false}, actorUserId|null)` — idempotent on externalRef; 422 AMOUNT_EXCEEDS_BALANCE,
   409 TITLE_NOT_OPEN. Cobrança never writes title columns.
3. NO `onReceivableCreated` hook from financeiro (financeiro has no events). Charges are get-or-create, lazily:
   the charge row (token, txid, expiry) is created when a link/QR is first requested or a reminder is queued; the
   reminder queue and inadimplência read `listReceivables`. OS/recurrence receivables therefore appear in cobrança
   automatically without coupling.
4. Late fees (off by default): no `fees` extension to settle. When enabled and a late payment is marked, cobrança
   settles the principal on the original title and creates + settles a separate receivable "Multa e juros — <título>"
   through the financeiro service (category "Juros e multas recebidos"). The QR amount includes fees.
Q1, Q2, Q3, Q5, Q7 accepted. Q6: NO @nestjs/throttler — extract the existing in-memory limiter from
integrations/inbound-service-orders.controller.ts into common and reuse it. New frontend dependency `qrcode` (MIT)
accepted (no QR encoder exists in the repo). BR Code: AC3 must test against the Banco Central manual example payload.
Build order: after financeiro backend lands on this branch. `cobranca` is part of the plan tiers (docs/specs/planos).

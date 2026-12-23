# Tech plan: Cobrança (PIX BR Code, link público, lembretes, inadimplência)   (← PRD: ./PRD.md)
Status: **draft for gate** · 2026-12-23 · builds on `../financeiro/PRD.md` "Contract for cobrança" (authoritative)

## Approach
- New NestJS module `erp-backend/src/modules/cobranca`, `@RequiresModule(ModuleKey.COBRANCA)` at controller level,
  `tenantId` via `@TenantId()`. Own tables only, keyed by `titleId`; reads titles through `FinanceService`, writes only
  through `FinanceService.settle()` / `createTitle()`. No events, no jobs, no new backend dependency.
- **Lazy get-or-create charge (gate §3).** A `charges` row (token, txid, expiry) is created the first time a link/QR is
  requested (`POST /charges`) or a reminder is queued (`GET /charges/reminders/today`). `INSERT … ON CONFLICT DO NOTHING`
  on the partial unique index `(tenantId, titleId) WHERE status='ativa'`, then `SELECT` → race-safe, re-runs never
  duplicate (AC11, AC23). OS/recorrência titles show up in the queue and inadimplência automatically; there is no
  `onReceivableCreated` hook and no `autoCharge` setting (dropped: nothing to switch off).
- **Charge state is derived, persisted on observe.** Pure `resolveChargeState(charge, title, now)`: title `cancelado` or
  charge cancelled → `cancelada`; title `pago` → `paga` (paidAt from title); `now > expiresAt` → `expirada`; else
  `ativa`. When a read observes `paga`/`cancelada` it writes that status back (frees the unique index, AC10).
- **BR Code builder = pure function** `pix-brcode.ts`: `buildPixBrCode({key, name, city, amount?, txid, info?})` emits TLV
  in order 00,26(00 GUI `br.gov.bcb.pix`,01 key,02 info?),52 `0000`,53 `986`,54 amount?,58 `BR`,59,60,62(05 txid),63;
  `crc16ccitt(s)` (poly 0x1021, init 0xFFFF, no reflect, 4 uppercase hex) over everything incl. `6304`. Throws on any
  TLV value > 99 chars, amount ≤ 0 / non-finite / `toFixed(2)` > 13 chars. `amount` is optional only so the BCB static
  vector can be tested; the service always passes it. `normalizePixText(s, max)` (NFD strip accents, uppercase,
  `[^A-Z0-9 ]` removed, trim, truncate) is a separate pure fn applied when settings are saved (AC6), so AC3 tests the
  raw builder against the manual verbatim.
  - AC3 vector (Manual do BR Code, static example; key EVP `123e4567-e12b-12d1-a456-426655440000`, name `Fulano de Tal`,
    city `BRASILIA`, txid `***`):
    `00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D`.
    The dev re-checks this string against the PDF (source [1]); the PDF wins if a character differs.
- **txid:** `txidFromId(chargeId) = chargeId.replace(/-/g,'').slice(0,25)` (25 hex, ~100 bits); validator
  `^[A-Za-z0-9]{1,25}$` (or the literal `***`); unique `(tenantId, txid)`. Stable across token rotation.
- **Token:** `randomBytes(32).toString('base64url')` (43 chars), plaintext, unique index, never logged (Q3).
  "Regenerar" rotates token and sets `expiresAt = max(today, dueDate) + 30d` on the same row. Lookup is one indexed
  query for valid/unknown tokens alike (AC13 timing).
- **Amount on QR** = open balance (`amount − paidAmount`) + late fees to date when `feesEnabled` and overdue. Recomputed
  per request, so a partial payment yields a new BR Code (AC15).
- **Late fees = pure `computeLateFees(balanceCents, daysLate, finePct, interestPctMonth)`**: fine = round(b·f/100),
  interest = round(b·i/100·days/30), half-up, integer cents (AC22: 10000,15,2,1 → 200+50). Settings reject fine > 2.
- **Payment allocation (gate §4)** pure `allocatePayment(amountCents, balanceCents, feeCents)`: principal first, the
  excess goes to fees; `> balance+fees` → 422 `AMOUNT_EXCEEDS_BALANCE`. Principal → `settle(titleId, …,
  externalRef='cob:<key>:p')`. Excess > 0 → `createTitle(receber, "Multa e juros — <descrição>", category "Juros e multas
  recebidos" get-or-created, amount=feeCents, customerId of the title)` + `settle(…, externalRef='cob:<key>:f')`. All
  in one transaction (requires the optional `EntityManager` param on financeiro's `settle`/`createTitle`; if missing,
  B4 adds that one-line passthrough). `<key>` = client `idempotencyKey` (uuid per modal) or `<provider>:<eventId>`
  for webhooks, so double clicks / webhook replays settle once (AC16, AC17). Status `paga` when the title ends `pago`.
- **Payment provider port** mirrors `nfse/ports` + `nfse-mode.ts`: `ports/payment-provider.port.ts`
  (`abstract class PaymentProviderPort { createCharge(input): Promise<{brCode; providerRef?}>; cancelCharge(ref);
  parseWebhook(headers, rawBody): {eventId, txid, amountCents, paidAt} }`), `adapters/static-pix.adapter.ts` (local
  builder; `parseWebhook` → 404), `adapters/stub.adapter.ts` (same BR Code; webhook auth header `x-stub-secret` ===
  `PAYMENT_STUB_SECRET` via `safeEqualHex` from `integrations/signature.ts`; bad → 401). `payment-mode.ts`
  `resolvePaymentProviderMode(env)`: default `STATIC_PIX` everywhere, `STUB` opt-in, `STUB` + `NODE_ENV=production` →
  throw in the provider `useFactory` → boot fails (AC17). Asaas is a later adapter, no code now.
- **Rate limit (gate Q6):** move `hits` + `rateLimited` from `integrations/inbound-service-orders.controller.ts` into
  `src/common/rate-limit.ts` as `createRateLimiter(limitPerMin)` → `(key, now?) => boolean` (same window logic, same
  `shortcut:` comment). Integrations uses two instances (60/key, 120/IP); public cobrança uses 30/min per `req.ip` → 429
  (AC14). Note: no `trust proxy` is set in `main.ts`; behind the proxy all clients share one IP (same caveat as today).
- **Reminders:** offsets `int[]` default `[-3,0,3,7]` = `today − dueDate` (D-3 → −3), `today` from `localDay()`
  (`recurrence/recurrence-schedule.ts`, America/Sao_Paulo). Queue = `listReceivables({status open, dueFrom: today−max,
  dueTo: today−min})`, keep exact offset hits, drop those with a `charge_reminders(chargeId, offset)` row (one batched
  query, no N+1). `shortcut: exact-day match, a missed day is skipped; add catch-up if operators ask`. Template group:
  offset < 0 `antes`, 0 `hoje`, > 0 `atraso`; placeholders `{nome}` (first name), `{valor}` (pt-BR BRL), `{vencimento}`
  (dd/mm/aaaa), `{link}`. Default templates, e.g. atraso: `Olá {nome}, a cobrança de {valor} venceu em {vencimento}.
  Pague por PIX aqui: {link}`. Phone → digits; 10–11 digits → prefix 55; 12–13 starting 55 → as is; else null.
  `waUrl = https://wa.me/<55digits>?text=<encodeURIComponent(text)>`, built server-side only. Link =
  `${FRONTEND_URL}/pagar?t=<token>`.
- **Public page** `/pagar?t=` outside `(dashboard)` (like `app/termos`), bare `fetch` (not `lib/api.ts`, whose 401
  interceptor logs out). `<meta name="robots" content="noindex">` + `<meta name="referrer" content="no-referrer">`; the
  API also sends `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, `Cache-Control: no-store`. The QR is drawn
  client-side from `brCode` with `qrcode` (new MIT dependency, approved at the gate).
- **Module disabled / cross-tenant:** the public endpoint resolves token → charge → `entitlements.isEnabled(tenant,
  COBRANCA)`; disabled → same 404 as unknown (AC2). Authenticated queries filter by `tenantId` → 404 (AC24).
- **PIX key validation** `pix-key.ts`: cpf (new 10-line check-digit fn) / cnpj (reuse `fiscal-config/utils/cnpj.util`
  `isValidCnpj`) stored as digits; email lowercase + simple RFC-ish regex; telefone `^\+55\d{10,11}$`; evp UUID lowercase.

## Impact map
- **New:** `erp-backend/src/modules/cobranca/{cobranca.module,charges.controller,public-charges.controller,
  charges.service,charge-settings.service,pix-brcode,pix-key,late-fees,reminders,payment-mode}.ts`, `ports/`, `adapters/`,
  `entities/{charge-settings,charge,charge-reminder}.entity.ts`, `dto/`; `src/common/rate-limit.ts`;
  migration `src/migrations/1768800000000-CreateCobranca.ts` (after financeiro's); `src/commands/seed-cobranca.command.ts`.
- **Changed:** `entitlements/module-keys.ts` (+`COBRANCA`, dep `[FINANCEIRO]`; column is varchar, no enum migration);
  `integrations/inbound-service-orders.controller.ts` (use common limiter, no behavior change); `app.module.ts`,
  `commands/command.module.ts`; `.env.example` (`PAYMENT_PROVIDER_MODE`, `PAYMENT_STUB_SECRET`).
- **Data:** `charge_settings(tenantId PK, pixKeyType, pixKey, merchantName≤25, merchantCity≤15, templates jsonb,
  reminderOffsets int[], feesEnabled, finePct numeric(5,2), interestPctMonth numeric(5,2), updatedAt, updatedBy)`;
  `charges(id, tenantId, titleId, token unique, txid, provider, providerRef?, status ativa|paga|cancelada, expiresAt,
  paidAt?, cancelledAt?, createdBy?, createdAt)` + partial unique `(tenantId,titleId) WHERE status='ativa'`;
  `charge_reminders(id, tenantId, chargeId, offset, channel 'whatsapp_manual', at, userId)` unique `(chargeId, offset)`.
- **Frontend new:** `app/pagar/page.tsx`; `app/(dashboard)/cobrancas/page.tsx` (tabs Cobranças | Lembrar hoje),
  `cobrancas/inadimplencia/page.tsx`, `configuracoes/cobranca/page.tsx`; `hooks/use-charges.ts`; `types/cobranca.ts`;
  `components/cobranca/charge-card.tsx` (+ mark-paid dialog). **Changed:** sidebar (`Cobranças`, module `cobranca`),
  `lib/labels.ts`, financeiro receivable detail (mounts `ChargeCard`), `package.json` (`qrcode`, `@types/qrcode`).
- **Needs from financeiro backend:** `settle`, `listReceivables`, a by-id read (`getTitle(tenantId,id)` or
  `listReceivables({ids})`), `createTitle`, category get-or-create, optional `EntityManager` on the writes.

## API contract (frozen; `/api` prefix; money = decimal strings "123.45" like financeiro)
```
ChargeState = 'ativa'|'paga'|'cancelada'|'expirada'
Fees = { fine: string; interest: string; total: string; daysLate: number } | null
ChargeView = { id, titleId, state: ChargeState, link: string, txid, provider: 'STATIC_PIX'|'STUB', expiresAt, paidAt|null,
  createdAt, title: { description, dueDate, amount, paidAmount, balance, status, overdue, origin,
  customerId|null, customerName|null, customerPhone|null }, fees: Fees, amountDue: string, brCode: string|null,
  waUrl: string|null }                                  // brCode null unless state 'ativa'
GET  /charges/settings                     ADMIN,MANAGER → ChargeSettings | {configured:false}
PUT  /charges/settings                     ADMIN  {pixKeyType,pixKey,merchantName,merchantCity,templates{antes,hoje,atraso},
     reminderOffsets:int[-30..60] (1-8), feesEnabled, finePct 0..2, interestPctMonth 0..10} → ChargeSettings | 400 {field errors}
POST /charges {titleId}                    ADMIN,MANAGER → 200/201 ChargeView (get-or-create) | 422 PIX_KEY_MISSING
     | 409 RECEIVABLE_NOT_OPEN | 404
GET  /charges?state&customerId&dueFrom&dueTo&page&pageSize  ADMIN,MANAGER → {items: ChargeView[], total}
GET  /charges/by-title/:titleId            ADMIN,MANAGER → ChargeView | null
POST /charges/:id/payments {amount, paymentMethod, paidAt?, idempotencyKey:uuid}  ADMIN,MANAGER
     → {charge: ChargeView, principalPaid, feesPaid, alreadyApplied} | 422 AMOUNT_EXCEEDS_BALANCE | 409 TITLE_NOT_OPEN
POST /charges/:id/cancel                   ADMIN,MANAGER → ChargeView        (charge only; the title is untouched)
POST /charges/:id/regenerate               ADMIN,MANAGER → ChargeView        (new token + expiry)
GET  /charges/reminders/today              ADMIN,MANAGER,CASHIER → {date, groups:[{offset, kind:'antes'|'hoje'|'atraso',
     items:[{chargeId, titleId, customerName, phone|null, amountDue, dueDate, waUrl|null}]}]}
POST /charges/:id/reminders {offset}       ADMIN,MANAGER,CASHIER → 201 {id, at} | 409 already reminded
GET  /charges/overdue                      ADMIN,MANAGER → {kpis:{totalOverdue, customers, oldestDaysLate},
     customers:[{customerId|null, name, phone|null, total, rows:[{titleId, chargeId|null, description, dueDate,
     daysLate, balance, fine, interest, total}]}]}  (sorted by total desc)
GET  /public/charges/:token   @Public, 30/min/IP → {state:'ativa'|'paga'|'cancelada', tenantName, customerFirstName|null,
     description, dueDate, balance, fees: Fees, amountDue, brCode|null, paidAt|null}
     | 404 {code:'CHARGE_NOT_FOUND'} | 410 {code:'CHARGE_EXPIRED'} | 429
POST /public/payments/webhook/:provider    @Public → 200 {ok:true} (also on replay) | 401 | 404 unknown provider/txid
     STUB body {eventId, txid, amount, paidAt}, header x-stub-secret
```

## Test strategy
- **Unit (jest):** `pix-brcode.spec` (AC3 vector; CRC recompute + every TLV length over random inputs AC4; amount
  1234.5→`1234.50`, 0/neg/≥1e10 throw AC5; `normalizePixText` "Padaria São João Ltda ME" + long name/city AC6; txid AC7);
  `pix-key.spec` (AC8); `late-fees.spec` + `allocatePayment` (AC22, AC18); `reminders.spec` (offset match incl.
  23:30 local edge, kind, template render, phone normalize, wa.me AC20); `payment-mode.spec` (AC17 boot rule);
  `rate-limit.spec` (31st → limited, window reset); `resolveChargeState` table test (AC10, 13, 16).
- **e2e (`test/cobranca.e2e-spec.ts`, real Postgres, pattern of `nfse.e2e-spec.ts`):** AC1 403/dependency; AC2 disabled
  → 404; AC9 no key 422; AC10 not-open 409 + title cancel → `cancelada`; AC11 double POST same id; AC12 public JSON has no
  document/phone/email/address keys and brCode decodes (field 54) to balance; AC13 rotated 404 / expired 410 /
  regenerate ok; AC14 31st 429; AC15–16 partial then full then 409; AC17 STUB webhook twice → one payment, bad secret 401;
  AC19 queue → POST reminder → item gone; AC23 OS a prazo title → one charge on repeated `POST /charges`; AC24 tenant B → 404.
  `integrations.e2e-spec.ts` must stay green after B1.
- **Frontend:** `npm run build` (static export) + lint; GIF on seed data (AC26), plus one real bank app reading the
  copia-e-cola (manual, reported honestly if not done).

## Task breakdown
Dependency: **B3–B6 start only after financeiro backend's `settle` + `listReceivables` (+ by-id read, `createTitle`)
exist on `feat/financeiro-cobranca`.** B1, B2 and F1–F3 can start now against this contract.

| # | Task | Size | Owner | Acceptance test → AC |
|---|---|---|---|---|
| B1 | Extract limiter to `common/rate-limit.ts`; integrations uses it | jr | backend | `rate-limit.spec`; integrations e2e green → AC14 (infra) |
| B2 | Pure fns: `pix-brcode`, `pix-key`, `late-fees`+`allocatePayment`, `reminders` (template, phone, wa.me, offsets), `resolveChargeState` | jr | backend | unit specs above → AC3–8, 18, 20, 22 |
| B3 | Module, ModuleKey+dep, migration, entities, settings GET/PUT, port + adapters + `payment-mode`, charges CRUD (get-or-create, list, by-title, cancel, regenerate), public GET with limiter/headers/entitlement | sr | backend | e2e → AC1, 2, 8 (400), 9–14, 17 (boot), 23, 24 |
| B4 | Payments: `POST /charges/:id/payments` with fee split + one transaction; STUB webhook | sr | backend | e2e → AC15–18, 22 (fee title created + settled) |
| B5 | `reminders/today` (lazy create, batched), `POST reminders`, `overdue` view | jr | backend | e2e → AC19, 21; unit → AC20 |
| B6 | `seed:cobranca` (dev only, refuses production, idempotent) | jr | backend | runs twice → same rows; data below visible in UI |
| F1 | `types/cobranca.ts`, `hooks/use-charges.ts`, sidebar + labels, `/configuracoes/cobranca` (empty/filled/field errors/toast) | jr | frontend | build; settings states per PRD UI contract → AC8 (UI) |
| F2 | `/cobrancas` list (filters, badges, row actions) + "Lembrar hoje" tab (groups, wa.me anchor `target=_blank` + POST, disabled "Cliente sem telefone") + `/cobrancas/inadimplencia` (KPI row, accordion) | sr | frontend | build; states table → AC19–21 (UI) |
| F3 | `app/pagar/page.tsx` + `qrcode`: loading/ativa (QR, copia-e-cola, copy toast)/paga/cancelada/410/404/429, mobile-first, meta tags | sr | frontend | build; manual on seed tokens → AC12, 13, 16 (UI) |
| F4 | `ChargeCard` + mark-paid dialog (amount = amountDue, method, date, idempotencyKey) mounted in financeiro receivable detail | jr | frontend | after financeiro FE; 422/409 surfaced → AC15–16 (UI) |
| V | code-review, QA vs AC1–26, GIF | — | orchestrator + qa | AC25, 26 |

Order: B1 ∥ B2 ∥ F1 ∥ F3 now → (financeiro backend lands) → B3 → B4 ∥ B5 ∥ B6 → F2 ∥ F4 → V.

## Seed / demo data (`seed:cobranca`, for the GIF; dates relative to today in America/Sao_Paulo)
- Tenant "Oficina Ramalho" (reuses `seed:financeiro` tenant if present), modules `financeiro`+`cobranca` on; settings:
  CNPJ key `11222333000181`, name `OFICINA RAMALHO`, city `PEDRO LEOPOLDO`, offsets `[-3,0,3,7]`, fees on 2% / 1% a.m.
- 5 customers with phones (one without phone, to show the disabled button).
- Receivables (via `FinanceService.createTitle`): due −10 (Ana, R$ 450), −3 (Ana, R$ 180 → 2 rows in one accordion),
  0 (Bruno, R$ 300 with R$ 100 settled = partial), +3 (Carla R$ 250, Diego R$ 120), +3 (Eva, no phone); one paid; one
  cancelled; one OS-origin a prazo due −3 if `servicos` is on. Queue today: D-3 ×3, D0 ×1, D+3 ×3; inadimplência: −10 and −3s.

## Decisions / deviations for the orchestrator
1. AC18's 400 becomes **422 `AMOUNT_EXCEEDS_BALANCE`** (financeiro contract wins). AC16's double settle → 409
   `TITLE_NOT_OPEN`, plus `idempotencyKey` against double clicks.
2. `autoCharge` setting dropped; C9/AC23 = OS/recorrência titles appear automatically and get exactly one charge lazily.
3. Charge status `expirada` is never stored; `paga`/`cancelada` are written back when observed.
4. Fees: settle principal first, excess → separate "Multa e juros — …" title (gate §4); partial payments never pay fees
   before principal.
5. Operators (CASHIER) access only the reminder endpoints; everything else ADMIN/MANAGER; settings write ADMIN.

## Risks / rollout
- BR Code accepted by real bank apps is only proven manually; CRC/TLV are unit-tested against the BCB vector.
- Public endpoint behind a proxy without `trust proxy`: per-IP limit is effectively global; fix with `app.set('trust
  proxy', 1)` at deploy (out of scope here, flagged).
- Financeiro API shape drift: B3 reads the real financeiro code first and adapts call sites, not the contract above.
- Branch `feat/financeiro-cobranca`; no push to main; the stakeholder merges.

## Gate decision (2026-12-23, orchestrator)
APPROVED with corrections:
1. Money in the API is a NUMBER in reais (≤2 dp), matching the approved financeiro TECHPLAN — not decimal strings.
   Arithmetic in integer cents.
2. Financeiro exports (see docs/specs/financeiro/TECHPLAN.md): settle(tenantId, titleId, {...}, actorUserId|null,
   manager?), listReceivables, createTitles, getTitle. Use those names; category get-or-create comes from financeiro's
   system-category helper.
3. B1 also sets `app.set('trust proxy', 1)` in main.ts (behind the VPS reverse proxy) so per-IP limits work; verify
   the integrations limiter tests still pass.
4. Seed tenant name: "Oficina Exemplo" (no real person names). Test PIX key 11222333000181 is fine.
5. AC3: the BR Code example in decision 5 is from memory — the dev must recompute the CRC16-CCITT (poly 0x1021,
   init 0xFFFF) of the payload and only assert values it can derive; mark any manual-example equality UNCONFIRMED
   unless verified from the BCB source.
Decisions 1–3, 6–9 accepted (422 AMOUNT_EXCEEDS_BALANCE; idempotencyKey→externalRef; lazy charges; computed state).

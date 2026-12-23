# Tech plan: Planos, assinatura, trial e upsell   (← PRD: ./PRD.md)
Status: **approved** · Tech Lead · 2026-12-23 · branch `feat/financeiro-cobranca`

## Approach
Everything lives in the existing global `entitlements` module (no new Nest module). Plans are a data layer *under*
`EntitlementsService.enabledSet`, so `ModuleGuard`, `@RequiresModule` and `/me/modules` keep working unchanged.
**Prerequisite:** backend starts after `financeiro` (B1 of ../financeiro) and `cobranca` (B3 of ../cobranca, dep
`cobranca→financeiro`) are in `ModuleKey`. Migration runs after `1768800000000-CreateCobranca`.

### Decisions
- **D1 Precedence = pure function** `entitlements/effective-modules.ts`:
  `effectiveModules(planModules: ModuleKey[], overrides: {module, enabled}[]) → Map<ModuleKey, ModuleSource>`,
  `ModuleSource = 'plano'|'addon'|'removido'|'inativo_dependencia'|'off'`. Steps: `(plan ∪ on) − off`, then loop
  dropping any module whose `MODULE_DEPENDENCIES` are not all effective until stable (tagged `inativo_dependencia`).
  `effective = sources with 'plano'|'addon'`. **No subscription row ⇒ legado semantics** (plan = `[]`), so a tenant
  missing a subscription can never gain or lose access.
- **D2 Access = pure function** `entitlements/subscription-access.ts`:
  `subscriptionAccess(sub, today: 'YYYY-MM-DD') → {state, access:'full'|'restrito', daysLeft, graceDaysLeft}`.
  `state = trial|grace|trial_expired|ativo|inadimplente|cancelado`. `today = localDay(now).date`, **reusing**
  `recurrence/recurrence-schedule.ts#localDay` (Intl, America/Sao_Paulo; server is pinned to UTC by
  `common/utc-timezone.ts`). Day math on DATE strings via `Date.UTC` (no zone). Trial: `daysLeft = end−today+1`
  (1 = "último dia"); `expired = today−end`; 1..7 ⇒ grace (`graceDaysLeft = 8−expired`); ≥8 ⇒ `trial_expired`,
  restrito. `trialEndsAt=null` (not yet activated) ⇒ trial, full. `cancelado` ⇒ restrito. Computed on read, no cron.
- **D3 Cache:** the 30 s map now stores `{effective, sources, access, planId}` per tenant. Invalidate the tenant on
  override/subscription change; `cache.clear()` on any plan update (affects N tenants; AC5 "within 30 s" holds
  across instances too).
- **D4 Restrito = global `APP_INTERCEPTOR`** `SubscriptionAccessInterceptor` (interceptors run *after* the
  controller-level `JwtAuthGuard`, so `req.user` exists; an `APP_GUARD` would run before it). Rejects
  POST/PUT/PATCH/DELETE with 403 `{code:'SUBSCRIPTION_RESTRICTED', reason:'trial_expired'|'cancelado', message}`
  when `req.user` is a non-superadmin tenant user and access is `restrito`. Skips: no `req.user` (login, refresh,
  register, inbound integration with API key), role `superadmin`, `/backoffice/*`. Allowlist = explicit
  `@AllowWhenRestricted()` decorator (handler or class), read via `Reflector`; a unit test pins the list below.
- **D5 Allowlist (exhaustive):** `PosController` (class: `POST pos/sale`, `pos/sale/:id/items`,
  `pos/sale/:id/close`, `pos/checkout`) · `POST cash/close` · `POST finance/entry` (sangria/suprimento; service
  requires an OPEN register) · `POST fiscal/documents/emissions`, `recovery/stuck-emissions`,
  `:documentId/cancel`, `:documentId/void-number`, `:documentId/reconcile-status` · `POST
  service-orders/:id/nfse`, `POST nfse/:id/cancel`. Everything else (incl. new financeiro/cobrança routes,
  `cash/open`, products, OS, users, customers, fiscal config) is blocked by default.
- **D6 AC20 verified against code:** `pos.service.checkout` looks up the caller's register by
  `{userId, tenantId, status: OPEN}`; `createSale` requires `cashRegisterId` with status OPEN; the cart is client
  state until checkout. `cash/open` is blocked while restrito, so **any OPEN register during restriction was
  opened before it** ⇒ allowing all POS routes is exactly "sales on a register opened before restriction, until
  it closes". No `openedAt` comparison needed. NFC-e emission for those sales is allowed (D5).
- **D7 Register limit with lock:** `openRegister` runs in `dataSource.transaction`: `SELECT id FROM tenants WHERE
  id=$1 FOR UPDATE` → existing per-user check → `COUNT(*) WHERE status='open'` vs `maxOpenCashRegisters` → insert.
  Two concurrent opens serialize on the tenant row (AC15). `maxUsers` check (`role<>'superadmin' AND isActive`) in
  `UsersService.create`, `UsersService.update` (isActive false→true), `BackofficeService.createTenantUser` and
  `applyUserUpdate` reactivation; backoffice accepts `ignoreLimit:true`, audited as `user.create` `{ignoredLimit}`.
  Helper `EntitlementsService.assertLimit(tenantId, 'maxUsers'|'maxOpenCashRegisters', current, manager?)`.
- **D8 Overrides validation:** `set()` validates with `assertToggleAllowed` against the **effective** set (same
  codes/messages, AC10). `enabled:null` = "Seguir plano" ⇒ delete row (AC11), no dependency check (pruning
  handles it). Plans validate their module set with the same dependency map ⇒ 400 `PLAN_DEPENDENCY_MISSING`.
- **D9 Raw SQL reader fixed:** `RecurrenceService.runDueForEnabledTenants` queries `tenant_modules` directly; it
  becomes "active tenants with active contracts" filtered by `entitlements.isEnabled(RECORRENCIA)` **and**
  `access==='full'` (AC12: a downgraded or restrito tenant generates nothing).
- **D10 financeiro seed hook:** financeiro's TECHPLAN seeds categories inside `set()` when `FINANCEIRO` turns on.
  With plans it can become effective via plan/subscription change, so call the same idempotent
  `seedFinanceCategories(manager, tenantId)` in `setSubscription` and plan-module update when the effective set
  gains `financeiro` (it is `WHERE NOT EXISTS`, safe to over-call). Financeiro's `ensureSystemCategory` covers the
  rest.
- **D11 Restrito in the UI (scoped):** global banner + an axios response interceptor that toasts
  `SUBSCRIPTION_RESTRICTED` messages; `useAccess().restricted` disables the primary create CTAs (Novo produto,
  Abrir caixa, Nova OS, Novo usuário, Novo cliente) with tooltip. Not every mutating button on every page:
  server is the enforcement, the toast covers the rest. *Deviation from PRD UI contract wording, for gate.*
- **D12 Tenant create/activation:** `TenantService.create` replaces `seedDefaults` with a subscription
  `{plan: essencial, status: trial, trialEndsAt: null}` (no module rows). `PATCH backoffice/tenants/:id/status`
  gains optional `{planId?, trialDays?=14 (1–90)}`: on activation with `status=trial`, sets plan and
  `trialEndsAt = today(SP)+N−1`. `seed.command.ts` default tenant: keep its module rows, add `legado/ativo`.
- **D13 Upsell suggestion (AC26):** server computes per non-effective module the active plan with lowest
  `sortOrder` whose modules contain the module and its transitive deps; exposed in `/me/access` (no prices).

## Impact map
- **New (backend, `modules/entitlements/`):** `entities/plan.entity.ts`, `entities/tenant-subscription.entity.ts`,
  `effective-modules.ts`(+spec), `subscription-access.ts`(+spec), `plans.service.ts`, `subscription.service.ts`,
  `subscription-access.interceptor.ts`(+spec), `allow-when-restricted.decorator.ts`, `plans.controller.ts`
  (backoffice), `dto/*`; `migrations/1768900000000-CreatePlansAndSubscriptions.ts`;
  `commands/seed-planos.command.ts`, `commands/entitlements-dump.command.ts`.
- **Changed (backend):** `entitlements.service.ts` (enabledSet → D1/D3, `list` adds `source`/`override`,
  `set(enabled: boolean|null)`, `assertLimit`, remove `seedDefaults`), `entitlements.controller.ts` (`/me/access`,
  `/me/plan`), `entitlements.module.ts` (APP_INTERCEPTOR, entities), `backoffice.controller/service.ts`
  (subscription, status body, tenant list plan fields, `ignoreLimit`), `dto/set-module.dto.ts`
  (`enabled: boolean|null`), `tenant.service.ts`, `users.service.ts`, `cash-register.service.ts`,
  `recurrence.service.ts`, `seed.command.ts`, decorators on pos/cash/finance/fiscal/nfse controllers, `.env.example`
  (`SALES_WHATSAPP`).
- **New (frontend):** `hooks/use-plan.ts` (`useAccess`, `useMyPlan`), `hooks/use-backoffice-plans.ts`,
  `components/subscription-banner.tsx`, `components/upsell-lock.tsx`, `components/backoffice/plans-*.tsx`,
  `components/backoffice/tenant-subscription-panel.tsx`, `app/(dashboard)/meu-plano/page.tsx`,
  `app/(dashboard)/backoffice/planos/page.tsx`, `lib/whatsapp.ts` (wa.me URL builder).
- **Changed (frontend):** `components/module-gate.tsx` (EmptyState → `UpsellLock`), `app/(dashboard)/layout.tsx`
  (banner), `components/layout/sidebar.tsx` ("Meu plano", ADMIN), `components/backoffice/tenant-modules-tab.tsx`
  (three-state + source tags, panel above), `toggle-tenant-status-dialog.tsx` (plan + trial days),
  `tenant-table.tsx` (plan/status columns), `lib/api.ts` (toast interceptor), `lib/labels.ts` (benefits copy).
- **Data:** `plans`, `tenant_subscriptions`; `tenant_modules` **untouched** (semantics become overrides).

## Migration plan (zero access change, AC7)
1. `up()` **pre-check**: `SELECT "tenantId", array_agg(module) FROM tenant_modules WHERE enabled GROUP BY 1`, run
   `effectiveModules([], rows)` per tenant; if any tenant would lose a module to dependency pruning, **throw** with
   the tenant list (never a silent change; expected empty, toggles always enforced deps).
2. Create `plans` (uuid, slug unique, `modules text[]`, `limits jsonb`, prices int ≥0 CHECK, sortOrder, isActive)
   and `tenant_subscriptions` (PK `tenantId` FK tenants ON DELETE CASCADE, `planId` FK RESTRICT, status enum,
   `trialEndsAt date null`, `billingDay smallint null CHECK 1–28`, notes, updatedBy, timestamps).
3. Insert `legado` (modules `{}`, limits `{}`, price 0, inactive) and the 4 tiers (idempotent `ON CONFLICT (slug)
   DO NOTHING`, price 0, description `[PREÇO A DEFINIR] …`, financeiro/cobranca included).
4. `INSERT INTO tenant_subscriptions SELECT id, <legado>, 'ativo' FROM tenants` (all existing tenants, incl.
   inactive ones). `down()` drops both tables; `tenant_modules` was never written.
- **QA proof:** `npm run entitlements:dump > after.json` prints `{tenantId: sorted effective modules}` from
  `EntitlementsService`; before = the SQL in step 1 (the old `enabledSet` definition) on the same DB. QA runs it on
  the seeded dev DB **and** on a restored copy of production-shaped data; diff must be empty. The e2e (below)
  automates the same on fixtures.

### Deploy pre-flight
The old `EntitlementsService.enabledSet` did **not** prune dependencies (every `enabled` row counted), so a
tenant with an orphan row (e.g. `cobranca` enabled without `financeiro`) had that module on before and would lose
it under the plan resolver; the migration therefore **aborts** instead of changing access silently. Before
deploying, run `cd erp-backend && npm run planos:preflight` (read-only SQL, exit 1 + one line per orphan row:
tenant, module, missing dependency). Fix each row in the backoffice (enable the dependency or disable the module),
re-run until it prints `OK`, then `npm run migration:run`.

## Frozen API contract (backend ∥ frontend)
```
Types: ModuleSource = 'plano'|'addon'|'removido'|'inativo_dependencia'|'off'
  SubStatus = 'trial'|'ativo'|'inadimplente'|'cancelado'
  AccessState = 'trial'|'grace'|'trial_expired'|'ativo'|'inadimplente'|'cancelado'
  Limits = { maxUsers: number|null; maxOpenCashRegisters: number|null }       // null = ilimitado
  Plan = { id, slug, name, description, monthlyPriceCents, annualPriceCents|null, modules: ModuleKey[],
           limits: Limits, isActive, sortOrder, tenantsCount }
GET  /me/modules        → [{ module, enabled, requires, dependents, source: ModuleSource }]   (unchanged + source)
GET  /me/access (any role) → { tenantName, planName, status: SubStatus, state: AccessState,
       access: 'full'|'restrito', trialEndsAt: 'YYYY-MM-DD'|null, daysLeft|null, graceDaysLeft|null,
       salesWhatsapp: string|null, suggestions: { [module]: { slug, name } | null } }      // non-effective only
GET  /me/plan (ADMIN; MANAGER/CASHIER 403) → { ...MeAccess, plan: Omit<Plan,'tenantsCount'>,
       modules: { plano: ModuleKey[], adicionais: ModuleKey[] }, limits: Limits,
       usage: { users, openCashRegisters, nfceMonth, nfseMonth, establishments } }
GET    /backoffice/plans → Plan[] (sortOrder)        POST /backoffice/plans  body Plan sans id/tenantsCount → Plan
PATCH  /backoffice/plans/:id (partial, slug immutable) → Plan       DELETE /backoffice/plans/:id → 204
GET    /backoffice/tenants/:id/subscription → TenantSub
PUT    /backoffice/tenants/:id/subscription { planId, status, trialEndsAt|null, billingDay|null, notes|null }
       → TenantSub & { warnings: [{ limit, max, current }] }                                   (AC13)
  TenantSub = { planId, plan: { id, name, slug, isActive }, status, trialEndsAt, billingDay, notes, updatedAt,
       access: { state, access, daysLeft, graceDaysLeft }, limits: Limits, usage: { users, openCashRegisters } }
PATCH  /backoffice/tenants/:id/status { isActive, planId?, trialDays? }                   (activation → trial)
GET    /backoffice/tenants/:id/modules → [{ module, enabled, requires, dependents, source, override: boolean|null }]
PUT    /backoffice/tenants/:id/modules/:module { enabled: boolean|null }       (null = Seguir plano) → same list
POST   /backoffice/tenants/:id/users { ...existing, ignoreLimit?: boolean }
GET    /backoffice/tenants items += { planName, subscriptionStatus, accessState }
Errors: 400 PLAN_DEPENDENCY_MISSING {missing[]} · 400 validation (negative price) · 409 PLAN_SLUG_TAKEN ·
  409 PLAN_IN_USE {tenants} · 403 PLAN_LIMIT_REACHED {limit, max, current} · 403 SUBSCRIPTION_RESTRICTED {reason}
  · existing MODULE_DISABLED / MODULE_DEPENDENCY_MISSING / MODULE_HAS_DEPENDENTS unchanged.
Audit actions: plan.create|plan.update|plan.deactivate|plan.delete (payload {before, after}),
  subscription.set {before, after}, module.set {module, before, after} (after may be null), user.create {ignoredLimit}.
```

## Test strategy
- **Unit:** `effective-modules.spec` (plan only, add-on, removed, AC9/AC10 dependency pruning incl. chain
  `nfce→pdv→caixa`, legado = old rows) · `subscription-access.spec` (AC17 exact dates, UTC clock 02:30Z on the 24th,
  grace day 1/7, day 8 restrito, null trialEndsAt, cancelado, inadimplente) · interceptor spec (GET passes, POST 403,
  allowlisted handler passes, superadmin/backoffice/no-user skip; snapshot of the allowlisted handler set) ·
  limit specs on users/cash services · plan validation (deps, negative price) · suggestion picker (AC26).
- **e2e (`test/planos.e2e-spec.ts`, migrated DB):** AC7 snapshot: run planos migration `down()`, insert fixture
  tenants (rows on/off/mixed, no rows), snapshot SQL, `up()`, compare `/me/modules` per tenant · AC1, 3, 4, 5, 6 ·
  AC8–11 · AC12 (OS kept, 403, `runDueForEnabledTenants` = 0, back to Completo) · AC13–15 (two parallel
  `POST cash/open` → exactly one 201) · AC19–23 (clock injected via `subscriptionAccess` input: set trialEndsAt in
  the past instead of faking time) · AC24 audit rows · AC25 `/me/plan` 403 for manager.
- **AC27:** `grep -rnE "R\\$ ?[0-9]|[0-9]+_?00 ?(cents|Cents)" ` over plan code/frontend finds only seed zeros.
- **Frontend:** `npm run build` (static export) + lint; GIF flow on demo seed.
- Commands: `cd erp-backend && npm test && npm run migration:run && npm run test:e2e`.

## Demo seed (`npm run seed:planos`, dev only, refuses NODE_ENV=production, idempotent by slug/tenant name)
Dates relative to `today(SP)`. Passwords as in existing seeds. Each tenant: admin + users as listed.
- **Mercadinho Bom Preço** · Essencial · ativo · 3 active users (admin, manager, cashier) = 3/3 · some products.
- **Oficina do Zé** · Serviços · trial · `trialEndsAt = today+2` (3 days left) · 2 OS.
- **Padaria Pão Quente** · Essencial · trial · `trialEndsAt = today−2` (grace, 6 days left).
- **Açougue Boi Gordo** · Essencial · trial · `trialEndsAt = today−10` (restrito) · cashier with one OPEN register
  (`openedAt = yesterday 18:00`) + products with stock.
- **Salão Bela** · Completo · inadimplente.
- **Loja Antiga (legado)** · legado/ativo · overrides `pdv,caixa,estoque,nfce=true`, `servicos=false`.
- `SALES_WHATSAPP=5531999999999` in `.env.example` and dev `.env`.

## Task breakdown
| # | Task | Size | Owner | Acceptance |
|---|---|---|---|---|
| B1 | Entities + migration (pre-check, seed plans, legado backfill) + `effective-modules.ts` + `subscription-access.ts` + enabledSet/cache/list `source` + `entitlements:dump` | sr | backend | unit D1/D2; e2e AC7, 17 |
| B2 | Plans CRUD (backoffice) + validation + tenantsCount + delete 409 + audit + cache.clear + D10 hook | jr | backend | e2e AC1, 3, 4, 5, 6, 24 |
| B3 | Subscription GET/PUT + activation trial + overrides tri-state (`null`) + D12 tenant create + tenant list fields + warnings | sr | backend | e2e AC8–11, 13, 22, 23, 24 |
| B4 | Limits: `assertLimit`, users create/reactivate (tenant + backoffice, `ignoreLimit`), register open tx + `FOR UPDATE` | sr | backend | e2e AC14, 15 (parallel opens) |
| B5 | `SubscriptionAccessInterceptor` + `@AllowWhenRestricted` on D5 list + recurrence D9 | sr | backend | unit interceptor; e2e AC12, 19, 20, 21, 23 |
| B6 | `/me/access`, `/me/plan` (usage counts, SP month SQL, suggestions, `SALES_WHATSAPP`) | jr | backend | e2e AC16, 25, 26 (API) |
| B7 | `seed:planos` demo seed | jr | backend | runs twice → same rows; states visible in UI |
| F1 | `use-plan.ts`, `SubscriptionBanner` in layout, axios toast, `useAccess` CTA disabling (D11) | jr | frontend | build; banners per state on seed (AC18, 19, 23) |
| F2 | `UpsellLock` in `ModuleGate` + benefits copy + `lib/whatsapp.ts` | jr | frontend | build; `/servicos` on Mercadinho → "plano Serviços" + wa.me (AC26) |
| F3 | `/meu-plano` page (cards, bars amber ≥80% red 100%, "Sob consulta", states) + sidebar ADMIN item | jr | frontend | build; AC25, 3 (UI), 16 (UI) |
| F4 | Backoffice `/backoffice/planos` list + drawer (deps warning, R$ inputs, "afeta N tenants", deactivate) | sr | frontend | build; AC1–6 (UI) |
| F5 | Tenant drawer: Assinatura panel + three-state Módulos with tags + activation dialog plan/trial + table cols | sr | frontend | build; AC8–11, 13, 22, 24 (UI) |
| V1 | code-review, QA (AC1–27 + dump diff on prod-shaped copy), GIF per PRD script | — | orchestrator + qa | QA.md GO, GIF |

**Order:** (financeiro B1 + cobrança B3 keys land) → B1 → B2 ∥ B3 ∥ B4 ∥ B5 → B6 → B7. Frontend F1–F5 start now
against the frozen contract (mock via the hook types), wire to real API after B3/B6. V1 last.

## Risks / rollout
- **Silent access change on migration:** prevented by the pre-check throw + dump diff; QA must run on a
  production-shaped copy before deploy (PRD gate hard requirement).
- **Restrito allowlist drift:** new mutating routes are blocked by default (safe direction); the interceptor spec
  snapshot forces a conscious change to the list.
- **Per-process cache:** up to 30 s stale on other instances after a change (existing, documented shortcut).
- **financeiro/cobrança merge order:** both touch `module-keys.ts` and `entitlements.service.ts#set`; planos rebases
  on top of them, never in parallel on those files.
- **No password-change route exists** besides `PATCH users/:id` (blocked while restrito); users can still log in.
  Not addressed (not in PRD).
- Branch only; the Stakeholder merges.

## Gate decision (2026-12-23, orchestrator)
APPROVED. Decisions 1–9, 11, 12 accepted. Decision 10 (UI restrito scoped to banner + 403 toast + disabling main
create buttons) accepted — the server interceptor is the real enforcement. Allowlist addition: recording money
RECEIVED must stay possible while restrito (`POST /finance/titles/:id/payments` for type receber and
`POST /charges/:id/payments`), so a shop never loses track of a real payment. Build order: frontend F1–F5 may start
now; backend B1 starts only after `financeiro` and `cobranca` ModuleKeys are committed on this branch.

# PRD: Planos comerciais (tiers), assinatura do tenant, trial e upsell
Status: **approved** · Stakeholder: Vitor (Orchestrator under delegated authority) · Date: 2026-12-23

## Problem / why
- **Today:** a superadmin toggles each module per tenant (`tenant_modules`, `EntitlementsService`,
  backoffice `PUT tenants/:id/modules/:module`). That works for 5 customers. It does not work for a
  2027 local sales push: no packages to offer, no trial, no visible limits, no upgrade path.
- **The locked screen sells nothing:** `ModuleGate` shows "Módulo não contratado. Fale com a softV".
  No plan name and no button.
- **Pricing is undecided.** Prices must be data that can be edited in the backoffice, never code.
- **Goal:** named plans (module set plus enforceable limits), a subscription per tenant (status,
  trial, add-ons), a "Meu plano" page and upsell lock screens that lead to WhatsApp. Existing
  tenants keep exactly what they have.

## Users & job-to-be-done
- **softV operator (SUPERADMIN, backoffice):** create and edit plans, assign a plan or trial to a
  tenant, add or remove add-on modules, mark a tenant paid, late or cancelled.
- **Tenant ADMIN:** see what they pay for, what they use against the limits, how many trial days are
  left, and ask for an upgrade in one tap.
- **MANAGER / CASHIER:** keep working. When a module is locked, they see which plan includes it.

## Scope
### In
- **P1. `Plan` entity.**
  - Fields: `name`, `slug` (unique), `description`, `monthlyPriceCents` (int, >= 0),
    `annualPriceCents` (int, nullable), `modules: ModuleKey[]`, `limits`, `isActive`, `sortOrder`.
  - `limits` (null = unlimited). These are the only limits that can be enforced cheaply today:
    - `maxUsers`: active non-superadmin users of the tenant. Checked at user create and reactivate,
      in both the tenant `users` service and the backoffice user create.
    - `maxOpenCashRegisters`: `cash_registers` rows with status OPEN for the tenant. Checked when a
      register opens. This is the honest stand-in for "PDV terminals", since registers are per user
      and there is no terminal entity.
  - Usage only, never blocking: NFC-e/NFS-e per month (`fiscal_documents.model` `NFCE_65`/`NFSE`) and
    establishments; blocking a mandatory fiscal note would push selling without one.
  - Validation: the module set must satisfy `MODULE_DEPENDENCIES` (reuse `assertToggleAllowed`
    logic), otherwise 400 `PLAN_DEPENDENCY_MISSING`.
- **P2. `TenantSubscription` (1:1 tenant).**
  - Fields: `planId`, `status: trial | ativo | inadimplente | cancelado`, `trialEndsAt` (DATE, local
    day, inclusive), `billingDay` (1–28, informational), `notes`, `updatedBy`.
- **P3. Effective modules and precedence.**
  - The existing `tenant_modules` rows become **overrides**: no row = follow the plan, `enabled=true` =
    add-on, `enabled=false` = removed.
  - Formula: `effective = (plan.modules ∪ overrides.on) − overrides.off`.
  - After the formula, drop any module whose dependency is not effective, repeating until stable.
    The backoffice shows those modules as "inativo por dependência".
  - `EntitlementsService.enabledSet` computes this. The guard, `/me/modules` and the 30 s cache are
    unchanged. The cache is invalidated on any plan, subscription or override change.
  - Backoffice per-module control is three-state: "Seguir plano", "Forçar ligado", "Forçar
    desligado".
- **P4. Migration, with zero change to access.**
  - Seed plan `legado` ("Personalizado (legado)", modules `[]`, limits null, price 0, `isActive=false`).
  - Every existing tenant gets `{plan: legado, status: ativo}`; its `tenant_modules` rows stay as
    overrides, so the effective set is identical to today's.
  - `TenantService` create (today `seedDefaults`) creates a subscription on the "Essencial" plan
    instead of writing module rows.
- **P5. Trial.** Backoffice activation (existing `PATCH tenants/:id/status`; self-registered tenants
  start inactive) picks plan + trial days (default 14) → `status=trial`, `trialEndsAt =
  today(America/Sao_Paulo) + N − 1`. Expiry is **computed on read** (no cron): `today(SP) > trialEndsAt`.
- **P6. Access level (computed from status and date) and the restricted mode.**

  | Situation | Access | Banner |
  |---|---|---|
  | trial with days left | full | info: "Teste grátis: X dias restantes" + CTA |
  | trial expired ≤ 7 days ago (grace) | full | warning: "Seu teste acabou. Restam Y dias para contratar" |
  | trial expired > 7 days ago | **restrito** | error, fixed: "Teste encerrado. Seus dados estão salvos" |
  | ativo | full | none |
  | inadimplente | full | warning: "Pagamento pendente. Fale com a softV" (escalation is manual: softV sets `cancelado`) |
  | cancelado | **restrito** | error, fixed |

  - **Restrito** means a global guard rejects mutating requests (POST/PUT/PATCH/DELETE) from tenant
    users with 403 `SUBSCRIPTION_RESTRICTED`.
  - Always allowed: auth (login/refresh/logout/password), all GETs and exports, closing a register,
    sales on a register **opened before** restriction began until it closes (the shift is never cut),
    transmit/retry/cancel of fiscal documents already created. Everything else (new register,
    products, OS, users…) is blocked with a clear message. **No data is ever deleted or hidden.**
- **P7. Client-facing pages.**
  - "Meu plano" page (ADMIN) and upsell lock screens. CTA: `https://wa.me/<SALES_WHATSAPP>?text=<message prefilled with tenant name, current plan and the module or plan wanted>`.
    `SALES_WHATSAPP` is a backend env var exposed by `/me/plan`. If it is unset, the CTA is hidden and
    the screen says "Fale com a softV".
- **P8. Audit.** Plan CRUD, subscription and override changes → `backoffice_audit_log` (before/after).

### Out
- softV charging its tenants automatically (Pix/boleto, dunning, automatic `inadimplente`). Later it
  can reuse `cobranca`, with softV as a tenant whose customers are tenants.
- Self-serve signup/checkout, coupons, proration, subscription invoices, blocking fiscal quotas,
  priced add-ons.

## Seed tier proposals (price = 0, description starts with "[PREÇO A DEFINIR]")
| Slug / name | Modules | Limits (users / open registers) | For whom, and why |
|---|---|---|---|
| `essencial` Essencial | pdv, caixa, estoque, nfce | 3 / 1 | Mercadinho, padaria, açougue, bazar. The day-to-day counter: sale, cash, stock, NFC-e. Weighed products are in the base product, so the açougue fits here. The entry door. |
| `comercio-plus` Comércio+ | Essencial + financeiro + cobranca | 6 / 3 | The same shops once they want to stop the paper "caderneta": fiado/receivables, bills to pay, month result, charging customers. The natural upgrade, and where the margin is. |
| `servicos` Serviços | caixa, estoque, servicos, nfse, recorrencia, integracao_agendador | 4 / 1 | Oficina, salão, assistência técnica, estética. OS with parts, NFS-e, monthly contracts, and Agendador→OS for salons. No PDV or NFC-e. |
| `completo` Completo | all modules | null / null | Mixed businesses (salon that sells products, oficina with a parts counter) and the anchor price that makes Comércio+ look reasonable. |
| `legado` Personalizado (legado) | [] (overrides only) | null / null | Migration only. Inactive, never offered. |

`financeiro` and `cobranca` exist once their PRDs land. Until then the seed skips missing keys, and
the plan is completed by a follow-up seed run, which is idempotent by slug.

## Acceptance criteria
### Plans (backoffice)
1. Given a superadmin, when they create a plan with modules `[nfse]` and without `servicos`, then the
   API answers 400 `PLAN_DEPENDENCY_MISSING` listing `servicos`.
2. Given a plan, when the superadmin edits its prices, then no code or deploy is involved. The new
   price shows on "Meu plano" of tenants on that plan after a reload.
3. A price of 0 is shown as "Sob consulta" to tenants, and as "R$ 0,00 · a definir" in the
   backoffice. Negative prices are rejected (400).
4. Given plan X used by 3 tenants, when the superadmin deactivates it, then those 3 tenants keep
   working with no change in modules or limits. X disappears from the "assign plan" selector and from
   upsell suggestions. It stays visible (tagged "inativo") on those tenants' panels.
5. Given plan X used by N tenants, when its modules change, then the backoffice confirms "afeta N
   tenants" first. After saving, each tenant's effective modules reflect the change within 30 s.
6. A plan cannot be deleted while any subscription references it (409). Only deactivation is allowed.

### Precedence and migration
7. Given an existing tenant with rows `pdv,caixa,estoque,nfce = true`, when the migration runs, then
   it is on `legado`/`ativo` and `/me/modules` returns exactly the same set as before. Covered by an
   e2e test that snapshots before and after for every seeded tenant.
8. Given a tenant on Essencial with override `financeiro=on`, then `financeiro` is effective and
   labelled "add-on".
9. Given a tenant on Comércio+ with override `cobranca=off`, then `cobranca` is not effective and
   `/cobranca` endpoints answer 403 `MODULE_DISABLED`, even though the plan includes it.
10. Given override `cobranca=on` on a plan without `financeiro`, then `cobranca` is reported
    "inativo por dependência", and the backoffice override save is rejected with
    `MODULE_DEPENDENCY_MISSING` (the same message as today).
11. Given a tenant with an override, when the superadmin picks "Seguir plano", then the row is
    deleted and the module follows the plan.

### Downgrade with data
12. Given a tenant on Completo with 20 OS and 5 contracts, when it moves to Essencial, then no row is
    deleted: `servicos`/`nfse`/`recorrencia` screens show the upsell lock and their APIs answer 403,
    the recurrence job generates nothing for that tenant, and moving back to Completo shows all 20 OS
    and 5 contracts intact.
13. A plan change that leaves the tenant above a limit (5 active users, new limit 3) is allowed with a
    warning. Existing users keep working, and new creations are blocked until usage is under the
    limit.

### Limits
14. Given Essencial (`maxUsers=3`) with 3 active users, when the ADMIN creates a 4th user, then the
    answer is 403 `PLAN_LIMIT_REACHED {limit:"maxUsers", max:3, current:3}`. UI: "Seu plano permite 3
    usuários" + CTA. Same for reactivation and backoffice create (superadmin "ignorar limite" is audited).
15. Given `maxOpenCashRegisters=1` and one register open, when another user opens one, then 403
    `PLAN_LIMIT_REACHED {limit:"maxOpenCashRegisters"}`. Two concurrent opens cannot both pass: the
    count and insert run in a transaction with a tenant-level lock.
16. NFC-e and NFS-e counts this month (America/Sao_Paulo month) show on "Meu plano" and never block
    an emission.

### Trial and access level
17. Given a 14-day trial activated on 2027-01-10 (SP time), then `trialEndsAt=2027-01-23`. On
    2027-01-23 at 23:59 SP the banner says "último dia". On 2027-01-24 at 00:01 SP (02:01/03:01 UTC)
    it is "expirado (carência)". Same on a UTC server (unit test, clock 02:30 UTC on the 24th).
18. In grace, everything works and the warning banner shows the remaining grace days.
19. After grace (day 8 after expiry), a new POST (for example creating a product or opening a
    register) answers 403 `SUBSCRIPTION_RESTRICTED`. All lists, reports and exports still load, and
    login works.
20. Given a register opened at 18:00 on the last grace day, with a cart being built when restriction
    begins at 00:00, then finishing that sale succeeds, and so do further sales and closing that
    register. Opening a new register is blocked. **No sale in the PDV is ever rejected because of the
    subscription.**
21. A fiscal document created before restriction can still be transmitted, retried or cancelled.
22. When the superadmin sets `ativo` (or extends `trialEndsAt`), full access returns at the next
    request, after cache invalidation. No data is lost.
23. `cancelado` behaves like restrito (criterion 19). Reactivating to `ativo` restores everything.
    `inadimplente` only shows the warning banner.
24. Every subscription change (plan, status, trial date, billing day) is audit-logged with before and
    after, and listed on the tenant detail.

### Client-facing pages
25. ADMIN opens "Meu plano" and sees plan name and price (or "Sob consulta"), status badge, trial days
    left, effective modules grouped "no plano" / "adicionais", usage bars `usuários 2/3` and `caixas
    abertos 1/1`, fiscal usage this month, and "Quero fazer upgrade" opening WhatsApp prefilled.
    MANAGER and CASHIER do not see the menu item, and `/me/plan` answers 403 for them.
26. A user who opens a locked module route (for example `/servicos` on Essencial) sees "Ordens de
    Serviço está disponível no plano **Serviços**" and a "Falar com a softV" button. The suggested plan
    is the active plan with the lowest `sortOrder` that contains the module and its dependencies. If
    none exists: "Fale com a softV para ativar". Sidebar items of locked modules are still hidden (no
    change).
27. No price is hardcoded anywhere in the frontend or backend. A grep for currency literals in the
    plan code finds only seed zeros.

## UI contract (state matrix to be locked at design gate)
- **Backoffice > Planos (new tab).** List: name, slug, prices, module chips, limits, tenants count,
  active toggle. Create/edit drawer: module checklist (dependencies warned), limits (empty =
  ilimitado), prices in R$. States: empty, loading, error, save error (dependency or slug taken), deactivate confirm, "afeta
    N tenants" confirm.
- **Backoffice > Tenant detail > Assinatura panel** (above the Módulos card): plan selector (active plans only, plus the current one if inactive), status selector, trial
  end date + "+7 dias", billing day, notes, computed access badge. Módulos card becomes three-state
  with source tags plano / add-on / removido / inativo por dependência. States: trial, grace, restrito, ativo, inadimplente, cancelado.
- **Tenant > Meu plano** (`/meu-plano`, ADMIN). Cards: Plano, Módulos, Limites (bars turn amber at ≥80% and red at 100%), Uso fiscal do mês, CTA.
  States: loading, error, trial, grace, restrito, ativo, inadimplente, cancelado, no WhatsApp.
- **Global subscription banner** (dashboard layout, per P6). Only info is dismissible. Restrito turns mutating buttons into a disabled state with a tooltip.
- **Upsell lock** (replaces the `ModuleGate` EmptyState): module name, "disponível no plano X",
  2–3 module benefits (static copy per module), and the CTA. Variants: suggested plan found / none /
  CTA hidden.

## Demo seed (for the GIF)
- The 5 plans. Tenants: "Mercadinho Bom Preço" (Essencial, ativo, 3/3 users), "Oficina do Zé"
  (Serviços, trial, 3 days left), "Padaria Pão Quente" (Essencial, grace, expired 2 days ago), "Açougue
  Boi Gordo" (Essencial, restrito, expired 10 days ago, one register open from before), "Salão Bela"
  (Completo, inadimplente), one `legado` tenant with overrides.
- GIF: backoffice creates a plan, edits a price, assigns a trial → Mercadinho admin opens Meu plano,
  tries a 4th user (limit), opens `/servicos` (upsell), taps CTA (wa.me URL) → Açougue sells on its
  open register, closes it, fails to open a new one → backoffice sets Açougue `ativo`, access returns.

## Success signal
softV can demo a trial to a shop on the spot, convert it by changing one status, and every locked
screen names a plan to buy. No existing tenant notices the migration.

## Open questions (with recommendation)
- **Q1. What happens when a trial expires?** Recommended: 7-day grace with full access, then
  restricted mode as in P6. No data lost, no sale cut. Read-only on day 1 is too hostile;
  banner-only forever does not convert.
- **Q2. Should NFC-e/NFS-e quotas block emissions?** Recommended: no, show usage only. Blocking forces
  sales without a fiscal note (legal risk).
- **Q3. How should "PDV terminals" be limited?** Recommended: `maxOpenCashRegisters`. No terminal entity
  exists; device fingerprinting is costly and bypassable.
- **Q4. When does the trial start: at signup or at activation?** Recommended: at backoffice
  activation. Self-registered tenants stay inactive until softV calls them.
- **Q5. Default trial length?** Recommended: 14 days (two weekly cycles for a small shop), editable
  per tenant.
- **Q6. Can MANAGERs see "Meu plano"?** Recommended: no, ADMIN only, since it shows pricing. Managers
  still see upsell locks.
- **Q7. Where does the WhatsApp number live?** Recommended: env var `SALES_WHATSAPP`, which is the
  simplest option. Move it to a backoffice setting only if it changes often.
- **Q8. Do add-ons have a price?** Recommended: not in the MVP. Record the agreed value in the
  subscription `notes`. Priced add-ons come together with automatic billing.
- **Q9. Should `inadimplente` restrict access automatically after X days?** Recommended: no, keep it
  manual in the MVP (softV sets `cancelado`). It becomes automatic with the cobrança-based
  self-billing.

## Gate decision (2026-12-23, orchestrator acting as Stakeholder by delegation)
APPROVED. Q1–Q9 recommendations accepted as written (7-day grace then restrito; quotas shown, never block
emissions; maxOpenCashRegisters; trial starts on backoffice activation; 14 days; Meu plano ADMIN-only;
SALES_WHATSAPP env, button hidden if unset; no add-on prices; inadimplente manual).
Hard requirement: production tenants existing at migration time must see ZERO change in access (legado plan +
overrides) — QA verifies on a copy of real-shaped data. Build order on feat/financeiro-cobranca: after the
financeiro and cobrança ModuleKeys exist; the tier seed must include them (no "skip missing keys" path needed).
AC20 must be confirmed against how POS checkout links a sale to its cash register (TECHPLAN to verify).

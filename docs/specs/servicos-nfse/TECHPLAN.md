# Tech plan: Serviços, NFS-e, Recorrência, Agendador→OS, Entitlements   (← PRD: ./PRD.md)
Status: **approved** (Orchestrator, delegated) · 2026-12-22

## Approach
- **Repo A = stock-control (softV Caixa)** owns every new domain: entitlements, OS, NFS-e, recurrence
  and the inbound integration.
- **Repo B = scheduler (Agendador)** only gains:
  - a `price` on Service;
  - an outbound "OS producer";
  - integration settings.
- The architecture follows what A already does. NestJS modules under `erp-backend/src/modules/`, and
  `tenantId` from the JWT via `@TenantId()`. Every query filters by tenant. Migrations go in
  `src/migrations`. Fiscal ports and adapters are reused.

### E1 Entitlements (foundation; built first)
**Data:**
- `tenant_modules (tenantId, module enum, enabled bool, updatedAt, updatedBy)`, PK (tenantId, module).
- `backoffice_audit_log (id, actorUserId, tenantId, action, payload jsonb, at)`.

**Code:**
- `ModuleKey` enum and a `MODULE_DEPENDENCIES` map. Dependencies: `nfse→servicos`,
  `recorrencia→servicos`, `nfce→pdv`, `integracao_agendador→servicos`. `pdv` requires `caixa`.
- `EntitlementsService`:
  - `isEnabled(tenantId, module)` with a short in-memory cache (TTL 30s), invalidated on toggle;
  - `list(tenantId)`;
  - `set(actor, tenantId, module, enabled)`, which validates dependencies (both directions: disabling
    a module that others depend on is rejected while those are on) and writes the audit row.

**Guard:**
- A `@RequiresModule(ModuleKey.X)` decorator plus a `ModuleGuard`.
- Reads `req.user.tenantId`. Superadmin bypasses only on backoffice routes; the guard never bypasses
  for tenant routes.
- Disabled module → `ForbiddenException({code:'MODULE_DISABLED', module})`.
- Applied at controller level to the new modules (service-orders, nfse, recurrence, integration).
- Existing modules are decorated too: pos→`pdv`, cash-register→`caixa`, stock/products→`estoque`,
  fiscal-documents NFC-e→`nfce`.

**Migration backfill (AC4):** every existing tenant gets `pdv`, `caixa`, `estoque` enabled. It also
gets `nfce` when it has an `establishment_fiscal_profiles` row for NFCE_65.

**API:**
- `GET /me/modules`, used by the frontend.
- Backoffice:
  - `GET /backoffice/tenants/:id/modules`;
  - `PUT /backoffice/tenants/:id/modules/:module {enabled}`;
  - `GET /backoffice/tenants/:id/audit`.
- The tenant list gains `?page&pageSize&search`.

**Frontend:**
- `hooks/use-modules.ts` (react-query `/me/modules`). Sidebar `visible` = role AND module.
- A `ModuleGate` wrapper on module pages shows "Módulo não contratado" when the module is off.
- Backoffice tenant drawer gets a "Módulos" tab (switch per module, dependency hint, disabled state)
  and an "Auditoria" tab.

### E2 Service orders
**Module `service-orders`.**

**Entities:**
- `service_orders`: id, tenantId, number int, customerId, status, origin, externalRef (unique per
  tenant+origin, nullable), notes, scheduledAt?, professionalName?, subtotal, discount, total,
  paymentMethod?, billedAt?, concludedAt?, cancelledAt?, createdBy.
- `service_order_items`: id, orderId, type service|part, productId?, description, quantity,
  unitPrice, total.
- `tenant_sequences (tenantId, key, value)` with row lock (`SELECT … FOR UPDATE`) for gapless
  numbering, shared later by recurrence.

**Logic:**
- Totals are computed server-side.
- A state machine in a pure function `nextStatus(from, action)` with unit tests.
- Conclude: inside one transaction, decrement stock for part items through the existing stock-movement
  service (origin `os`), and fail with 409 on insufficient stock.
- Cancel after conclude restores the stock.
- Bill: sets paymentMethod and billedAt. If an open cash register exists for the user/tenant, it
  creates a FinancialEntry `in` (reusing financial-entry service).

**Frontend:** `/servicos` list (filters status/origin/search), `/servicos/nova`, `/servicos/[id]`
(detail + actions). Static export means a dynamic route via query param (`/servicos/detalhe?id=`),
following the existing pattern for detail pages.

### E3 Agendador → OS
**A (Caixa, inbound):**
- `integration_keys`: id, tenantId, name, prefix (first 8 chars), keyHash (sha256), createdBy,
  lastUsedAt, revokedAt.
- Key format `sk_live_<32 random bytes base64url>`.
- Tenant admin endpoints: `POST/GET/DELETE /integrations/keys`, module `integracao_agendador`.
- Inbound endpoint `POST /integrations/inbound/service-orders`, which is `@Public`. Auth headers:
  - `Authorization: Bearer <key>`;
  - `X-Softv-Timestamp`;
  - `X-Softv-Signature = hex(hmac_sha256(key, ts + "." + rawBody))`.
- The timestamp skew must be ≤ 5 minutes.
- The tenant resolves from the key. Idempotency: `externalRef`, so the same ref returns 200 with the
  existing OS.
- The payload is validated by DTO:
  `{externalRef, client{name, phone, email?, document?}, items[{description, quantity, unitPrice}], scheduledAt, professionalName, notes}`.
- Customer matching: by document, then by phone, otherwise a new customer is created.
- Throttled. The endpoint accepts nothing else (AC14).

**B (Agendador, outbound):**
- `Service.price numeric null`, with migration, DTO and UI field.
- `organization_integrations`: orgId, caixaBaseUrl, encrypted key (reusing token-crypto pattern),
  enabled.
- `os_deliveries`: id, orgId, appointmentId unique, payload jsonb, status pending|delivered|failed,
  attempts, nextAttemptAt, lastError, deliveredOsNumber.
- `appointments.service.updateStatus`: on the transition to `realizado` (and only when the org
  integration is enabled), insert the delivery row inside the same transaction.
- A job (setInterval, like the reminders job) delivers pending rows. Backoff: 1m, 5m, 15m, 1h, 6h,
  then failed.
- Lembretes-style settings page "Integração softV Caixa": URL + key (write-only), test button, recent
  deliveries.

### E4 NFS-e: national API (details finalized after research-nfse-nacional.md)
**Enums:** add `NFSE` to `FiscalDocumentModel`.

**Configuration:** `EstablishmentNfseConfig` (or extend the fiscal profile): municipalRegistration,
cTribNac default, cNBS?, aliquotaIss?, regime flags.

**Builder and signer:**
- `NfseDpsBuilder` is a pure function: OS + establishment + config → DPS XML. It is unit-tested
  against fixtures from the official schema examples.
- The signer gets a reference-xpath parameter: `infNFe` | `infDPS`.

**Transport:**
- `NfseNacionalAdapter` behind a `NfseAuthorizationPort`: REST + mTLS (pfx) to the produção restrita
  or produção base URL.
- Payload: GZip+Base64 per the manual.
- Operations: emit, consult, cancel event, DANFSe.
- `NFSE_TRANSMISSION_MODE=NACIONAL|STUB`. STUB is a local contract-faithful fake that validates the
  payload shape and returns a realistic NFS-e. It is rejected in production, mirroring the existing
  MOCK rule.

**Persistence and flow:**
- Reuse the `FiscalDocument` entity: model NFSE, serviceOrderId nullable column, accessKey (50-char
  chave), state machine.
- Synchronous emission with an idempotency key per OS.

**Readiness:** certificate valid; IM; municipality adherence via the national parameters API (or a
documented static list when the API needs credentials); service code.

### E5 Recurrence
- `recurring_contracts`: tenantId, customerId, items jsonb, billingDay 1–28, startDate, endDate?,
  status, autoNfse bool, paymentMethod?.
- `recurring_runs`: contractId, competence `YYYY-MM`, UNIQUE, serviceOrderId.
- Daily job (setInterval hourly; it acts when today ≥ billingDay and no run exists for the
  competence). Creates the OS (origin `recorrencia`, concluded), then bills it when autoNfse is set,
  then emits the NFS-e.
- UI: `/recorrencia` list + form, pause/resume/end.

### E6 Backoffice
Tenant list pagination and search; drawer tabs Módulos / Integrações / NFS-e prontidão / Auditoria.
The audit interceptor covers every backoffice mutation.

## UI contract (state matrix; the source of truth for the frontend)
Every new page uses the existing kit: `components/ui/states` (loading / empty / error), table, sheet,
confirm-dialog, currency-input, and pt-BR copy from `lib/labels.ts`.

| Surface | States |
|---|---|
| Sidebar | the item is visible only if role-allowed AND module-enabled |
| ModuleGate | loading skeleton · enabled (children) · disabled ("Módulo não contratado. Fale com a softV para ativar.") |
| Servicos list | loading · empty ("Nenhuma ordem de serviço" + CTA Nova OS) · error+retry · data (number, client, status badge, origin badge, total, date) · filtered-empty |
| OS form | create · validation errors inline · part line with product picker showing stock · server error toast · saving |
| OS detail | per status, the actions allowed: aberta[Iniciar, Cancelar, Editar] · em_andamento[Concluir, Cancelar] · concluida[Faturar, Cancelar] · faturada[Emitir NFS-e / NFS-e status] · cancelada[read-only]. 409 insufficient stock → inline error listing products |
| NFS-e panel on OS | not-ready (readiness checklist) · ready · emitting · authorized (number, key, download XML/PDF, Cancelar) · rejected (gov message, Tentar novamente) · cancelled |
| Recorrência | list loading/empty/error/data · form · status actions (pause/resume/end) · last runs |
| Integrações (tenant) | keys list empty/data · create dialog → one-time secret reveal with copy + warning · revoke confirm |
| Backoffice drawer | tabs Módulos (switch, dependency-locked with tooltip, saving, error rollback) · Integrações (read-only) · NFS-e (readiness) · Auditoria (list) |
| Agendador: Integração page | not configured · configured (masked key) · test ok/fail · deliveries list (pending/delivered/failed with OS number) |
| Agendador: service price | optional currency field; shown in the services list |

## Test strategy
- **Unit tests:**
  - EntitlementsService dependency rules;
  - OS state machine and totals;
  - HMAC verification;
  - DPS builder against fixture;
  - recurrence competence and idempotency;
  - B delivery backoff.
- **e2e (A, real Postgres):**
  - module 403;
  - OS lifecycle with stock;
  - inbound idempotency and 401 on revoke;
  - NFS-e emit via STUB;
  - recurrence run.
- **e2e (B):** realizado → delivery row; the delivery job against a local A.
- **Final:** the GIF flow through both UIs locally (A on :3010/:3011, B on :3020/:3021, separate DBs).

## Task breakdown
| # | Task | Repo | Owner | Acceptance |
|---|---|---|---|---|
| T1 | E1 backend: tables, backfill migration, EntitlementsService, ModuleGuard on all modules, `/me/modules`, backoffice module/audit endpoints, tenant list pagination | A | backend | AC1, 3, 4, 5, 22 (API) + unit/e2e |
| T2 | E1+E6 frontend: use-modules, sidebar gating, ModuleGate, backoffice drawer tabs Módulos/Auditoria, pagination/search | A | frontend | AC2, 22, 23 (UI) |
| T3 | E2 backend: OS module, sequences, state machine, stock and financial integration | A | backend | AC6–10 |
| T4 | E2 frontend: Serviços pages per contract | A | frontend | contract rows Servicos/OS |
| T5 | E3-A: integration keys + inbound endpoint + HMAC + idempotency + customer matching; tenant Integrações page | A | backend+frontend | AC11, 14 |
| T6 | E3-B: Service.price, org integration settings, os_deliveries outbox + job, settings UI | B | dev | AC12, 13 |
| T7 | E4: NFS-e config, DPS builder, signer param, national adapter + STUB, emit/cancel/readiness, OS NFS-e panel | A | backend+frontend | AC15–19 |
| T8 | E5: recurrence contracts + job + UI | A | backend+frontend | AC20, 21 |
| T9 | Verify: code-review, qa against ACs, curate docs, GIF | — | orchestrator + qa | AC24, 25 |

Order:
- T1 → T2 ∥ T3 → T4 ∥ T5 → T7 → T8 → T9.
- T6 runs in parallel in repo B once T5's inbound contract is fixed. The contract is specified above,
  so T6 can start now against it.

## Risks / rollout
- **NFS-e national API access without a real certificate:** STUB fallback, reported honestly.
- **Ports collide between the two stacks:** use dedicated ports and a separate Postgres DB.
- **No push to main.** Branches only, and the stakeholder merges.

## E4 addendum (after research-nfse-nacional.md, 2026-12-22)

**One adapter covers both municipalities.** Pedro Leopoldo (3149309) and BH (3106200) are both on the
national issuer, so the national Sefin adapter is the only one needed. There is no ABRASF or BHISS
adapter; AC19 is satisfied by the national adapter.

**Endpoints and layout:**
- Target layout **1.02** on the `v2` endpoints:
  - produção: `https://sefin.nfse.gov.br/v2`;
  - produção restrita: the matching `producaorestrita` host.
- The base URLs are configurable through env, with the documented defaults.

**Request:**
- `POST /nfse` with body `{"dpsXmlGZipB64": base64(gzip(signedDpsXml))}`.
- mTLS with the tenant's e-CNPJ A1 certificate.
- The field name is UNCONFIRMED. Keep it in one constant.

**DPS Id and numbering:**
- Id = `DPS` + cLocEmi(7) + tpInsc(1, CNPJ=2) + CNPJ(14) + série(5, zero-padded) + nDPS(15,
  zero-padded). 45 characters in total.
- Série defaults to `1`. nDPS comes from an atomic per-establishment counter (reuse the
  FiscalSeriesControl pattern or `tenant_sequences`).

**Signature:** enveloped XMLDSig referencing `#<Id>` on `infDPS`, RSA-SHA256, exc-c14n. The algorithm
is UNCONFIRMED; keep it parameterized, defaulting to the same algorithm the NFC-e signer uses.

**Simples Nacional:**
- `regApTribSN` is required.
- When ISS is not withheld, omit `pAliq`.
- When ISS is withheld, `pAliq` must be between 1.8% and 5%.
- For non-Simples providers, never send `pAliq`.
- The builder enforces these rules and unit-tests each branch.

**IBS/CBS:** optional in 2026, so they are not emitted. A TODO marks 2027-01-01, when they become
mandatory.

**Cancellation:** event 101101 with reason codes 1, 2 or 9, via `POST /nfse/{chave}/eventos`.

**DANFSe:** the national DANFSe API is discontinued, so we render our own DANFSe PDF from the
authorized XML. pdfkit or whatever the NFC-e DANFE uses is reused.

**Retry idempotency:** before re-sending, call `HEAD /dps/{id}`.

**Validation tonight:** no e-CNPJ certificate is available, and produção restrita requires one, so
validation uses `NFSE_TRANSMISSION_MODE=STUB`. The report must state that.

## T1 status (E1 Entitlements backend): done
- Module `erp-backend/src/modules/entitlements` (global). Migration `1768200000000-CreateEntitlementsAndAudit`.
- Default set for NEW tenants: `pdv`, `caixa`, `estoque` (via `TenantService.create` and the seed command). `nfce` is never a default.
- Rejected toggles (missing/dependent module) are not audited; only applied changes are.
- Cache is per process (30s TTL, invalidated on toggle).

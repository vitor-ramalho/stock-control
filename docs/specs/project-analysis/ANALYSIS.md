# Project analysis — stock-control ERP
Date: 2026-12-17 · Commit: fb8bde5 · Type: read-only analysis (no code changed)
Supersedes: root `COMPREHENSIVE-AUDIT.md`, `SYSTEM-ANALYSIS-2026-05-04.md` (written before customers/reports/fiscal; their "production ready" claim does not hold).

Legend: **V** = verified by the orchestrator against code · **C** = confirmed by a reviewer's code read · **P** = plausible, unverified.

## Baseline (executed)
- Backend `jest`: 14 suites / 35 tests pass. `tsc --noEmit` clean (but `noImplicitAny: false`, `strict` off).
- Frontend `tsc --noEmit` clean (`strict: true`); `eslint`: 1 error, 5 warnings.
- e2e not run (needs DB). `test/hardening.e2e-spec.ts:58-140` assert only `expect(app).toBeDefined()`; `modules.e2e-spec.ts` accepts 401/403 as pass → e2e gives little assurance.

## Critical — security / tenant isolation
1. **Privilege escalation to SUPERADMIN (V).** `users/dto/create-user.dto.ts:25` accepts any `UserRole` incl. `superadmin`; ADMIN-only `POST/PATCH /users` pass it through. A tenant admin can promote itself → backoffice access to all tenants.
2. **Global fiscal transmission mode switchable by any tenant ADMIN (V).** `fiscal-documents.controller.ts:29,58` + in-memory `fiscal-transmission-mode.service.ts`. One tenant sets MOCK → every tenant's NFC-e gets fake authorization. Also resets on restart, differs per instance.
3. **Inactive tenants/users keep API access (V).** `register` creates tenant `isActive:false` but returns tokens; `JwtStrategy.validate` → `validateUser` → `findOne` checks no `isActive`. Deactivation does not revoke access.
4. **Refresh token == 30-day access token (V).** `auth.service.ts:168-186` same secret + payload, no `typ`; `refreshToken()` accepts access tokens and vice versa. No revocation. Role comes from the token payload, not the DB.
5. **Stored XSS in DANFE HTML (V).** `fiscal-documents.service.ts:640-670` interpolates `establishment.legalName`, item descriptions unescaped; frontend `document.write`s it into a same-origin window while the JWT sits in `localStorage` → token theft (incl. superadmin).
6. **Certificates committed to git (V).** `erp-backend/.secure-files/**/certificate/*.p12` (2, tenant-path files) + `fiscal-mock/*.p12|*.pem`. If any is a real A1 cert, it's leaked → purge history, rotate.
7. **Default secrets in `docker-compose.yml` (V).** `JWT_SECRET: dev-secret-key`, postgres/postgres, 5432 published; no `SECRET_ENCRYPTION_KEY` (cipher service throws without it).

## High — correctness / money / fiscal
8. **Auto NFC-e after `/pos/checkout` never fires (V).** `pos.service.ts:483` triggers emission inside the uncommitted transaction; the fiscal service uses its own transaction → "Sale not found", swallowed at `:536`.
9. **Fiscal worker double-emission risk (V).** `fiscal-document-worker.service.ts:95-121` find-then-save claim, `lockToken` never checked, no stale-`PROCESSING` reclaim, unbounded retries. Two instances → same NF-e sent twice.
10. **SEFAZ response parsing wrong (C).** First `<cStat>` read (batch 104 masks protocol 100); cancel success 135/155 not recognized; failed cancel moves AUTHORIZED → TECHNICAL_FAILURE (re-emittable); 204 duplicate → REJECTED.
11. **Emission XML not SEFAZ-valid (C).** Access key not built per layout (cUF/AAMM/CNPJ/mod/serie/nNF/cNF/DV); missing cNF/cDV/natOp; no `vDesc`; UTC `dhEmi`; cUF hard-coded 31/MG for events; NCM 99999999/CFOP 5102 hard-coded; validator only checks 6 tags (no XSD); auto emission pinned to HOMOLOGATION.
12. **Migration `ChangeTenantDefaultInactive` drops 27 indexes in `up()` and recreates none (V)** — incl. UNIQUE `(tenantId,email)`, `(tenantId,sku)`. Duplicate users/SKUs possible; tenant-scoped queries full-scan.
13. **Product delete cascades to sale items / stock movements (C)** → historical sales lose lines, totals no longer reconcile.
14. **No sale cancel/refund flow (C).** NFC-e cancel does not restock or reverse the financial entry; `SaleStatus.CANCELLED` unused.
15. **Duplicate fiscal docs per sale possible (C)** — existence check outside txn, no unique on `fiscal_documents.saleId`.

## Medium
16. Stock lost update: `stock.service.ts:55`, `product.service.ts:144` read-modify-write `quantity` (C).
17. Legacy POS `addItem`/`closeSale` non-transactional; double close → double financial entry (C).
18. Cash close trusts cashier-declared `finalBalance` over the computed one; no row lock vs in-flight checkout (C).
19. Certificate `secureFileRef` not tenant-scoped / path-traversable (`fiscal-config.service.ts:303`, signer `join(root, ref)`); cert expiry/CNPJ self-declared, PFX never parsed (C).
20. Cross-tenant `categoryId` accepted on products (C). Manual financial entries can claim `category:'sales'` + `saleId` (C).
21. Date ranges built in server TZ (`reports.service.ts:52-66`, pos, cash-register) → off-by-day for America/Sao_Paulo (C).
22. No rate limiting / helmet on auth endpoints (C).
23. Tenant scoping trusts client `x-tenant-id` header; interceptor only compares when both present and is registered via `main.ts` (not `APP_INTERCEPTOR`) so tests don't exercise it. Should derive tenant from JWT only (V).
24. Money arithmetic via JS `Number` on decimal strings in pos/fiscal totals (C).
25. Config: ~15 raw `process.env` reads, DB config duplicated 3×, no env schema validation (C).

## Low / perf / hygiene
- Sales report, POS stats, product `findAll` load everything into memory; cash admin overview N+1 and `'card'` bucket never matches `credit_card`/`debit_card` (C).
- Checkout DTO: quantity not `@IsInt` (1.5 → 500), empty `items` allowed (C). Backoffice `{isActive}` body unvalidated; slug strips accents ("Açaí" → "a-a-") (C).
- Pagination: 3 different styles. Fiscal service 857 lines / worker 690 lines; no central state-transition table.
- Guards repeated per controller instead of `APP_GUARD` + `@Public`.
- Stale docs: 2 root audits, 9 backend + 5 frontend module `.md`s, leftover scripts.

## Frontend wiring
- Calls non-existent endpoints: `GET /auth/me`, `POST /pos/quick-sale`, `GET /sales/export` (hits `/sales/:id` → 500) (C).
- Backoffice fiscal screens send `X-Tenant-ID: <target>` with superadmin token → interceptor 403s; screens always fail (C).
- Never calls `/auth/refresh`; JWT/user/tenant in `localStorage`.

## What's solid
`synchronize:false` + ordered migrations; `decimal` money columns; global `ValidationPipe` (whitelist + forbidNonWhitelisted); RBAC guards on all non-auth controllers; JWT strategy re-loads user per request; AES-256-GCM secret cipher with key length check; fiscal outbox with retryable-error classification, UNKNOWN_RESULT, state history, attempts, idempotency keys; transactional checkout & cash close; atomic stock decrement in checkout; frontend strict TS + react-query/zustand + single axios client.

## Test gaps (business-critical, untested)
Checkout (stock + financial + totals), concurrent oversell, cash-close math, role escalation, tenant isolation on real data, refresh/inactive-tenant auth, fiscal worker state machine, SEFAZ parsing, numbering/series locking, cancellation, XML signer, migrations.

## Not checked
e2e run, frontend build, worker runtime behaviour, contents of committed certs, unused deps, migration-vs-entity drift (needs DB), fiscal-mock server, customers/category services in depth.

## Suggested sequencing (each a separate `/intake`)
1. **Security hotfix batch** (#1–#5, #7, #23): small, high-value; can go as one PRD.
2. **Cert leak** (#6): confirm real vs test; if real → rotate + history purge (Stakeholder decision).
3. **Data integrity** (#12 index migration, #13 FK RESTRICT, #16–#18).
4. **Fiscal subsystem redesign** (#8–#11, #14, #15): multiple interacting bugs in one subsystem → design pass (`/intake` + `/techplan`), not patches.
5. Frontend wiring + test gaps, then hygiene.

## Found later (2026-12-17, security-hotfix e2e)
- `POST /customers` without `email`/`phone` → 500 (`CreateCustomerDto` marks them optional, DB columns are NOT NULL). Fix: make columns nullable or require in DTO. Not in the security batch.
- Perf check (local DB): no `tenantId` indexes on products/sales/sale_items/stock_movements/financial_entries/cash_registers (confirms #12);
  backend idle RSS ≈128 MB; frontend chunks 1.9 MB total (largest 209 KB). Load test with realistic volume not yet done.
- `users` has UNIQUE(`email`) globally, not (`tenantId`,`email`) — same email cannot exist in two tenants, contrary to the login logic.

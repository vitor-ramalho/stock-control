# Tech plan — Security hotfix batch   (← PRD: ./PRD.md)
Date: 2026-12-17 · Branch: `fix/security-hotfix-batch` (from `master` @ fb8bde5)

## Approach
Smallest set of changes at the shared choke points, so every route is fixed at once:

- **Tenant from JWT only (S7).** `@TenantId()` reads `request.user.tenantId` and throws 401 if absent
  (so an accidentally unguarded route can never query with `tenantId: undefined`, which TypeORM would
  drop from the WHERE). Delete `TenantMiddleware`, `TenantInterceptor` (+ spec), their wiring in
  `main.ts` / `app.module.ts`. `req.tenantId` has no other readers (grepped).
  The decorator is applied by every controller, so enforcement is global without an interceptor
  (AC 22 is satisfied by the decorator rather than an `APP_INTERCEPTOR`; deletion beats a new layer).
- **Backoffice fiscal impersonation removed.** The superadmin UI today calls tenant-scoped
  `/fiscal/documents/*` with `X-Tenant-ID: <target>` (currently 403s). After S7 that would silently hit
  the superadmin's own tenant. Add 3 SUPERADMIN routes to the existing
  `FiscalBackofficeController` (`backoffice/fiscal/tenants/:tenantId/…`): `documents`, `queue/pending`,
  `recovery/stuck-emissions`, delegating to the existing `FiscalDocumentsService` methods with the
  path `tenantId`. Transmission-mode GET/POST stay on `/fiscal/documents` (it is global).
- **Token model (S3/S4).** One `tokenVersion int default 0` column on `users` (migration).
  Payload gains `typ: 'access'|'refresh'` and `tv`. Access signed with `JWT_SECRET` / `JWT_EXPIRATION`
  (15m); refresh with `JWT_REFRESH_SECRET` / `JWT_REFRESH_EXPIRATION` (30d).
  `JwtStrategy.validate` (already 1 DB read/request) loads user **with tenant** in that same query and
  rejects: `typ !== 'access'`, `!user.isActive`, tenant inactive (except SUPERADMIN), `tv` mismatch.
  It returns `role` **from the DB**, not the token (AC 14 for free).
  `refreshToken()` requires `typ === 'refresh'`, the same checks, and returns a fresh pair (rotation).
  `tokenVersion` is incremented wherever role / password / isActive change:
  `UsersService.update` and `BackofficeService.updateTenantUser` (the only two writers; status
  endpoint goes through the latter). Tenant deactivation needs no bump — checked per request.
  `publicRegister` returns user + tenant + `status: 'pending_activation'`, no tokens.
- **Startup secret validation (S6).** `ConfigModule.forRoot({ validate })` with a small plain function
  (no new dependency): require `JWT_SECRET`, `JWT_REFRESH_SECRET`, `SECRET_ENCRYPTION_KEY` (≥32 chars).
  `docker-compose.yml` uses `${VAR:?}` interpolation, no literals.
- **Role escalation (S1).** In `UsersService` create/update (actor passed from controller via the
  existing `@CurrentUser()`): 403 if requested role is SUPERADMIN, if actor changes own role, or if the
  target user is a SUPERADMIN (derived: otherwise a tenant admin could reset the password of a
  superadmin that lives in its tenant). Same check on `remove`.
- **Transmission mode (S2).** Method-level `@Roles(SUPERADMIN)` on `POST transmission-mode`
  (`RolesGuard` uses `getAllAndOverride`, so method wins). `setMode` throws 400 for MOCK when
  `NODE_ENV=production`. Remove `transmissionMode` from `RecoverStuckEmissionsDto` and the service.
- **DANFE (S5).** Reuse the existing private `escapeXml` in `fiscal-documents.service.ts` (escapes
  `& < > " '` — valid HTML escaping) on every interpolated string. Frontend: one shared
  `openDanfe(html)` helper replacing the 3 duplicated `document.write` blocks; it writes the HTML into
  a full-page `<iframe sandbox srcdoc>` (no `allow-same-origin`, no `allow-scripts`) so DANFE content
  cannot reach the app origin's `localStorage`.
- **Frontend session (S4).** Persist `refresh_token`; axios 401 interceptor does single-flight
  `POST /auth/refresh`, stores the new pair, retries the original request once; on failure → logout.
  Remove `X-Tenant-ID` and `lib/tenant.ts`. Register success → "aguardando ativação" toast + redirect
  to `/login` (no `setAuth`).

**Rejected:** global `APP_INTERCEPTOR` for tenant (extra layer, decorator already global);
server-side refresh-token store for per-token reuse detection (new table + logic; `tokenVersion`
covers revocation — see Risks); Joi/zod for env (new dep for 3 vars); httpOnly cookies (PRD non-goal).

## Impact map
- Backend:
  - `common/decorators/tenant-id.decorator.ts` (rewrite) · delete `common/middleware/tenant.middleware.ts`,
    `common/interceptors/tenant.interceptor{,.spec}.ts` · `main.ts`, `app.module.ts`
  - `modules/auth/{auth.service,auth.module,auth.controller}.ts`, `strategies/jwt.strategy.ts`,
    `common/interfaces/{jwt-payload,acess-token}.interface.ts`
  - `modules/users/{users.service,users.controller}.ts`, `entities/user.entity.ts`
  - `modules/backoffice/backoffice.service.ts` (tv bump)
  - `modules/fiscal-documents/{fiscal-documents.controller,fiscal-documents.service}.ts`,
    `services/fiscal-transmission-mode.service.ts`, `dto/recover-stuck-emissions.dto.ts`
  - `modules/fiscal-config/fiscal-backoffice.controller.ts` (+3 routes; module must import/provide
    `FiscalDocumentsService` — check for circular import, use the existing export if present)
  - `migrations/<ts>-AddUserTokenVersion.ts`
  - `docker-compose.yml`, `.env*.example`
- Frontend: `lib/api.ts`, `lib/store.ts`, delete `lib/tenant.ts`, `hooks/use-auth.ts`,
  `hooks/use-backoffice-fiscal.ts`, new `lib/open-danfe.ts`, `app/(dashboard)/fiscal/page.tsx`,
  `components/sales/sale-details-dialog.tsx`, `components/backoffice/tenant-details-drawer.tsx`,
  register page (wherever `useRegister` is consumed), `types/index.ts`.
- Contract changes: `POST /auth/register` no longer returns tokens · refresh tokens no longer accepted as
  access tokens and vice versa · `x-tenant-id` ignored · `POST /fiscal/documents/transmission-mode`
  SUPERADMIN-only · `recovery/stuck-emissions` drops `transmissionMode` · +3 backoffice fiscal routes ·
  new env `JWT_REFRESH_SECRET`, `JWT_REFRESH_EXPIRATION`; `JWT_EXPIRATION` default → `15m`.
- Data: `users.tokenVersion int not null default 0`.
- Architecture note: tenant context = JWT only. Record in `docs/specs/security-hotfix-batch/` and fix
  the stale claims in the backend README/module docs that mention `X-Tenant-ID` (curator pass).

## Test strategy
- **Unit (jest, no DB)** — the primary proof; each task adds failing-first specs:
  `tenant-id.decorator`, `jwt.strategy`, `auth.service` (register/refresh/typ/tv), `users.service`
  (escalation rules + tv bump), `backoffice.service` (tv bump), `fiscal-transmission-mode.service`,
  `fiscal-documents.service` (DANFE escaping), env `validate` function.
- **e2e (needs Postgres)** — AC 9, 10, 11, 13, 20 end-to-end in a new `test/security.e2e-spec.ts`
  using real HTTP + DB. Docker is not running on this machine now; e2e runs at QA once the DB is up.
  Existing `modules.e2e-spec.ts` sends `X-Tenant-ID` (now ignored — should keep passing).
- **Frontend:** no test runner exists in `erp-frontend`. Proof = `tsc --noEmit` + `eslint` clean on
  touched files + a manual run checklist (login, idle >15 min then act, register, DANFE open, backoffice
  fiscal screens). Not adding a frontend test framework (out of scope).

## Task breakdown
| # | Task | Size | Owner | Acceptance test |
|---|---|---|---|---|
| 1 | Tenant from JWT: rewrite `@TenantId()` (throws 401 if no `user.tenantId`), delete middleware + interceptor + wiring; add 3 SUPERADMIN backoffice fiscal routes | sr | backend | decorator spec: returns `user.tenantId`, ignores `request.tenantId`/header, throws when no user; backoffice controller spec: routes call service with path tenantId; `tsc` clean; 35 existing tests still pass (minus deleted interceptor spec) → PRD AC 20, 22 (unit part) |
| 2 | Token model: migration `tokenVersion`; payload `typ`/`tv`; separate refresh secret/TTL; strategy checks (typ, user+tenant active, tv) + role from DB; refresh rotation w/ checks; register returns no tokens; tv bump in `UsersService.update` + `BackofficeService.updateTenantUser`; env `validate` + `.env*.example` | sr | backend | specs: access token rejected by refresh (AC 10); refresh token rejected by strategy (AC 11); TTLs from config (AC 12); tv mismatch → 401 after role/password/isActive change (AC 13); strategy returns DB role (AC 14); inactive user/tenant → 401 on strategy and login (AC 8, 9); register response has no tokens (AC 7); `validate` throws on missing/short secrets (AC 19) |
| 3 | Role escalation rules in `UsersService` create/update/remove with actor from `@CurrentUser()` | jr | backend | specs: SUPERADMIN role → 403 on create & update (AC 1); admin/manager/cashier/user allowed (AC 2); self role change → 403 (AC 3); editing/deleting a SUPERADMIN target → 403 |
| 4 | Transmission mode: `@Roles(SUPERADMIN)` on POST; MOCK refused in production; drop `transmissionMode` from recover DTO + service | jr | backend | specs: roles metadata on handler = [SUPERADMIN] (AC 4); `setMode(MOCK)` with `NODE_ENV=production` throws 400 (AC 5); DTO validation with `forbidNonWhitelisted` rejects `transmissionMode` (AC 6) |
| 5 | DANFE: escape all interpolated strings via existing `escapeXml` | jr | backend | spec: product `<img src=x onerror=alert(1)>` + legalName `<script>` appear as `&lt;…` in HTML (AC 16) |
| 6 | Compose secrets: `${VAR:?}` for JWT/refresh/encryption/DB password, drop literals; document in `.env.example` | jr | backend | `grep` of `docker-compose.yml` finds no literal secrets; `docker compose config` errors without the vars (AC 18) |
| 7 | Frontend: persist refresh token + single-flight refresh/retry; remove `X-Tenant-ID` + `lib/tenant.ts`; register → pending message + `/login`; backoffice fiscal hook → new routes, no `transmissionMode`; shared sandboxed `openDanfe` used by 3 call sites | sr | frontend | `tsc --noEmit` + `eslint` clean on touched files; grep finds no `X-Tenant-ID`/`document.write(html)`; manual checklist (AC 15, 17, 21) at QA |
| 8 | e2e `test/security.e2e-spec.ts` for AC 9, 10, 11, 13, 20 | sr | backend | spec passes against local Postgres |
| 9 | Verify: full jest, both typechecks, e2e, manual frontend checklist; docs update (curator: stale `X-Tenant-ID` mentions) | self | orchestrator + qa + curator | QA report `QA.md` with PASS/FAIL per AC 1–23 |

Order: 1 → 2 → 3 (3 builds on 2's tv bump in `UsersService.update`) → 4, 5, 6 (independent, small) →
7 (needs 1–4 contracts) → 8 → 9. Sequential on one branch to avoid conflicts in shared files.

## Risks / rollout
- **All sessions invalidated** on deploy (new payload/secret) — accepted (PRD decision 5).
- **Refresh rotation is not reuse-detecting:** a stolen refresh token stays valid until its 30-day expiry
  or the next `tokenVersion` bump (password/role/deactivate), even after the legit client rotated.
  `shortcut:` documented in code; upgrade = server-side refresh-token family store if needed.
- **Per-request cost:** strategy query adds a tenant join (same single query) — negligible.
- **Superadmin tenant check:** superadmin is exempt from tenant-active check (current login behaviour).
- **Backoffice fiscal module wiring:** `FiscalBackofficeController` needs `FiscalDocumentsService`;
  if `FiscalDocumentsModule` already imports `FiscalConfigModule`, put the new routes in a new
  controller inside `FiscalDocumentsModule` instead (same paths) to avoid a cycle.
- **e2e blocked until Postgres runs** (Docker daemon is currently down) — needed for task 8/9.
- **Frontend has no automated tests** — AC 15/17/21 verified manually; flagged in QA.
- Merge: single PR `fix/security-hotfix-batch` → `master` after Stakeholder sign-off.

## Resume point (2026-12-17)
- Tasks 1–7 built on `fix/security-hotfix-batch` (uncommitted), each reviewed by the orchestrator.
  Backend: jest 22 suites / 83 tests pass, `tsc` 0. Frontend: `tsc` 0, eslint at baseline (1 error / 5 warnings, pre-existing), `next build` OK (agent-reported).
- Orchestrator fixes during review: `findActiveAuthContext` missing `email` (refreshed tokens lost email) + regression test;
  added backoffice `documents/:documentId/xml/download` and `documents/:documentId/danfe` routes (gap found in Task 7 —
  superadmin per-tenant XML/DANFE also relied on `X-Tenant-ID`) + specs + frontend hook switch.
- Known limits: transmission-mode is global, so the per-tenant backoffice view shows the global value; frontend logs out on a
  refresh network error; DANFE "Imprimir" falls back to outer-window print (check multi-page clipping manually).
- Task 8 done: `test/security.e2e-spec.ts` (11 tests); all e2e 6 suites / 59 tests pass on local Postgres :5433
  (scheduler-db of another project holds :5432; compose override in scratchpad). `tokenVersion` migration applied to local `erp_saas`
  (pre-migration dump in session scratchpad). `.env` updated with JWT_REFRESH_SECRET / POSTGRES_PASSWORD / JWT_EXPIRATION=15m.
- Task 9: QA.md → conditional GO; AC 8 test added after QA (85 unit tests).
- Runtime browser verification done (see QA.md) — **Next: Stakeholder sign-off** (accept AC 22 deviation), then commit + PR.

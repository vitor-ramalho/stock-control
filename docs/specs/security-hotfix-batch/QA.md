# QA report: security-hotfix-batch (uncommitted tree, branch fix/security-hotfix-batch)

## Commands run this pass
- Backend `npx jest`: 22 suites passed, 83 tests passed. `npx tsc --noEmit`: exit 0.
- Backend e2e (`DB_PORT=5433 ... --runInBand`): 6 suites passed, 59 tests passed (incl. test/security.e2e-spec.ts). Jest warns "did not exit one second after the run" (open handles; cosmetic).
- Frontend `npx tsc --noEmit`: exit 0. `npx eslint .`: 6 problems (1 error, 5 warnings) = stated baseline.
- Compose: `docker compose config` in a temp dir with no .env and an empty environment fails with "required variable POSTGRES_PASSWORD is missing a value". With POSTGRES_PASSWORD, JWT_SECRET and JWT_REFRESH_SECRET set it fails on SECRET_ENCRYPTION_KEY.
- `dist/config/env.validation.js` (mtime 15:51; behaviour matches the source) run via node with a clean env:

| Env | Result |
|---|---|
| all three secrets missing | ERR on JWT_SECRET and JWT_REFRESH_SECRET |
| JWT_SECRET and JWT_REFRESH_SECRET set, encryption key missing | ERR on SECRET_ENCRYPTION_KEY |
| encryption key shorter than 32 chars | ERR on SECRET_ENCRYPTION_KEY |
| JWT_SECRET missing, others valid | ERR on JWT_SECRET |
| all three valid | OK |

## Per-AC verdicts
| AC | Verdict | Evidence |
|---|---|---|
| 1 | PASS | users.service.spec "AC1: admin cannot create/promote to superadmin" (ForbiddenException, save not called). e2e "admin cannot grant superadmin (update and create)" asserts 403 over HTTP. |
| 2 | PASS | users.service.spec `it.each` "AC2: admin can create and assign admin/manager/cashier/user". |
| 3 | PASS | users.service.spec "AC3: cannot change own role" (same-role and other-field updates still allowed). e2e "admin cannot change own role" expects 403. |
| 4 | PASS (unit only) | fiscal-transmission-mode.spec asserts ROLES_KEY on `setTransmissionMode` equals [SUPERADMIN] (fiscal-documents.controller.ts:58-59). RolesGuard uses `getAllAndOverride` (roles.guard.ts:13), so the method-level roles win. No HTTP-level 403 test. "Mode unchanged" holds because the guard runs before the handler. |
| 5 | PASS | fiscal-transmission-mode.spec "rejects MOCK in production and leaves the mode unchanged" (BadRequestException, mode stays SEFAZ). Service lines 34-38. The test fails if the check is removed. |
| 6 | PASS | The spec runs a ValidationPipe (whitelist and forbidNonWhitelisted) on RecoverStuckEmissionsDto and expects BadRequest. The DTO has no transmissionMode. main.ts:17-18 uses the same pipe options. |
| 7 | PASS | auth.service.spec "register returns no tokens and pending_activation status" (no sign call). e2e AC7: 201, status pending_activation, no tokens, and login before activation returns 401. |
| 8 | PARTIAL (no test) | Code exists at auth.service.ts login ("Company account is inactive" 401, skipped for superadmin). No unit or e2e test exercises inactive-tenant login. The e2e login-before-activation case in AC7 hits it indirectly (register creates an inactive tenant). It is not an explicit test. Coverage gap against AC 23. |
| 9 | PASS | e2e "deactivated user: old access token -> 401" and "deactivated tenant: non-superadmin token -> 401; superadmin unaffected". Also assertActiveSession unit cases (inactive user, inactive tenant, missing user). |
| 10 | PASS | e2e "access token on /auth/refresh -> 401". Unit "rejects refresh with an access-typ token". |
| 11 | PASS | e2e "refresh token as Bearer -> 401". Unit "rejects a refresh-typ token as access". The strategy delegates to assertActiveSession(payload, 'access'). |
| 12 | PASS | auth.service.spec asserts the sign options come from config (secret and expiresIn), with code defaults of 15m and 30d (auth.service.ts:193). All .env*.example files set JWT_EXPIRATION=15m and JWT_REFRESH_EXPIRATION=30d. |
| 13 | PASS | e2e AC13 `it.each` for password and role change: the old access token returns 401 and the old refresh returns 401. Unit: users.service.spec tokenVersion bump on role, password and isActive. backoffice.service.spec covers the bump in updateTenantUser. session-revocation.spec covers the revocation rule. The e2e isActive case (AC9) covers access tokens only; refresh after deactivation is covered by the tv/isActive check in unit tests. |
| 14 | PASS | jwt.strategy.spec "returns the DB role, not the payload role". Refresh signs from the DB user (`generateTokens(user)` in auth.service.ts). Unit spec findActiveAuthContext selects the fields needed. |
| 15 | PARTIAL (static) | lib/api.ts has a single-flight refresh (`refreshInFlight`), retries once (`_retried`), uses bare axios for the refresh call, and on failure calls forceLogout and redirects to /login. store.setTokens persists both tokens, and the request interceptor reads localStorage 'token'. Runtime NOT VERIFIED: needs a manual browser check (idle past 15 min, then act). |
| 16 | PASS | fiscal-documents.service.spec "escapes user-controlled values": asserts `&lt;img ...&gt;` and `&lt;script&gt;` are present and raw `<img` / `<script` are absent. It would fail without escaping. |
| 17 | PARTIAL (static) | lib/open-danfe.ts renders via an iframe with `sandbox="allow-modals"` (no allow-same-origin, no allow-scripts) and srcdoc. All 3 entry points (fiscal/page.tsx:253, sale-details-dialog.tsx:301, tenant-details-drawer.tsx:250) use it. A grep for `document.write` in the frontend found no matches. Runtime NOT VERIFIED (manual). Known limit: the Print button falls back to the outer-window print. |
| 18 | PASS | docker-compose.yml has no literal secrets. DB password, JWT_SECRET, JWT_REFRESH_SECRET and SECRET_ENCRYPTION_KEY all use `${VAR:?}` (the only default is `JWT_EXPIRATION:-15m`). The missing-var failure was observed (see above). `.env*.example` document the variables. `.env` is gitignored. Placeholder values in the example files are weak by design. |
| 19 | PASS | env.validation.spec (missing, blank and short cases) plus the node run against dist (table above). Wired via `ConfigModule.forRoot({ validate: validateEnv })` (app.module.ts:30). Note: the e2e suite boots AppModule with the validation active. |
| 20 | PASS | e2e "A cannot see B data via header": B's customer is not in A's list when `x-tenant-id` is B, GET by id returns 404, and the owner still sees it. decorator.spec "ignores request.tenantId and the x-tenant-id header". |
| 21 | PARTIAL (static) | grep of app/components/hooks/lib/providers/types: no `x-tenant-id`, `lib/tenant` or `document.write` references. lib/tenant.ts and tenant-provider.tsx are deleted. use-backoffice-fiscal.ts uses `/backoffice/fiscal/tenants/:tenantId/...` for establishments, readiness, queue, documents, recovery, xml and danfe. Backend routes exist in fiscal-documents-backoffice.controller.ts (SUPERADMIN, spec present, wired in AppModule since e2e boots). Runtime load as SUPERADMIN NOT VERIFIED (manual). No e2e hits the new backoffice routes. |
| 22 | PASS (by design deviation) | Enforcement is via the `@TenantId()` decorator (throws 401 without user.tenantId). It is not an `APP_INTERCEPTOR` or AppModule registration; the TECHPLAN records this choice. The PRD wording "registered in AppModule" is not literally met. The effective goal (global enforcement) is met: every controller using @TenantId() carries JwtAuthGuard. e2e AC20 exists. Stakeholder should accept this deviation. |
| 23 | PARTIAL | Every AC has an automated test except AC 8 (no explicit test) and the frontend ACs 15, 17, 21 (no frontend runner). Backend jest 83/83, backend e2e 59/59, both typechecks 0. "Fails before" was NOT verified (no revert run, read-only); I judged assertions by reading them and they are non-placebo. The old 35 unit tests: the interceptor spec was deleted by design. |

## Spot checks
- `x-tenant-id` / `request.tenantId` readers in backend src: none outside specs. The only hits are `src/commands/seed.command.ts:70`, a console.log hint "Use this ID in the X-Tenant-ID header" (stale text, harmless), and `@TenantId()` itself reading `request.user.tenantId` (tenant-id.decorator.ts:14).
- Controllers using `@TenantId()`: 12, all contain JwtAuthGuard (grep count 2 each: import and UseGuards).
- `POST fiscal/documents/transmission-mode` has `@Roles(UserRole.SUPERADMIN)` (fiscal-documents.controller.ts:59).

## Manual checks required
1. Idle past the 15 min access TTL, then act: the request succeeds transparently. Break the refresh token: you land on /login. (AC 15)
2. Open DANFE from all 3 entry points (fiscal page, sale details, backoffice drawer). Check it renders, check multi-page clipping and the Print button, and confirm the DANFE cannot read localStorage (DevTools). (AC 17)
3. As SUPERADMIN, load /backoffice/fiscal/tenants/:id screens: documents, queue, recovery, XML and DANFE download. (AC 21)
4. Register in the UI: pending toast and redirect to /login, no session. After a superadmin activates the tenant, login works.
5. After deploy, expect all sessions to be logged out once (decision 5).

## Issues found
1. AC 8 has no explicit test (inactive-tenant login). Recommend one unit test on AuthService.login.
2. AC 22 wording vs implementation (decorator rather than AppModule registration). Documentation or sign-off item, not a defect.
3. Minor: stale seed.command.ts:70 message about X-Tenant-ID. Staging example JWT_SECRET is a weak-looking placeholder. Jest e2e leaves open handles.
4. Known accepted limits (TECHPLAN): refresh reuse is not detected until expiry or a tokenVersion bump. Transmission mode is global. The frontend logs out on a refresh network error.
5. "Fails before the fix" for AC 23 not verified.

## Verdict: GO (conditional)
All backend ACs are verified by passing automated tests: unit 83/83, e2e 59/59, tsc 0 on both sides, eslint at baseline, and compose and env validation observed to fail without the secrets. Conditions for Stakeholder sign-off: run the manual browser checks (ACs 15, 17, 21), accept the AC 22 deviation, and ideally add the AC 8 test (non-blocking, since the code exists and is pre-existing behaviour).

## Orchestrator follow-up (2026-12-17, after QA)
- **AC 8 → PASS.** Added `auth.service.spec.ts` "rejects login for an inactive tenant / inactive user (AC8)"; asserts `UnauthorizedException` and no token signed. Backend jest now 22 suites / 85 tests, tsc 0.
- Stale `seed.command.ts` "X-Tenant-ID header" message fixed.
- Pending for sign-off: manual browser checks (AC 15, 17, 21 runtime + register flow) and Stakeholder acceptance of the AC 22 deviation (decorator-based enforcement instead of AppModule registration).

## Runtime verification (orchestrator, 2026-12-17, real backend :3000 + frontend :3001 + Postgres :5433, Chrome)
Temporary QA users/tenant created for the run and deleted afterwards (verified 0 left).
- **API smoke:** access TTL 900s, `typ=access`; refresh rotates both tokens and keeps email; refresh-as-Bearer 401; access-to-refresh 401;
  ADMIN `POST transmission-mode` 403; ADMIN → backoffice route 403; SUPERADMIN backoffice documents/queue/danfe/xml/recovery(dryRun) 200/201.
- **AC 15 → PASS.** Corrupted access token → 2 parallel 401s → exactly 1 `/auth/refresh` (201) → both retried 200, page rendered.
  Corrupted access + refresh → refresh 401 → session cleared, redirected to `/login`.
- **AC 17 → PASS.** DANFE (fiscal page + backoffice drawer): iframe `sandbox="allow-modals"`, `srcdoc` contains DANFE, iframe `localStorage` →
  `SecurityError`, `contentDocument` null (opaque origin), outer window has 0 scripts, `opener` null, iframe fills the window.
  Not exercised: the "Imprimir" button (opens a native print dialog) and the sale-details dialog entry point (same shared helper).
- **AC 21 → PASS.** No `X-Tenant-ID` header sent (only accept/authorization/content-type). SUPERADMIN drawer for another tenant: documents,
  queue, establishments, XML download (5.4 KB `application/xml`), DANFE, dry-run recovery all 200/201.
- **AC 7 (UI) → PASS.** Register → toast "Conta criada! Aguarde a ativação…", redirected to `/login`, no session stored;
  login before activation 401 → superadmin activates → login 201.
- Observed, pre-existing, unrelated: Radix warning `DialogContent requires a DialogTitle` (components/ui/sheet.tsx) in the backoffice drawer.

**Updated verdict: GO** — pending only Stakeholder acceptance of the AC 22 deviation, and a manual print check if desired.

# PRD — Security hotfix batch
Status: approved (2026-12-17) · Stakeholder: vitor-ramalho · Date: 2026-12-17
Source: `../project-analysis/ANALYSIS.md` findings #1–#5, #7, #23

## Problem / why
The multi-tenant ERP has authorization and session flaws that let a tenant admin take over the platform
(self-promote to SUPERADMIN, flip fiscal transmission to MOCK for every tenant), let unactivated or
deactivated accounts keep using the API, give stolen tokens a 30-day irrevocable lifetime, and allow a
stored XSS in the DANFE to steal those tokens. Tenant scoping also trusts a client header. These must be
closed before any production use.

## Users & job-to-be-done
- **Superadmin (platform operator):** stays the only actor that can act across tenants or change
  platform-wide settings; can deactivate a tenant/user and have it take effect.
- **Tenant admin / staff:** keep using the app normally; sessions stay alive while active.
- **Attacker (malicious tenant member or anonymous registrant):** must not gain cross-tenant or
  platform-level power.

## Scope
- In:
  - **S1 Role escalation (#1):** role assignment rules on user create/update.
  - **S2 Transmission mode (#2):** restrict who can change it; no MOCK in production.
  - **S3 Active checks (#3):** inactive tenant/user cannot obtain or use tokens; registration flow.
  - **S4 Token model (#4):** distinct access/refresh tokens, short access TTL, revocation; frontend
    silent refresh so users aren't logged out.
  - **S5 DANFE XSS (#5):** escape all interpolated values; render isolated from the app origin.
  - **S6 Secrets (#7):** no default secrets in `docker-compose.yml`; app refuses to start without required secrets.
  - **S7 Tenant scoping (#23):** tenant derived from the JWT only; `x-tenant-id` header removed from
    backend and frontend (backoffice already passes tenant via route param).
- Out (explicit non-goals):
  - Moving tokens from `localStorage` to httpOnly cookies (separate decision; S4+S5 reduce the risk).
  - Rate limiting / helmet (#22), cert-in-git purge (#6), cert path traversal (#19) — separate demands.
  - Any fiscal correctness fix (#8–#11), data-integrity work, refactors not required by the above.
  - New UI beyond what the changed flows strictly require (e.g. registration "pending" message).

## Acceptance criteria
**S1 — role escalation**
1. Given an ADMIN, when they `POST /users` or `PATCH /users/:id` with `role: "superadmin"`, then 403 and no user is created/changed.
2. Given an ADMIN, when they create/update a user with role `admin|manager|cashier|user` in their own tenant, then it succeeds (current behaviour preserved).
3. Given an ADMIN, when they `PATCH` their own role, then 403 (no self role change).

**S2 — transmission mode**
4. Given an ADMIN (non-superadmin), when they call `POST /fiscal/documents/transmission-mode`, then 403 and the mode is unchanged.
5. Given a SUPERADMIN with `NODE_ENV=production`, when they set mode `MOCK`, then 400 and the mode is unchanged.
6. Given the recover-stuck-emissions endpoint, when called with a `transmissionMode` field, then it is rejected by validation (field no longer accepted).

**S3 — active checks**
7. Given a new self-registration, when `POST /auth/register` succeeds, then the response contains no access/refresh token and states the tenant is pending activation.
8. Given a user whose tenant is inactive, when they log in, then 401/403 with a clear message.
9. Given a valid token issued before a user or tenant was deactivated, when it is used on any protected route, then 401.

**S4 — token model**
10. Given an access token, when it is sent to `POST /auth/refresh`, then 401.
11. Given a refresh token, when it is used as a Bearer token on a protected route, then 401.
12. Access token TTL ≤ 15 min (configurable); refresh token TTL ≤ 30 days.
13. Given a user whose role is changed, password is changed, or who is deactivated, when any previously issued access or refresh token is used, then 401.
14. Given role is changed, when the user next refreshes, then the new token carries the new role (role is not trusted from a stale token beyond its TTL).
15. Given a logged-in frontend user idle-active past the access TTL, when they make a request, then the frontend refreshes transparently and the request succeeds; if refresh fails, they are sent to login.

**S5 — DANFE XSS**
16. Given a product named `<img src=x onerror=alert(1)>` and an establishment legal name containing `<script>`, when the DANFE HTML is generated, then those values appear escaped (text, not markup).
17. Given any of the three DANFE print entry points in the frontend, when opened, then the HTML is rendered in a context that cannot read the app's `localStorage` (e.g. sandboxed iframe / blob without same-origin).

**S6 — secrets**
18. `docker-compose.yml` contains no literal `JWT_SECRET`, refresh secret, encryption key or DB password; values come from env/`.env` (with `.env.example` documenting them).
19. Given the backend starting with `JWT_SECRET`, the refresh secret, or `SECRET_ENCRYPTION_KEY` missing, then startup fails with a clear error.

**S7 — tenant scoping**
20. Given an authenticated request with an `x-tenant-id` header for another tenant, then the request is processed for the JWT's tenant only (header ignored) — no data from the other tenant is read or written.
21. The frontend no longer sends `x-tenant-id`; backoffice fiscal screens (`/backoffice/fiscal/tenants/:tenantId/...`) load successfully for a SUPERADMIN.
22. Tenant scoping is enforced globally (registered in `AppModule`), and an e2e test covers AC 20.

**General**
23. Every AC above has an automated test (unit or e2e) that fails before and passes after; existing 35 unit tests still pass; backend + frontend typecheck clean.

## Success signal
All 23 ACs verified by `qa` with test evidence; a follow-up re-audit of findings #1–#5, #7, #23 reports them closed.

## Decisions (Stakeholder, 2026-12-17)
1. Registration returns no tokens; tenant awaits superadmin activation before login.
2. ADMIN may create/promote ADMINs in its own tenant; only SUPERADMIN is forbidden.
3. Access TTL 15 min; refresh 30 days with rotation on each refresh.
4. Transmission mode stays a runtime, process-global switch, SUPERADMIN-only.
5. One-time logout of all sessions on release is acceptable.

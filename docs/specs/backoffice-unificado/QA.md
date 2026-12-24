# QA — API interna de admin (Caixa), 2026-12-24

Comandos (em `erp-backend/`, env de dev apontando para `erp_admin_dev` em `localhost:55432`):
- `npx jest` → 49 suítes, 280 testes, todos PASS (inclui 22 novos: guard + mapeamento).
- `npx jest --config ./test/jest-e2e.json --runInBand --forceExit` → 17 suítes, 231 testes, PASS (19 novos em `internal-admin.e2e-spec.ts`).
- `npx tsc --noEmit` OK; `npx eslint src/modules/internal-admin …` limpo (os `test/*.e2e-spec.ts` já tinham erros de lint antes; o novo segue o mesmo padrão).
- `caddy:2-alpine caddy validate` → "Valid configuration"; `docker compose config --quiet` OK.
- API local na 4110 exercitada com curl (token não impresso).

| AC | Resultado | Evidência |
|---|---|---|
| AC1 503 sem token | PASS | unit (undefined, '', espaços, curto); curl na 4110 com env vazia → `INTERNAL_API_DISABLED` |
| AC2 401 timing-safe | PASS | unit (sem header, sem Bearer, errado mesmo tamanho, tamanho diferente, vazio); e2e; sha256 + `timingSafeEqual` |
| AC3 actor | PASS | unit (ausente, não e-mail, >254); e2e 400 `ADMIN_ACTOR_REQUIRED` |
| AC4 fora do JWT/tenant/assinatura | PASS | e2e: suspend em empresa com assinatura `cancelado` → 200; `/backoffice/tenants` com token interno → 401 |
| AC5 health/stats | PASS | e2e + curl |
| AC6 lista | PASS | e2e: status mapeado, filtro, busca por e-mail e CNPJ com máscara, paginação 2+1 de 3, `pageSize=101` → 400 |
| AC7 detalhe/404 | PASS | e2e: users + extra; `TENANT_NOT_FOUND`; id malformado → 400 |
| AC8 transições | PASS | e2e: approve inicia trial; 409 em 3 casos; suspend sem motivo/vazio/501 → 400; reactivate |
| AC9 extensões | PASS | e2e: modules (set + 409 de dependência + 400 módulo desconhecido), subscription get/put, plans, integration-keys sem campo de chave, users, audit, nfse-readiness, fiscal. Não exercitados no e2e: `PATCH users/:userId(/status)`, `POST/PATCH/DELETE plans` (delegação direta, mesmo DTO das rotas antigas) |
| AC10 actor na auditoria | PASS | e2e: `actorUserId` = uuid zero, `actorEmail` = admin; payload com `reason`; `actorName` cai no e-mail |
| AC11 formato de erro | PASS | e2e + curl |
| AC12 deploy | PASS (só arquivos) | caddy validate + teste funcional local: `/internal/*`, `/INTERNAL/*`, `/%69nternal/*`, `/api/internal/*` → 404 nas duas APIs; admin com `X-Frame-Options DENY` e `frame-ancestors 'none'` |

## Propostas de mudança de contrato
1. `POST /tenants/:id/approve` aceita corpo **opcional** `{ planId?: uuid, trialDays?: 1..90 }` (o mesmo da ativação do backoffice antigo). Sem corpo, usa o plano atual (Essencial do cadastro). Sem plano algum → 400 `PLAN_REQUIRED`. Aditivo: o admin pode mandar `{}`.
2. Códigos extras: 400 `ADMIN_ACTOR_REQUIRED`, `PLAN_REQUIRED`, `UNKNOWN_MODULE`, `BAD_REQUEST`; 401 `UNAUTHORIZED`; 500 `INTERNAL_ERROR`. Erros delegados mantêm o status do serviço com código genérico por status (`NOT_FOUND`, `CONFLICT`).
3. `TenantDetail.extra` do Caixa: `subscriptionStatus`, `accessState`, `trialEndsAt`.
4. `GET /health` → `version` vem de `APP_VERSION` (compose: `${IMAGE_TAG}`), `dev` localmente.

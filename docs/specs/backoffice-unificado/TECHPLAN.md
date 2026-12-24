# TECHPLAN — API interna de admin (Caixa)

## Abordagem
Módulo novo `erp-backend/src/modules/internal-admin` com um controller fino que delega:
- status/lista/detalhe: `InternalAdminService` (SQL próprio, porque nenhuma query existente filtra por status
  nem busca por CNPJ/e-mail); transições delegam a `BackofficeService.updateTenantStatus`;
- extensões: `SubscriptionService`, `EntitlementsService`, `BackofficeService` (users), `IntegrationKeysService`,
  `NfseService`, `BackofficeAuditService`, `FiscalDocumentsService`, `PlansService` (agora exportado).

Guards globais: o projeto **não tem** guard global (o `JwtAuthGuard` é por controller e ignora `@Public`).
O único interceptor global relevante, `SubscriptionAccessInterceptor`, só age com `req.user.tenantId`, que
aqui nunca existe. Então o controller interno usa só `InternalTokenGuard`, sem `@Public` (seria no-op).

Prefixo: `main.ts` exclui `internal/admin/v1/{*path}` do prefixo global `api`, para casar com o contrato
(`http://caixa-api:3000/internal/admin/v1`).

Actor: o `actorUserId` da auditoria é uuid não nulo e flui pelos serviços, então as escritas via admin usam
`SOFTV_ADMIN_ACTOR_ID` (uuid zero) e o e-mail vai numa coluna nova `actorEmail` (migração
`1769100000000-AuditActorEmail`), preenchida por `BackofficeAuditService.record` a partir de um
`AsyncLocalStorage` que o `AdminActorInterceptor` abre por request. Nenhuma assinatura de serviço mudou.
`BackofficeService.updateTenantStatus` ganhou `reason?` opcional (só entra no payload da auditoria).

## Arquivos
- novos: `internal-admin/{internal-token.guard,admin-actor.interceptor,internal-admin-error.filter,internal-admin.controller,internal-admin.service,internal-admin.module,tenant-status}.ts`, `dto/internal-admin.dto.ts`, `entitlements/admin-actor-context.ts`, migração `1769100000000-AuditActorEmail.ts`, `test/internal-admin.e2e-spec.ts`;
- alterados: `app.module.ts`, `main.ts`, `backoffice.service.ts` (reason), `backoffice-audit.service.ts` e entidade (actorEmail), `entitlements.module.ts` (exporta `PlansService`);
- deploy: `deploy/docker-compose.prod.yml`, `deploy/Caddyfile`, `deploy/.env.example`, `erp-backend/.env.example`.

## Testes
- unit: guard (header, token errado, tamanho diferente, env vazia/curta → 503, actor), mapeamento de status;
- e2e (`erp_admin_dev`): list, filtro, busca, paginação, detail, 404, approve, suspend sem motivo, 409, modules, subscription, plans, integration-keys mascaradas, users, audit com actor, nfse/fiscal.

## Tarefas
1. mapeamento + spec · 2. guard + spec · 3. actor/auditoria + migração · 4. service/controller/filter · 5. e2e · 6. deploy · 7. validação local na 4110.

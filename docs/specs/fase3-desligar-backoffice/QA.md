# QA — Fase 3 (Caixa), 2026-12-24

Banco `erp_admin_dev` (:55432), env do scratchpad `caixa-admin-dev.env`.

| # | Critério | Resultado | Evidência |
|---|---|---|---|
| 1 | XML v1.2 | PASS | e2e `fiscal v1.2 › xml` (headers, corpo, 404 para outro tenant, uuid inexistente e id malformado) |
| 2 | DANFE v1.2 | PASS | e2e `fiscal v1.2 › danfe` (text/html, número do documento, 404 cross-tenant) |
| 3 | Emissões travadas | PASS | e2e `stuck emissions`: dryRun, limit inválido 400, recupera, history com `createdByUserId` null, auditoria com `actorEmail` |
| 4 | `/backoffice/**` dá 404 | PASS | e2e entitlements, planos, fiscal-config, internal-admin |
| 5 | Telas e sidebar removidas | PASS | `npm run build` sem a rota `/backoffice`; frame 404 no GIF; sidebar sem o item (checado no Playwright) |
| 6 | Aviso para superadmin | PASS | GIF `softv-admin/docs/gifs/caixa-backoffice-antigo-aviso.gif` (desktop e 390 px) |
| 7 | Login normal | PASS | o mesmo GIF: o usuário admin cai em `/dashboard`, sem aviso |
| 8 | Suítes | PASS | jest 48 suítes/274 testes; e2e 17/235; `tsc --noEmit` ok; front `tsc` + `build` ok |

## Propostas de mudança de contrato
- Os erros delegados no formato do contrato perdem os campos extras das rotas antigas, como `missing` em `PLAN_DEPENDENCY_MISSING` e `tenants` em `PLAN_IN_USE`. A `message` em pt-BR traz a mesma informação. Se o admin precisar dos campos, isso é uma emenda.
- As rotas antigas `backoffice/fiscal/tenants/:id/establishments[/:id/readiness|audit]` saíram sem equivalente interno. O contrato não as lista. O `FiscalConfigService` continua lá.

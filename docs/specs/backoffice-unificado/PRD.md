# PRD — Backoffice unificado: lado Caixa (API interna de admin)

Gate: o contrato aprovado `softv-admin/docs/specs/backoffice-unificado/CONTRACT.md` (v1, 2026-12-24).

## Problema
O backoffice da softV vai virar um serviço próprio (`softv-admin`). O Caixa continua dono dos seus dados
e precisa expor uma API interna de admin, consumida só por esse serviço pela rede Docker `edge`.

## Usuário
Um admin da softV operando o `softv-admin`. O Caixa nunca vê o usuário diretamente: recebe o token de
serviço e o e-mail do admin (`X-Admin-Actor`).

## Mapeamento de status (Caixa → contrato)
| Caixa | `TenantStatus` |
|---|---|
| `tenants.isActive = true` | `active` |
| `isActive = false` e sem assinatura, ou assinatura `trial` com `trialEndsAt` nulo (o estado do cadastro público, `startOnEssencial`) | `pending` |
| `isActive = false` com qualquer outra assinatura (trial já iniciado, `ativo`, `inadimplente`, `cancelado`) | `suspended` |

Fonte única: `erp-backend/src/modules/internal-admin/tenant-status.ts` (função TS + gêmeo SQL para filtro e contagem).
Por isso `approve` sempre inicia o trial (com o plano informado ou o atual da empresa). Limitação conhecida:
uma empresa ativada pelo `/backoffice` antigo **sem plano** e depois desativada volta a ler como `pending`.

## Critérios de aceite
- AC1: sem `ADMIN_INTERNAL_TOKEN` (ou vazio/curto), toda rota interna responde 503 `INTERNAL_API_DISABLED`.
- AC2: token ausente ou errado (qualquer tamanho) → 401, com comparação timing-safe.
- AC3: sem `X-Admin-Actor` válido (e-mail) → 400 `ADMIN_ACTOR_REQUIRED`.
- AC4: as rotas em `/internal/admin/v1` não passam pelo JWT, guard de papel nem pelo `SubscriptionAccessInterceptor` (mutação funciona em empresa com assinatura `cancelado`); `/backoffice` continua exigindo JWT.
- AC5: `GET /health` e `GET /stats` no formato do contrato.
- AC6: `GET /tenants` com `status`, `q` (nome, slug, e-mail de usuário e CNPJ), `page`, `pageSize` ≤ 100 → `{ items: TenantSummary[], total }`.
- AC7: `GET /tenants/:id` → `TenantDetail`; 404 `TENANT_NOT_FOUND`; id malformado → 400.
- AC8: `approve` (pending→active, inicia o trial), `suspend` (active→suspended, `reason` obrigatório até 500), `reactivate` (suspended→active); transição inválida → 409 `INVALID_TRANSITION`.
- AC9: extensões do Caixa delegam aos serviços existentes, com os mesmos corpos e respostas: subscription, modules, users, integration-keys (mascaradas), nfse-readiness, audit, fiscal/documents, fiscal/queue/pending, plans.
- AC10: toda mutação grava o e-mail do admin na auditoria existente (`backoffice_audit_log.actorEmail`), e o motivo da suspensão no payload.
- AC11: erros no formato `{ error: { code, message } }`.
- AC12: deploy: API na rede `edge` com alias `caixa-api`; env `ADMIN_INTERNAL_TOKEN`; Caddy com `{$ADMIN_DOMAIN}` e `/internal/*` + `/api/internal/*` com 404 nos domínios públicos das duas APIs.

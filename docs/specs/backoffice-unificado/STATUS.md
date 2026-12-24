# STATUS — backoffice-unificado (lado Caixa)

Branch `feat/admin-interno` (worktree `stock-control-admin`), sem push. Implementado e validado; ver QA.md.

Retomada:
- Subir a API de dev na 4110 contra `erp_admin_dev`: ver o comando no relatório do agente (usa
  `<scratchpad>/caixa-admin-dev.env` + `CAIXA_ADMIN_TOKEN` de `<scratchpad>/admin-dev-tokens.env`, `node dist/main` após `npm run build`).
- Dados de demo em `erp_admin_dev`: seed + `seed:planos` + 3 cadastros públicos (2 pending, "Ótica Visão" suspensa com motivo).
- Deploy (fase futura): definir `ADMIN_INTERNAL_TOKEN` em `deploy/.env` e `ADMIN_DOMAIN`; Caddyfile e compose sobem juntos
  (o Caddy passa a usar `caixa-api:3000`, alias que só existe depois do compose novo). Rodar a migração `AuditActorEmail`.
- Pendências: nenhuma no escopo. Fase 3 (desligar `/backoffice`) fora do escopo.

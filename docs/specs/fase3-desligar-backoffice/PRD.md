# PRD — Fase 3: desligar o backoffice antigo do Caixa

Aprovado pelo orquestrador (brief da fase 3, parte B, e Emenda v1.2 do CONTRACT.md do softv-admin, 2026-12-24).

## Problema
O backoffice agora fica no softv-admin (admin.softv.cloud). As rotas `/backoffice/**` e as telas `/backoffice` do Caixa duplicam essa função e são superfície de ataque extra. Faltavam três rotas fiscais na API interna para o backoffice antigo poder sair.

## Critérios de aceite
1. `GET /internal/admin/v1/tenants/:id/fiscal/documents/:documentId/xml` devolve o XML autorizado com `Content-Type: application/xml` e `Content-Disposition: attachment`. Responde 404 se o documento não existir, não for do tenant ou tiver id malformado.
2. `GET .../documents/:documentId/danfe` devolve o DANFE em HTML, como a rota antiga.
3. `POST .../fiscal/recovery/stuck-emissions` usa o mesmo body (`dryRun`, `limit`) e a mesma resposta da rota antiga. Sem `dryRun`, a execução fica gravada na auditoria com o e-mail do admin.
4. `/backoffice/**` (tenants, plans, fiscal) responde 404.
5. O front não tem mais as telas `/backoffice` nem o item "Backoffice" na sidebar.
6. Um superadmin que entra no app vê "O backoffice agora fica em admin.softv.cloud", com link e botão Sair, em qualquer tela do painel.
7. O login de quem não é superadmin continua igual.
8. jest, tsc, e2e completo e build do front passam.

## Mapeamento de status
Sem mudança: o da fase 1 (`docs/specs/backoffice-unificado/PRD.md`).

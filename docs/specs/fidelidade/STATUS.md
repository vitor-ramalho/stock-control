# STATUS — fidelidade (Cartão Fidelidade Digital, lado Caixa)

Branch `feat/fidelidade` (worktree `stock-control-fidelidade`), sem push. Etapas 1–8 + emenda v1.3 feitas;
delta v1.3 aprovado pelo Ômega (inclusive `origin` qr/web no summary e QR/PDF sem logo na v1).
Ponta a ponta do Davi (softv-admin → Caixa) passou nos 7 passos em 30/12/2026.

Retomada:
- Caixa dev: API `:3110` (`/api`, `/internal/admin/v1`), front `:3111`, banco `erp_fidelidade_dev` (Postgres `:55432`).
  O `ADMIN_INTERNAL_TOKEN` de dev fica fora do `.env`, num arquivo do scratchpad (mode 600) carregado ao subir a API.
- e2e roda em banco próprio: `DB_DATABASE_E2E=erp_fidelidade_e2e` no `.env` local (ver README, variáveis).
- **Não rodar o seed** enquanto Iara/Davi testam: ele recria os tenants e mata a chave de integração entregue.
- Smoke Google (Demo Mode) feito: LoyaltyClass criada; o logo da classe ainda é a imagem de exemplo do Google.

Pendências:
- Remover do `erp_fidelidade_dev`, por SQL, os tenants de teste `fid-a-*`, `fid-b-*`, `fid-p-*` (sobras de
  execuções de e2e abortadas) **depois que a Iara terminar** — o Ômega avisa.
- Ok do UI-CONTRACT §4–5 (estados da leitura e do resgate).

Conhecido, sem ação:
- Rota inexistente em `/internal/admin/v1` responde o 404 padrão do Nest
  (`{"message":"Cannot GET …","error":"Not Found","statusCode":404}`), sem o envelope `{ error: { code, message } }`.
  O admin já trata; o filtro `InternalAdminErrorFilter` só cobre as rotas do controller. Não mexer (Ômega, 30/12/2026).
- e2e intermitentes fora do módulo: `planos` AC13 (401 no login) e `cobranca` AC13 (regenerar token) falharam
  uma vez cada na suíte completa e passaram isoladas e na reexecução. Causa não investigada.

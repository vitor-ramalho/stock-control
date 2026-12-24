# TECHPLAN — Fase 3 (Caixa)

## Abordagem
- As três rotas v1.2 ficam no `InternalAdminController` e delegam ao `FiscalDocumentsService`: `getAuthorizedXmlDownload`, `getDanfeHtml` e `recoverStuckEmissions`.
  - O `documentId` malformado vira 404, pelo `ParseUUIDPipe` com `exceptionFactory`.
  - `recoverStuckEmissions` passa a aceitar `userId: string | null`. O admin não é usuário do Caixa, e `fiscal_state_history.createdByUserId` tem FK nullable para `users`. O e-mail do admin vai para o `BackofficeAuditService`, na ação `fiscal.recover_stuck_emissions`.
- São removidos `BackofficeController`, `PlansController`, `FiscalDocumentsBackofficeController` e `FiscalBackofficeController`, e o registro deles nos módulos. Services, DTOs e módulos ficam (o `internal-admin` importa o `BackofficeModule`).
- No front, saem `app/(dashboard)/backoffice/**`, `components/backoffice/**`, `hooks/use-backoffice*.ts`, `useBackofficeIntegrationKeys`, `backofficePriceLabel` e o item da sidebar. O aviso para o superadmin fica no `DashboardShell`.

## Testes
- O e2e `internal-admin` ganha xml, danfe e recuperação de emissões, e checa que `/backoffice` dá 404.
- Os e2e que usavam `/backoffice` como setup (cobranca, finance, integrations, entitlements, planos, security e fiscal-config) passam a usar `/internal/admin/v1`, com o helper `test/internal-admin-auth.ts`.
- O spec unitário do controller antigo foi removido. A cobertura dele (delegação e headers) está no e2e.
- GIF do aviso com Playwright.

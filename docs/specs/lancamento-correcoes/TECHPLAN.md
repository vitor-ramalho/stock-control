# Tech plan: correções da auditoria de lançamento   (← PRD: ./PRD.md)

## Approach
Correções pontuais, reaproveitando o que já existe: `Sheet` (shadcn) para o menu do app, `lib/contact.ts` para o WhatsApp, os componentes `Button` e `Card`, e as mensagens do class-validator por decorator. Nenhuma dependência nova.

- **Erros no front:** um helper `apiErrorMessage(error, fallback)` em `lib/api.ts` cobre o erro de rede (sem `response`), `message` em array (junta com "; ") e `message` em string. Usado no fluxo de auth e nos toasts do PDV. Os outros 15 usos do padrão antigo ficam como estão (fora da jornada; ver Riscos).
- **Erros na API:** mensagens pt-BR explícitas nos DTOs de `register` e `login` (é o que o usuário da jornada vê). O 409 do tenant passa para pt-BR. Não entra uma tradução global via `exceptionFactory`, que é frágil, depende do texto em inglês do class-validator e foge do escopo.
- **Empresa não liberada:** `UnauthorizedException({ message, code: 'TENANT_INACTIVE' })`. O texto é neutro, porque também vale para empresa desativada depois: "O acesso da sua empresa ainda não foi liberado. Se você acabou de se cadastrar, estamos conferindo seus dados." O front reconhece o `code` e o toast ganha a ação "Falar no WhatsApp".
- **Pós-cadastro:** `/register` troca o formulário por um card "Recebemos seu cadastro" quando `mutation.isSuccess`. Fica na mesma rota, sem página nova: um refresh volta ao formulário, o que é aceitável porque o cadastro já foi feito.
- **404:** `app/not-found.tsx` (server component, metadata com título e `noindex`), mais o `handle_errors 404` no bloco `{$APP_DOMAIN}` do Caddy.
- **App mobile:** o `DashboardLayout` mostra, abaixo de `md`, uma barra fixa com o botão "Abrir menu" (48px) que abre um `Sheet` à esquerda com a mesma `Sidebar`. A `Sidebar` ganha as props `className` e `onNavigate`. Em `md+` nada muda. O `p-8` vira `p-4 md:p-8`.
- **Hidratação:** o layout usa `useSyncExternalStore` para saber se já está no cliente. No 1º render do cliente mostra o mesmo `PageLoading` que o HTML estático, e só depois lê a sessão.
- **noindex no app:** `app/(dashboard)` vira um layout server (`layout.tsx` com `metadata.robots`) que embrulha o atual, renomeado para `dashboard-shell.tsx` (client). As URLs não mudam.
- **Toque ≥ 48px:** `min-h-12` nos CTAs, nos links do menu e no botão do menu. Nos links inline (no meio de frases e no rodapé), `inline-block py-3 -my-3`, que aumenta a área sem mexer no layout.

## Impact map
- Front:
  - `lib/api.ts` (helper)
  - `hooks/use-auth.ts`
  - `app/login/page.tsx`
  - `app/register/page.tsx`
  - `app/not-found.tsx` (novo)
  - `app/(dashboard)/layout.tsx` → server, com `dashboard-shell.tsx` (novo, o conteúdo antigo)
  - `components/layout/sidebar.tsx`
  - `components/landing/{navbar,footer,brand}.tsx`
  - `app/page.tsx`
  - `components/pos/cart-item.tsx`
  - `components/products/product-form-fields.tsx`
  - `app/(dashboard)/pos/page.tsx`
- Back: `src/modules/auth/dto/{register,login}.dto.ts`, `src/modules/auth/auth.service.ts`, `src/modules/tenant/tenant.service.ts`, `erp-backend/.env` (só `SALES_WHATSAPP`, arquivo local fora do git).
- Infra: `deploy/Caddyfile` (bloco do app: headers + `handle_errors`).
- Contratos: o 401 do login ganha `code: 'TENANT_INACTIVE'`, uma mudança aditiva.

## Test strategy
- Back:
  - `tsc` e `jest` (unit).
  - e2e de auth, se houver banco: `security.e2e-spec`.
  - `curl`: duplicado → 409 pt-BR; payload inválido → array pt-BR; login de empresa inativa → `code`.
- Front:
  - `tsc` e `next build`.
  - Grep em `out/`: 1 `<title>` no 404 e `noindex` em `dashboard.html`/`pos.html`, mas não em `index.html`.
- Navegador, em desktop e em 390px:
  - Jornada cadastro → tela de obrigado → login pendente (toast + WhatsApp) → liberação → login → caixa → produto → venda.
  - Script de alvos de toque, `scrollWidth`, console sem "Hydration failed", rota 404 e API fora do ar.
- Caddy: `caddy validate`, se o binário existir. Senão, só revisão.

## Task breakdown
| # | Task | Size | Owner | Acceptance test |
|---|---|---|---|---|
| 1 | Back: DTOs, auth e tenant em pt-BR + `code` | jr | orchestrator | AC 4–6 por `curl`; `jest` verde |
| 2 | Front: `apiErrorMessage` + use-auth + login/register + PDV | jr | orchestrator | AC 5–7, 18 e 19 |
| 3 | Front: tela "Recebemos seu cadastro" | jr | orchestrator | AC 3 |
| 4 | Front: 404 + Caddy | jr | orchestrator | AC 1, 2 e 15 |
| 5 | Front: layout do app (server noindex + shell + Sheet + hidratação) | sr | orchestrator | AC 9, 10, 14 e 16 |
| 6 | Front: toque e a11y (landing, carrinho, quantidade) | jr | orchestrator | AC 11–13 |
| 7 | `.env` local `SALES_WHATSAPP` | jr | orchestrator | AC 17 |
| 8 | Verificação: build + jornada | self | orchestrator | AC 20 |

## Risks / rollout
- Os outros 15 toasts do padrão `err.response?.data?.message` continuam podendo mostrar array. São follow-up (trocar pelo helper), fora da jornada.
- O cadastro cria o tenant e o usuário sem transação: se a criação do usuário falhar, o tenant fica órfão. Já existia, fica como follow-up.
- O slug derivado do nome perde acentos ("São" → "s-o"). Já existia, fica como follow-up. A tela de obrigado mostra o slug real que a API devolve.
- Rollout: commits na `audit/lancamento`. Push, merge e deploy só com aprovação explícita.

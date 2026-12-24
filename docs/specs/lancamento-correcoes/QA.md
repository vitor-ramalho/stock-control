# QA: correções da auditoria de lançamento   (← PRD: ./PRD.md · TECHPLAN: ./TECHPLAN.md)
Data: 2026-12-23. Ambiente local: API em `:4100` (`erp_fin`, `FISCAL_TRANSMISSION_MODE=MOCK`) e front em `next dev -p 4101`, no navegador embutido em desktop e em 390×844. A empresa de teste foi criada pela interface e apagada no final.

| AC | Resultado | Evidência |
|----|-----------|-----------|
| 1 | ✅ local / ⏳ Caddy | `/pagina-inexistente` → HTTP 404, título "Página não encontrada \| softV Caixa", H1 em pt-BR e os links "Voltar ao início" (48px) e "Falar no WhatsApp" (`wa.me/5531973104849`, 48px). O `handle_errors 404` foi adicionado no bloco do app do `deploy/Caddyfile`, mas não foi validado (não há `caddy` local). |
| 2 | ✅ | O `out/404.html` tem um único `<title>`. |
| 3 | ✅ | Em 390px, um cadastro válido mostra o card "Recebemos seu cadastro" com o nome da empresa, o slug `loja-auditoria-lancamento`, os próximos passos, "Falar no WhatsApp" e "Ir para o login". A URL continua `/register`. |
| 4 | ✅ | O login antes da liberação mostra "O acesso da sua empresa ainda não foi liberado. Se você acabou de se cadastrar, estamos conferindo seus dados." com a ação "Falar no WhatsApp". A API devolve `code: TENANT_INACTIVE`. |
| 5 | ✅ | Cadastro com "Mercadinho Exemplo" pela interface: o toast mostra "Já existe uma empresa cadastrada com esse nome. Use outro nome ou fale com a softV.". |
| 6 | ✅ | `curl` com payload inválido devolve `["Informe o nome da empresa","E-mail da empresa inválido","Informe o nome completo","E-mail inválido","A senha deve ter pelo menos 6 caracteres"]`, sem o prefixo `company.`/`user.`. O `apiErrorMessage` junta o array. Teste unitário: `src/common/validation-messages.spec.ts`. |
| 7 | ✅ | Com a API parada, o login mostra "Não foi possível conectar ao servidor. Verifique sua internet e tente novamente." e essa carga não registra nenhum `Uncaught (in promise)`. |
| 8 | n/a | Adiado (Q1 = c). |
| 9 | ✅ | Em 390px, `/dashboard`: `main` com 390px, `scrollWidth` = 390 e 0 elementos passando da borda. O botão "Abrir menu" tem 48×48 e abre um `Sheet` de 288px com os 12 itens. Tocar em "PDV" navega e fecha o menu. Em `/pos`, `scrollWidth` = 390. |
| 10 | ✅ | No desktop, a sidebar fixa continua igual (`/cash`, `/pos`, `/products`). |
| 11 | ✅ | Script em 390px: nenhum link nem botão abaixo de 48px em `/` (com o menu aberto), `/login` e `/register`. A 404 também. |
| 12 | ✅ | O carrinho expõe "Diminuir quantidade de …", "Quantidade de …", "Aumentar quantidade de …" e "Remover … do carrinho". |
| 13 | ✅ | Digitar "10" em Quantidade resulta em `quantity=10` (antes, "010"). |
| 14 | ✅ | `out/dashboard.html`, `pos.html` e `backoffice.html` têm `noindex, nofollow`; `index`, `login` e `register` não têm. |
| 15 | ⏳ | Headers adicionados no bloco `{$APP_DOMAIN}` do `deploy/Caddyfile`. Precisa de deploy para conferir. |
| 16 | ✅ | Depois da mudança, nenhuma carga registrou "Hydration failed". Todas as ocorrências no console vêm de cargas anteriores, com o componente antigo `DashboardLayout` e `aside w-64`. |
| 17 | ✅ | `erp-backend/.env`: `SALES_WHATSAPP=5531973104849`, e o banner do app aponta para o número real. O arquivo é local, fora do git. |
| 18 | ✅ | `/register`: "Ao criar a conta, você concorda com os Termos de uso e a Política de privacidade". `/login`: links para os termos e a privacidade. |
| 19 | ✅ | `/login` mostra "softV Caixa" e o link "Criar conta". |
| 20 | ✅ | Back: `tsc` ok e `jest` 45 suítes / 251 testes ok. Front: `tsc` ok e `next build` ok. Jornada completa no navegador: cadastro → obrigado → login pendente → liberação (banco) → login → menu mobile → abrir caixa (R$ 100) → produto → venda em dinheiro (troco R$ 1,10, "Venda concluída!"). |

## Não testado
- Caddy real (404 e headers): só depois do deploy.
- e2e do back (`test/*.e2e-spec.ts`): não rodou, para não usar o `erp_fin` como banco de teste.
- Os outros 15 toasts do padrão antigo `err.response?.data?.message` (fora da jornada) continuam podendo mostrar um array.
- Venda em PIX ou cartão, e NFC-e.

**GO** para a aprovação do dono, com a ressalva de que os ACs 1 e 15 só se confirmam em produção.

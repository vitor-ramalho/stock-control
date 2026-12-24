# PRD: correções da auditoria de lançamento (softV Caixa)
Status: draft · Stakeholder: dono da softV · Date: 2026-12-23
Origem: `docs/auditoria-lancamento.md` (lista "Para aprovar", P1–P15), branch `audit/lancamento`.

## Problem / why
A auditoria de lançamento achou falhas que quebram ou enfraquecem a jornada landing → cadastro → liberação → primeira venda:
- 404 cru, em inglês e com corpo vazio em produção;
- erros da API em inglês aparecendo direto para o usuário;
- cadastro que termina num toast, sem próximos passos, e que ninguém da softV fica sabendo;
- login antes da liberação dizendo "Empresa inativa";
- app inutilizável no celular (a sidebar fixa ocupa 256 de 390px);
- falhas de acessibilidade e de higiene (noindex, headers de segurança, hidratação).

As correções triviais (OG, favicon, robots/sitemap, WhatsApp e `ErrorState`) já estão na branch.

## Users & job-to-be-done
- **Visitante / lojista novo:** entender a oferta, se cadastrar (muitas vezes pelo celular) e saber o que acontece depois.
- **Lojista liberado:** entrar e operar caixa e PDV, inclusive pelo celular, com erros que entenda.
- **softV (vendas/suporte):** saber na hora que entrou um cadastro novo, para liberar rápido.

## Scope
- In:
  - **A. 404 própria.** Página em pt-BR, servida pelo Caddy do app.
  - **B. Pós-cadastro.** Tela "Recebemos seu cadastro" e mensagem de "cadastro em análise" no login.
  - **C. Erros em pt-BR.** API (validação e exceções do auth/cadastro) e front (array, erro de rede, `try/catch`).
  - **D. Aviso de novo cadastro à softV.**
  - **E. App responsivo.** Sidebar recolhível abaixo de `md` e padding menor.
  - **F. Acessibilidade.** Alvos de toque ≥ 48px (landing e menu), `aria-label` nos botões do carrinho e campo de quantidade que seleciona o conteúdo ao focar.
  - **G. Higiene.** `noindex` nas rotas logadas, headers de segurança no bloco do app no Caddy, fim do erro de hidratação do layout do app e `SALES_WHATSAPP` do `.env` local com o número real.
  - **H. Texto e links.** Links de termos e privacidade em `/register` e `/login`. Texto do `/login` alinhado à landing ("softV Caixa", sem "Sistema ERP").
- Out (non-goals):
  - Texto legal novo (controlador, PIX/NFS-e na política): pendência do dono.
  - Analytics: pendência do dono (ferramenta).
  - Arte 1200×630 para `og:image`: pendência do dono.
  - Deploy, push e merge na `master`: ação separada, que exige aprovação explícita.
  - Redesenho visual da landing ou do app, além do necessário para E e F.
  - Tradução dos 100% das mensagens da API. Entra só o que aparece na jornada de cadastro, login, caixa, produto e venda.

## Acceptance criteria
**A. 404**
1. Dado uma rota inexistente em `erp.softv.cloud`, quando o visitante a abre, então recebe HTTP 404 com uma página em pt-BR (título "Página não encontrada | softV Caixa") que tem link "Voltar ao início" e CTA "Falar no WhatsApp" para `wa.me/5531973104849`. Não aparece texto em inglês nem um corpo vazio.
2. O `out/404.html` tem um único `<title>`.

**B. Pós-cadastro**
3. Dado um cadastro válido, quando é enviado, então o usuário vê uma tela "Recebemos seu cadastro" com: o nome da empresa, o identificador (slug) para o login, o aviso de que a softV confere e libera o acesso, e o botão de WhatsApp. Não há redirect automático para `/login`.
4. Dado uma empresa cadastrada e ainda não liberada, quando o usuário tenta entrar, então vê "Seu cadastro está em análise…" com o WhatsApp, e não "Empresa inativa".

**C. Erros**
5. Dado um cadastro com nome de empresa já existente, quando é enviado pela interface, então a mensagem é em pt-BR (ex.: "Já existe uma empresa com esse nome").
6. Dado um payload inválido na API, então cada item de `message` vem em pt-BR. O front mostra uma mensagem legível, mesmo quando `message` é um array.
7. Dado que a API está fora do ar, quando o usuário envia login ou cadastro, então vê "Não foi possível conectar ao servidor. Tente novamente." e o console não registra `Uncaught (in promise)`.

**D. Aviso à softV**
8. Dado um cadastro novo, quando é criado, então a softV é avisada pelo canal escolhido (ver Q1) com empresa, contato e slug. Se o envio do aviso falhar, o cadastro não falha: o erro é só registrado em log.

**E. App no celular**
9. Dado o app aberto em 390px, então a sidebar fica escondida e um botão "Abrir menu" (≥ 48px) abre a navegação por cima do conteúdo, que fecha ao escolher um item. O conteúdo usa a largura toda, sem scroll horizontal (`scrollWidth` = 390) nos cards do painel, do caixa e do PDV.
10. Em ≥ 768px, o layout de desktop continua igual ao de hoje.

**F. Acessibilidade**
11. Em 390px, todo link ou botão da landing, do menu mobile, do rodapé, de `/login` e de `/register` mede ≥ 48px de altura útil (medido por script).
12. Os botões −, + e remover do carrinho do PDV têm `aria-label` em pt-BR.
13. Ao focar o campo "Quantidade" do produto, o conteúdo é selecionado: digitar "10" resulta em "10".

**G. Higiene**
14. O HTML de todas as rotas logadas (`/dashboard`, `/pos`, `/backoffice`…) tem `<meta name="robots" content="noindex">`, e as rotas públicas não têm.
15. As respostas do bloco do app no Caddy incluem `Strict-Transport-Security`, `X-Content-Type-Options: nosniff` e `Referrer-Policy`.
16. Ao abrir uma rota logada, o console não mostra "Hydration failed".
17. O `SALES_WHATSAPP` do `erp-backend/.env` local é o `5531973104849`.

**H. Texto e links**
18. `/register` e `/login` têm links para `/termos` e `/privacidade`. `/register` diz que, ao criar a conta, o usuário concorda com os termos e a política. Sem checkbox: ver Q3.
19. `/login` diz "softV Caixa" no lugar de "Sistema ERP", e o link é "Criar conta", sem "gratuita" (Q2).

**Geral**
20. `tsc` do front e do back, testes do back e `next build` passam. A jornada completa (cadastro → liberação → login → caixa → produto → venda) é refeita local, em desktop e em 390px, sem regressão.

## Success signal
Re-auditoria com os itens 1, 2, 7 e 8 do checklist passando a ✅ ou ⚠️ só por pendência do dono. Todo cadastro novo gera aviso para a softV.

## Open questions
- **Q1 (bloqueia D): canal do aviso de novo cadastro.** O projeto não tem envio de e-mail nem API de WhatsApp. Opções:
  - (a) E-mail via SMTP: dependência nova (`nodemailer`) + credenciais SMTP do dono (Gmail com senha de app, por exemplo).
  - (b) Sem canal externo: um badge "N cadastros aguardando" no backoffice, mais um webhook opcional por env.
  - (c) Adiar o D.
  - Recomendo (a) se houver credenciais SMTP. Senão, (b).
- **Q2:** o produto é gratuito? Default: tirar "gratuita" e manter "teste grátis" só onde já aparece no app.
- **Q3:** aceite dos termos por checkbox obrigatório ou por texto "ao criar a conta você concorda"? Default: texto, sem checkbox.
- **Q4 (gate de design):** as telas novas (404, "Recebemos seu cadastro" e menu mobile do app) seguem o contrato de UI do projeto: matriz de estados aprovada antes do build. Ok fazer o contrato no próprio repositório (HTML estático) para você aprovar?

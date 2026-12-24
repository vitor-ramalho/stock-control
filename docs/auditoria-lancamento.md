# Auditoria de lançamento: softV Caixa (erp.softv.cloud)

Branch `audit/lancamento` (a partir de `origin/master`, que é o que está no ar).

- **1ª rodada (23/12/2026):** auditoria completa, com a jornada até a venda no PDV em banco local. Correções triviais no commit `d9df6a5`.
- **2ª rodada (23/12/2026, re-auditoria):** confere o estado de cada item, verifica se as correções da branch funcionam e se algo entrou em produção desde então. Este documento é o resultado consolidado.

## Como foi testado (2ª rodada)

- **Produção**, só leitura e sem login: `curl` de `/`, `/login`, `/register`, `/termos`, `/privacidade`, rota inexistente, `/robots.txt`, `/sitemap.xml`, `/favicon.ico`, `/icon.svg` (status, tamanho, `<head>`, headers).
- **Local**: front em `next dev -p 4101`, no navegador embutido em desktop e em **390×844** (`resize_window`, restaurado ao final). Foram testados a landing, o menu mobile, `/register` (validação vazia e envio), `/login` (envio), a rota inexistente e o layout do app em `/pos`, este com uma sessão falsa no `localStorage` (apagada depois), para ver o layout sem backend.
- **Primeiro sem banco** (o Docker estava travado): os envios de cadastro e login testaram o **estado de erro com a API fora do ar**.
- **Depois com banco**, quando o Docker foi reiniciado: API em `:4100` (`erp_fin` em `localhost:55432`, `FISCAL_TRANSMISSION_MODE=MOCK`, `NFSE_TRANSMISSION_MODE=STUB`) e front em `:4101`. **Jornada completa pela interface, com uma empresa nova**:
  1. Cadastro em 390px.
  2. Login antes da liberação.
  3. Liberação feita direto no banco (`tenants.isActive = true`, o que o backoffice faria).
  4. Login com senha errada e depois com a certa.
  5. Painel em 390px.
  6. Abertura de caixa com R$ 100.
  7. Cadastro do 1º produto (envio vazio e válido).
  8. PDV: carrinho, finalizar em dinheiro sem valor recebido (erro) e com R$ 20 (sucesso).

  Os erros da API foram conferidos por `curl` (cadastro duplicado e payload inválido). A empresa de teste foi apagada do `erp_fin` no final.
- `tsc --noEmit` e `next build` (export estático) antes e depois da correção desta rodada. O HTML gerado em `out/` foi conferido página por página.

## O que mudou desde a 1ª rodada

- **Produção não mudou.** Nada da branch foi publicado: `/robots.txt`, `/sitemap.xml` e `/favicon.ico` continuam em 404, não há `og:*` nem `<link rel="icon">` e **o botão "Falar no WhatsApp" continua abrindo `https://wa.me/` sem número**. O deploy desta branch é a ação de maior impacto imediato.
- **As correções da branch funcionam** no build: títulos por página, `og:*`, favicon, robots, sitemap e WhatsApp com número (ver item a item).
- **Achado novo:** o componente compartilhado de erro (`components/ui/states.tsx`, usado em 37 arquivos) mostrava "Error" e "Try again" em inglês. Visto no PDV quando a API não responde ("Falha ao carregar módulos" + "Try again"). Corrigido nesta rodada.
- **Achado novo:** com a API fora do ar, cadastro e login mostram só "Falha ao criar conta" / "Falha no login", sem dizer que o problema é de conexão e não dos dados digitados. O console registra `Uncaught (in promise) AxiosError ERR_NETWORK` (o `mutateAsync` sem `try/catch`, já anotado).
- **Achado novo (menor):** a rota do app gera erro de hidratação do React no dev (o layout lê a sessão do `localStorage` no cliente, então o HTML estático é "Carregando..." e o cliente renderiza a sidebar). O React se recupera, mas é ruído no console e um re-render a mais.
- **Achado novo (menor):** o `out/404.html` tem dois `<title>` ("404: This page could not be found." e "softV Caixa"). Some quando existir um `app/not-found.tsx`.

### Achados da jornada com banco (2ª rodada)

- ✅ **A jornada funciona de ponta a ponta para uma empresa nova.** Cadastro → "Conta criada! Aguarde a ativação pela nossa equipe para entrar." → redirect para `/login`. Depois da liberação: login → painel ("Teste grátis ativo.") → "Caixa aberto com sucesso!" → "Produto criado com sucesso" (a categoria não é obrigatória) → PDV → "Venda concluída!" com recibo, troco de R$ 1,10 e os botões "Imprimir recibo" e "Nova venda". Os loadings apareceram ("Criando conta...").
- ⚠️ **Login antes da liberação** mostra "Empresa inativa. Entre em contato com o suporte.". Para quem acabou de se cadastrar, "inativa" assusta, e a mensagem não diz como falar com o suporte (sem WhatsApp). Melhor algo como "Seu cadastro está em análise. Fale com a gente no WhatsApp…".
- ❌ **Erros da API em inglês chegam crus no toast.** Cadastro duplicado → `409 "Tenant name or slug already exists"`, e o front mostra a `message` tal como vem (`hooks/use-auth.ts:70`). O payload inválido devolve array em inglês (`"user.email must be an email"`, `"user.password must be longer than or equal to 6 characters"`). O caso do duplicado é real na jornada, porque o zod do front não o pega.
- ⚠️ **`SALES_WHATSAPP` no `.env` local é o número de exemplo** (`5531999999999`), então o banner "Falar com a softV" do app aponta para um número falso no ambiente local. Em produção, `deploy/docker-compose.prod.yml:36` usa `${SALES_WHATSAPP:-5531973104849}`, que está certo **desde que o `deploy/.env` do servidor não defina o placeholder** (não verificado: o servidor exige acesso).
- ⚠️ **Acessibilidade no PDV:** os botões de −, + e remover item do carrinho não têm nome acessível (o leitor de tela lê só "botão"). O campo "Quantidade" do produto começa com "0" e digitar "10" vira "010" (o valor final ficou certo, mas confunde).
- ❌ **App em 390px com dados reais:** no painel, a sidebar de 256px empurra os cards, que ficam cortados ("R$ 0,0…"), e o banner de teste quebra uma palavra por linha.
- Console: o erro de hidratação aparece em toda tela do app (dev). Nenhum outro erro durante a venda.

## Resumo item a item

| # | Item | Status | Evidência |
|---|------|--------|-----------|
| 1 | Página 404 útil | ❌ | Produção: `GET /pagina-que-nao-existe` → **404 com 0 bytes** (o bloco `{$APP_DOMAIN}` do `deploy/Caddyfile` não tem `handle_errors`; o bloco do site tem). Local: a página padrão do Next em inglês, "404 / This page could not be found.", sem link de volta nem CTA. Não existe `app/not-found.tsx`. |
| 2 | CTA claro na primeira tela | ✅ na branch / ❌ em produção | Em 390×844, o H1 "Estoque, PDV, caixa e NFC-e no mesmo sistema" e os botões "Falar no WhatsApp" (y≈470) e "Enviar e-mail" aparecem sem rolar. No desktop, também "Criar conta" no topo. Na branch o link é `https://wa.me/5531973104849`, e **em produção é `https://wa.me/`** (curl). Ressalva: no celular, "Crie sua conta" é só um link de texto de 99×18px. |
| 3 | Títulos e descrições | ✅ na branch (páginas públicas) | `out/`: `/` "Estoque, PDV, caixa e NFC-e no mesmo sistema", `/login` "Entrar \| softV Caixa", `/register` "Criar conta \| softV Caixa", `/termos` "Termos de uso \| softV Caixa", `/privacidade` "Política de privacidade \| softV Caixa", `/pagar` "Pagamento via PIX \| softV Caixa" (noindex), cada uma com descrição própria em pt-BR. As rotas do app (`/dashboard`, `/pos`…) ficam com "softV Caixa" e a descrição padrão. São telas logadas, mas indexáveis (P11). |
| 4 | Open Graph e favicon | ⚠️ na branch / ❌ em produção | `out/*.html` têm `og:title`, `og:description`, `og:image=https://erp.softv.cloud/icons/icon-512.png`, `og:locale=pt_BR` e `<link rel="icon" href="/icon.svg">`. Produção: nenhuma tag `og:*` e nenhum `<link rel="icon">`, e `/favicon.ico` dá 404. Fica ⚠️ porque a imagem é o ícone quadrado de 512px e não um banner 1200×630. |
| 5 | robots.txt e sitemap.xml | ✅ na branch / ❌ em produção | `out/robots.txt`: `Allow: /` + `Sitemap:`. `out/sitemap.xml`: `/`, `/register`, `/login`, `/termos`, `/privacidade`. Nenhuma rota interna aparece (nem `/backoffice`). Produção: os dois dão 404. |
| 6 | Alt text e acessibilidade | ⚠️ | PDV: os botões −, + e remover do carrinho não têm `aria-label`. Alt: o logo (`components/landing/brand.tsx`) usa `alt=""` decorativo ao lado do texto da marca e os QR usam `alt="QR Code PIX"`. Ícones lucide com `aria-hidden`. **Alvos de toque < 48px** medidos em 390px: os links do menu mobile "Recursos", "Como funciona", "Contato" e "Entrar" (342×20), "Criar conta" no menu (342×44), "Crie sua conta" (99×18), "Termos de uso" (95×20), "Política de privacidade" (146×20) e o botão do menu (44×44). Contraste não foi medido com ferramenta. |
| 7 | Navegação e CTA mobile | ⚠️ landing / ❌ app | Landing em 390px: o menu abre e fecha, não há scroll horizontal (`scrollWidth` = 390) e os CTAs estão ao alcance do polegar. **App em 390px: a sidebar `w-64` (`components/layout/sidebar.tsx:67`) ocupa 256px e sobram 134px para o conteúdo** (medido em `/pos`). Não há como recolher. Com dados reais, os cards do painel ficam cortados. |
| 8 | Estados de loading, erro e sucesso | ⚠️ | ✅ Jornada real com banco: cadastro, login, abrir caixa, produto e venda, todos com loading e toast de sucesso em pt-BR, e a venda termina na tela "Venda concluída!". ❌ Cadastro duplicado mostra "Tenant name or slug already exists" (inglês, cru). ⚠️ Login antes da liberação: "Empresa inativa…". ✅ Cadastro vazio: 6 mensagens em pt-BR por campo. ✅ Botões com loading ("Criando conta...", "Entrando..."). ✅ PDV (1ª rodada): caixa fechado, erro de valor recebido e "Venda concluída!". ✅ (corrigido agora) O `ErrorState` estava em inglês. ⚠️ Com a API fora do ar, só "Falha ao criar conta" / "Falha no login", sem indicar problema de conexão, mais `AxiosError` não tratado no console. ⚠️ Os erros de validação da API vêm em inglês e em array (confirmado por `curl`). ⚠️ O sucesso do cadastro é um toast + redirect para `/login`, sem tela de "recebemos seu cadastro". |
| 9 | Privacidade, termos e cookies | ⚠️ | `/termos` e `/privacidade` existem e estão no rodapé da landing. Não há banner de cookies, o que está certo: não há rastreamento, e a sessão em `localStorage` é essencial. Lacunas: a política não cita CNPJ nem controlador (grep "CNPJ" = 0), não fala de PIX, cobrança ou NFS-e (grep = 0) e não cita o armazenamento local. **`/register` não tem link para os termos nem para a privacidade** (links da página: só "Voltar para Início" e "Fazer login"). `/login` não tem rodapé. |
| 10 | Analytics e contato | ❌ | Nenhum analytics: nenhum script de terceiros no HTML de produção, e grep por gtag/plausible/umami/clarity/posthog no front vazio. O `mailto:softv.admin@gmail.com` é clicável. O WhatsApp está correto só na branch. Não há telefone visível. **O cadastro não avisa a softV**: `AuthService.register` não manda e-mail nem WhatsApp (o lead só aparece no backoffice). |

## Corrigido nesta branch

| Rodada | Arquivo | Mudança |
|--------|---------|---------|
| 1ª | `erp-frontend/lib/contact.ts` | `WHATSAPP_NUMBER = '5531973104849'`. Conserta o CTA principal (3 links). |
| 1ª | `erp-frontend/app/layout.tsx` | `metadataBase`, `title.template`, `icons.icon: /icon.svg` e `openGraph` (pt_BR). |
| 1ª | `erp-frontend/app/login/layout.tsx`, `app/register/layout.tsx` (novos) | Título e descrição próprios. |
| 1ª | `erp-frontend/app/robots.ts`, `app/sitemap.ts` (novos) | `robots.txt` e `sitemap.xml` estáticos com as rotas públicas. |
| 2ª | `erp-frontend/components/ui/states.tsx` | `ErrorState`: "Error" → "Erro" e "Try again" → "Tentar novamente". |

Validação na 2ª rodada: `tsc --noEmit` sem erros, `next build` OK, e "Tentar novamente" aparece no PDV local e no bundle de `out/`. **Nada disso está em produção**: precisa de deploy (merge na `master`).

## Correções aplicadas (spec `docs/specs/lancamento-correcoes/`)

PRD aprovado em 23/12/2026. As decisões e o resultado por critério estão em `PRD.md`, `TECHPLAN.md` e `QA.md`.

- **Resolvidos na branch:**
  - P2: 404 própria + Caddy.
  - P3: tela "Recebemos seu cadastro".
  - P4: erros em pt-BR na API e no front, erro de rede, `try/catch` e "cadastro em análise" com WhatsApp.
  - P5 (parcial): links de termos e privacidade em `/register` e `/login`.
  - P6: app no celular com menu.
  - P7: `/login` sem "Sistema ERP" e sem "gratuita".
  - P9: alvos de toque ≥ 48px.
  - P11: `noindex` no app.
  - P12: headers no Caddy.
  - P13: hidratação.
  - P14: a11y do carrinho e campo de quantidade.
  - P15: `.env` local.
- **Fora (decisão do dono):** P1, o aviso de novo cadastro, foi adiado. P5 texto legal, P8 analytics e P10 arte seguem pendentes.
- **Continua valendo:** P0, deploy, que exige aprovação explícita.

## Para aprovar (por prioridade de impacto na jornada)

| Prio | Item | Correção proposta | Esforço |
|------|------|-------------------|---------|
| P0 | 2/4/5 – deploy | Publicar a branch (merge na `master`). Sem isso, o botão principal da landing continua quebrado em produção. | P |
| P1 | 10 – lead invisível | Avisar a softV a cada novo cadastro (e-mail ou WhatsApp de vendas) com empresa, contato e slug. | M |
| P2 | 1 – 404 | `app/not-found.tsx` em pt-BR (texto, "Voltar ao início" e "Falar no WhatsApp") + `handle_errors 404 { rewrite * /404.html; file_server }` no bloco `{$APP_DOMAIN}` do `deploy/Caddyfile`, como já existe no bloco do site. | P |
| P3 | 8 – obrigado do cadastro | Tela "Recebemos seu cadastro" com próximos passos (prazo de liberação, WhatsApp, identificador da empresa) no lugar de toast + redirect. | P |
| P4 | 8 – erros | Traduzir as exceções do `AuthService` (ex.: 409 → "Já existe uma empresa com esse nome"), trocar "Empresa inativa" por "Cadastro em análise" com o WhatsApp, e mensagens em pt-BR no `ValidationPipe` (`erp-backend/src/main.ts:22`). No front, tratar `message` em array e o erro de rede ("Sem conexão com o servidor, tente de novo"), e envolver `mutateAsync` de login e cadastro em `try/catch` (`app/login/page.tsx:38`, `app/register/page.tsx:50`). | P |
| P5 | 9 – privacidade e termos | Controlador (razão social e CNPJ), cobrança/PIX/recorrência/NFS-e, armazenamento local e operadores. Links para termos e privacidade em `/register` (e em `/login`). **Texto legal: pendência do dono.** | M |
| P6 | 7 – app no celular | Sidebar escondida abaixo de `md`, com botão de menu (Sheet/Dialog já instalados), e `p-8` → `p-4` no mobile em `app/(dashboard)/layout.tsx`. | M |
| P7 | 2 – consistência | `/login` diz "Sistema ERP" e "Criar conta gratuita", enquanto a landing e os termos falam em liberação após conferência. Alinhar o texto. **O produto é gratuito? Pendência do dono.** | P |
| P8 | 10 – analytics | Ferramenta sem cookies (Plausible/Umami, dispensa banner) com eventos: clique no WhatsApp, cadastro enviado e primeira venda. GA4 exige banner. **Escolha: pendência do dono.** | P |
| P9 | 6 – alvos de toque | `py-3`/`min-h-12` nos links do menu mobile e do rodapé e em "Crie sua conta"; o botão do menu de 44 para 48px. Avaliar um botão "Criar conta" no hero mobile. | P |
| P10 | 4 – imagem de compartilhamento | Banner 1200×630 para `og:image`. **Arte: pendência do dono.** | P |
| P11 | 3 – rotas do app | `noindex` nas rotas logadas. O layout `(dashboard)` é client, então precisa de um layout server por cima (mexe na estrutura de rotas). | P |
| P12 | Headers | Copiar `Strict-Transport-Security`, `X-Content-Type-Options` e `Referrer-Policy` do bloco do site para o bloco do app no Caddy. | P |
| P14 | 6 – PDV | `aria-label` nos botões −, + e remover do carrinho. O campo de quantidade seleciona o conteúdo ao focar. | P |
| P15 | Config | Confirmar no servidor que o `deploy/.env` não define `SALES_WHATSAPP=5531999999999`. Trocar o `.env` local para o número real (é só ambiente de dev). | P |
| P13 | Hidratação | Renderizar o mesmo "Carregando..." no servidor e no 1º render do cliente (ler a sessão só depois de montar) em `app/(dashboard)/layout.tsx`. | P |

## Pendências do dono

- Texto legal: controlador (razão social e CNPJ 57.411.441/0001-01?), escopo completo de dados e prazos.
- O cadastro é "gratuito"? (texto de `/login`)
- Ferramenta de analytics.
- Arte da imagem de compartilhamento.
- Telefone: nenhum publicado. Ficam só WhatsApp e e-mail?
- E-mail `softv.admin@gmail.com` como canal público definitivo? (um domínio próprio passa mais confiança)

## Não testado

- Emissão de NFC-e na venda: a empresa de teste não tinha configuração fiscal, e o modo era MOCK.
- Venda em PIX, cartão e com cliente vinculado nesta rodada (o PIX foi testado na 1ª).
- Liberação pela tela do backoffice: foi feita direto no banco.
- O `deploy/.env` de produção (o valor de `SALES_WHATSAPP`).
- Preview real de compartilhamento no WhatsApp ou Instagram (depende de deploy).
- Comportamento do Caddy com as correções (404 e headers): só leitura do `Caddyfile`, sem Caddy local.
- Contraste medido com ferramenta (só inspeção visual).
- O formulário "chegar no destino": não há formulário de contato. O cadastro grava no banco e não notifica ninguém (P1).

## Testes em produção (2026-12-24)

Chrome do Mac (Browser 1), sessão já logada na demo de Caixa (plano legado: PDV, Caixa, Estoque). Sem senha digitada, sem fiscal, sem pagamento.

| Verificação | Resultado |
|---|---|
| Headers do app (HSTS, nosniff, Referrer-Policy, XFO SAMEORIGIN) e do softv.cloud (CSP frame-ancestors, XFO DENY, Permissions-Policy) | ✅ |
| 404 própria, robots, sitemap, ícone, WhatsApp 5531973104849 | ✅ |
| Todas as telas do app (painel, produtos, categorias, estoque, caixa, vendas, PDV, clientes, meu plano, usuários, relatórios) | ✅ sem erro no console |
| Módulos fora do plano (fiscal, serviços, financeiro, cobrança, recorrência, integrações) | ✅ tela de upgrade; API responde 403 MODULE_DISABLED |
| /backoffice com usuário comum | ✅ volta ao painel; API 403 |
| Venda no PDV a 500px (menor largura que o Chrome aceita): dinheiro, troco R$ 2,10 | ✅ (venda "TESTE QA" ficou; não há cancelamento de venda) |
| IDOR: tenant vem só do JWT; id de outra empresa/inexistente → 404 | ✅ |
| CORS de origem estranha, rota sem token | ✅ sem ACAO; 401 |
| XSS no nome do produto (produtos, PDV, estoque) | ✅ escapado; produto apagado |
| Id malformado na URL (`/products/abc`) | ❌ 500 → corrigido em `6b5cedf` (400 "Identificador inválido"), **não publicado** |

Não testado: aba NFS-e com dados reais (a demo de Caixa não tem o módulo; a correção `7df15ac` de outra sessão já está no ar), backoffice/superadmin e demos de outros planos (precisam de login do dono), mobile em 390px exato.
Achados baixos: corpo extra no POST da API responde "property X should not exist" em inglês; PDV no mobile esconde o carrinho abaixo da grade de produtos; não existe cancelamento/estorno de venda.

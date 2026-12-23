# Auditoria de lançamento: softV Caixa (erp.softv.cloud)

Data: 23/12/2026. Branch `audit/lancamento` (a partir de `origin/master`, que é o que está no ar).

## Como foi testado

- **Produção** (`https://erp.softv.cloud`), só leitura e sem login: `curl` das rotas públicas (status, `<head>`, headers) e navegação no Chrome com viewport de 500×701 (janela compartilhada, sem redimensionar) em `/`, no menu mobile, em `/register` e em uma rota inexistente.
- **Local**: API em `:4100` (banco `erp_fin`, `FISCAL_TRANSMISSION_MODE=MOCK`) e front em `:4101`, com dados de seed (`admin@mercadinho-exemplo.test`). Jornada feita até o fim: login com senha errada, login certo, PDV com caixa fechado, abertura do caixa, inclusão de produto, finalização em dinheiro sem valor recebido (erro) e venda concluída em PIX (sucesso). O cadastro foi testado pela API (validação e criação, com o tenant de teste apagado em seguida).
- Build de produção (`next build`, export estático) rodado depois das correções para conferir o HTML gerado.

## Resumo

| # | Item | Status | Evidência |
|---|------|--------|-----------|
| 1 | Página 404 útil | ❌ | Em produção, `GET /pagina-que-nao-existe` devolve **404 com corpo vazio** (o Caddy do app não tem `handle_errors`) e o Chrome mostra a página de erro dele. O `out/404.html` também é o padrão do Next, em inglês ("404: This page could not be found."), porque não existe `app/not-found.tsx`. |
| 2 | CTA claro na primeira tela | ⚠️ → ✅ após correção | Hero com H1 claro e botões "Falar no WhatsApp" e "Enviar e-mail" visíveis sem rolar (botão em y≈430 de 701). **Mas em produção o CTA principal leva a `https://wa.me/` sem número** (`lib/contact.ts`: `WHATSAPP_NUMBER = ''`), ou seja, o botão principal estava quebrado. Corrigido. Pendente: "Criar conta" fica só como link de texto e no menu. |
| 3 | Títulos e descrições | ⚠️ → ✅ (páginas públicas) após correção | Antes, `/login`, `/register` e todas as rotas do app usavam o mesmo `<title>softV Caixa</title>` e a descrição padrão. Agora `/login` = "Entrar \| softV Caixa", `/register` = "Criar conta \| softV Caixa", cada um com descrição própria em pt-BR. As rotas do app continuam com o título genérico (são telas autenticadas, ver P9). |
| 4 | Open Graph e favicon | ❌ → ⚠️ após correção | Produção: **nenhuma tag `og:*`** e **nenhum `<link rel="icon">`** (`/favicon.ico` → 404; o `app/icon.svg` existe mas não entrava no `<head>` porque `metadata.icons` sobrescrevia). Agora: `og:title`, `og:description`, `og:image`, `og:locale=pt_BR` e `metadataBase`, além de `<link rel="icon" href="/icon.svg">` em todas as páginas. Fica ⚠️ porque a `og:image` é o ícone quadrado de 512px e não um banner 1200×630. |
| 5 | robots.txt e sitemap.xml | ❌ → ✅ após correção | Produção: `/robots.txt` e `/sitemap.xml` → 404. Agora `app/robots.ts` (`Allow: /` + Sitemap) e `app/sitemap.ts` com `/`, `/register`, `/login`, `/termos` e `/privacidade`. Nenhuma rota interna aparece. `/pagar` já tinha `noindex`. |
| 6 | Alt text e acessibilidade | ⚠️ | Alt correto: o logo `brand.tsx` usa `alt=""` (decorativo, ao lado do texto "softV Caixa") e os QR PIX usam `alt="QR Code PIX"`. Os ícones lucide têm `aria-hidden`. Foco visível: os componentes shadcn usam `focus-visible:ring`, e os links da landing ficam com o contorno padrão do navegador. **Alvos de toque < 48px** medidos em produção: "Crie sua conta" 99×18, "Termos de uso" 95×20, "Política de privacidade" 146×20 e os links do menu mobile (`text-sm`, cerca de 20px de altura). O botão do menu tem 44×44. |
| 7 | Navegação e CTA mobile | ⚠️ | **Landing**: o menu hambúrguer abre e fecha, não há overflow horizontal (`scrollWidth` = 500) e os CTAs estão ao alcance. **Dentro do app**: o `Sidebar` tem `w-64` fixo e nunca recolhe (`components/layout/sidebar.tsx:67`, `app/(dashboard)/layout.tsx`). Em 500px, a sidebar ocupa metade da tela e o conteúdo do PDV fica espremido ("Ponto de / Venda / (PDV)" quebra em 3 linhas). Em 390px sobram cerca de 70px úteis. A landing promete uso "no navegador do seu computador", então isso pesa menos, mas o cadastro e o login vêm do celular. |
| 8 | Estados de loading, erro e sucesso | ⚠️ | ✅ Login: botão "Entrando..." com spinner e toast "E-mail ou senha inválidos". ✅ PDV: com o caixa fechado, aviso + botão "Ir para Caixa". Abrir caixa mostra toast de sucesso. Venda mostra erro de validação em pt-BR ("O valor recebido deve ser maior ou igual ao total") e tela "Venda concluída!" com recibo. ⚠️ Os erros de validação da API vêm em inglês e em array (`["user.email must be an email"]`), e `toast.error(array)` mostra isso cru. O zod do front barra a maioria antes, mas não todos. ⚠️ Cadastro: o sucesso é só um toast seguido de redirect para `/login`, sem tela de "obrigado / próximos passos". ⚠️ `onSubmit` do login chama `mutateAsync` sem `try/catch`, o que gera uma exceção não tratada (`AxiosError`) no console a cada erro de login. ⚠️ No diálogo "Finalizar venda" em tela baixa (701px), a mensagem de erro do "Valor recebido" fica abaixo da dobra e só o rótulo fica vermelho. |
| 9 | Privacidade, termos e cookies | ⚠️ | `/termos` e `/privacidade` existem e estão linkados no rodapé da landing. Não há banner de cookies, o que está certo porque não há rastreamento (a sessão fica em `localStorage`, que é essencial). Lacunas: a política **não identifica o controlador** (razão social/CNPJ), não cita o armazenamento local da sessão e não cobre os módulos de **cobrança/PIX, recorrência e NFS-e/serviços** (só fala de NFC-e). `/register` não tem link nem aceite dos termos e da privacidade, e `/login` não tem rodapé. **Texto legal = pendência do dono.** |
| 10 | Analytics e contato | ❌ | **Nenhum analytics** no HTML de produção (nenhum script de terceiros; grep por gtag/plausible/umami/clarity vazio). E-mail `mailto:softv.admin@gmail.com` é clicável. WhatsApp estava sem número em produção (corrigido para `wa.me/5531973104849`). Não há telefone visível. **O cadastro chega ao banco, mas não avisa ninguém**: `AuthService.register` não envia e-mail nem WhatsApp, e o lead só aparece se alguém abrir o backoffice. |

## Corrigido nesta branch (triviais e seguros)

| Arquivo | Mudança |
|---------|---------|
| `erp-frontend/lib/contact.ts` | `WHATSAPP_NUMBER = '5531973104849'` (número de vendas da softV). Conserta o CTA principal da landing (3 links). |
| `erp-frontend/app/layout.tsx` | `metadataBase`, `title.template` ("%s \| softV Caixa"), `icons.icon: /icon.svg`, bloco `openGraph` (pt_BR, siteName, title, description, image). |
| `erp-frontend/app/login/layout.tsx` (novo) | `title` e `description` próprios de `/login` (a página é client component e não exporta metadata). |
| `erp-frontend/app/register/layout.tsx` (novo) | `title` e `description` próprios de `/register`. |
| `erp-frontend/app/robots.ts` (novo) | `robots.txt` estático. |
| `erp-frontend/app/sitemap.ts` (novo) | `sitemap.xml` com as 5 rotas públicas. |

Validação: `tsc --noEmit` sem erros. `next build` (export) OK, e o `out/` gerado tem `robots.txt`, `sitemap.xml`, `<link rel="icon">`, `og:*` e títulos por página, conferidos no HTML. **Ainda não está em produção**: precisa de deploy.

## Para aprovar (por prioridade de impacto na jornada)

| Prio | Item | Correção proposta | Esforço |
|------|------|-------------------|---------|
| P1 | 10 – lead de cadastro invisível | Avisar a softV a cada novo cadastro (e-mail ou WhatsApp para vendas) com empresa, contato e slug, para a liberação não depender de alguém abrir o backoffice. | M |
| P2 | 1 – 404 | Criar `app/not-found.tsx` em pt-BR (texto, link "Voltar ao início" e CTA "Falar no WhatsApp") e adicionar `handle_errors 404 { rewrite * /404.html; file_server }` no bloco `{$APP_DOMAIN}` do `deploy/Caddyfile`, como já existe no bloco do site. | P |
| P3 | 8 – obrigado do cadastro | Depois do cadastro, mostrar uma tela de "Recebemos seu cadastro" com próximos passos (prazo de liberação, WhatsApp, identificador da empresa) em vez de só toast + redirect. | P |
| P4 | 8 – erros crus da API | Configurar mensagens em pt-BR no `ValidationPipe` e, no front, tratar `message` em array (juntar ou pegar o primeiro). Envolver `mutateAsync` do login e do cadastro em `try/catch`. | P |
| P5 | 2 / consistência | `/login` diz "Sistema ERP" e "Criar conta gratuita", e a landing e os termos dizem que o acesso é liberado após conferência. Alinhar o texto (ex.: "softV Caixa" / "Criar conta"). Pendente do dono: o produto é gratuito ou não? | P |
| P6 | 9 – privacidade e termos | Incluir controlador (razão social e CNPJ), dados de cobrança/PIX/recorrência/NFS-e, armazenamento local da sessão e operadores. Pôr links de termos e privacidade em `/register` (e de preferência em `/login`). **Texto legal: pendência do dono.** | M |
| P7 | 7 – app no celular | Sidebar responsiva: escondida abaixo de `md`, com botão de menu (Sheet/Dialog já instalados) e padding menor no `main` (`p-8` → `p-4` no mobile). | M |
| P8 | 10 – analytics | Escolher a ferramenta (ex.: Plausible/Umami sem cookies, que dispensa banner) e instrumentar no mínimo: clique em WhatsApp, cadastro enviado e primeira venda. Se for GA4, precisa de banner de consentimento. **Escolha: pendência do dono.** | P |
| P9 | 6 – alvos de toque | Aumentar a área clicável dos links do menu mobile, do rodapé e de "Crie sua conta" (`py-3`/`min-h-12`). Avaliar um botão "Criar conta" visível no hero. | P |
| P10 | 4 – imagem de compartilhamento | Banner 1200×630 (logo + frase do hero) para `og:image`. **Arte: pendência do dono.** | P |
| P11 | 3 – rotas do app | `noindex` nas rotas autenticadas (o layout `(dashboard)` é client: precisa de um layout server por cima). Hoje elas são HTML estático com o título genérico. | P |
| P12 | Headers | O bloco do app no Caddy não envia `Strict-Transport-Security`, `X-Content-Type-Options` e `Referrer-Policy`, que o bloco do site já envia. Copiar. | P |

## Pendências do dono

- Texto legal: controlador (razão social e CNPJ 57.411.441/0001-01?), escopo completo de dados e prazos.
- Se o cadastro é "gratuito" ou não (texto de `/login`).
- Ferramenta de analytics.
- Arte da imagem de compartilhamento.
- Telefone fixo: não há nenhum publicado. Deixar só WhatsApp e e-mail?
- E-mail de contato `softv.admin@gmail.com`: confirmar se é o canal público definitivo (um domínio próprio passa mais confiança).

## Não testado

- Preview real de compartilhamento no WhatsApp ou Instagram (depende de deploy).
- Cadastro pela interface até o fim (validado pela API e pelo código).
- Contraste medido com ferramenta (só inspeção visual: slate-600/700 e blue-700 sobre branco).
- Viewport exato de 390px: a janela compartilhada ficou em 500px, e o valor de 390 é projeção a partir do `w-64` fixo.

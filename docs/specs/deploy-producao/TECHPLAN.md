# Tech plan — Deploy em produção + landing + cupom fiscal térmico   (← PRD: ./PRD.md)
Status: approved · Stakeholder aprovou em 2026-12-18 (inclui tarefa 9)

## Approach
Um VPS no Brasil (o de menor custo que aguente a stack; ~2 GB RAM basta) com **Docker Compose de
produção**: `api` (NestJS, já inclui o worker fiscal em `setInterval`), `db` (Postgres 15, sem porta
publicada), `caddy` (HTTPS automático, proxy da API + serve os arquivos estáticos do frontend). Volumes
persistentes: dados do Postgres e `SECURE_FILES_ROOT` (certificados A1). Backup diário por cron no host:
`pg_dump` + tar dos certificados → bucket S3-compatível barato, com `rclone`.

Domínios: `<dominio>` → frontend estático (landing em `/`, app em `/login`, `/pos`, …); `api.<dominio>` →
API. O frontend é **`next build` com `output: 'export'`** (tudo já é client-side; token em
`localStorage`; sem rotas dinâmicas, route handlers nem middleware), + `manifest` + um service worker
escrito à mão (network-first para HTML, cache dos assets com hash) → PWA instalável que atualiza sozinho.
Como o PWA é servido da nossa própria origem, o CORS atual (`FRONTEND_URL` único) já serve: só configurar.

Cupom: o PDV, após a venda, consulta `GET /fiscal/documents/sale/:saleId` (já existe) até o documento
estar AUTHORIZED (com timeout), busca `GET /fiscal/documents/:id/danfe` (já existe) e imprime **só o
DANFE** num iframe oculto (`iframe.contentWindow.print()`), não a tela do PDV. O template do DANFE é
reescrito para bobina de 80 mm (`@page { size: 80mm auto; margin: 0 }`, fonte monoespaçada, layout do
DANFE NFC-e). Impressão sem diálogo = Chrome com `--kiosk-printing` (guia).

Rejeitadas: Vercel/Netlify (Hobby não permite uso comercial; front estático no VPS custa ~0);
Postgres gerenciado (custo); app desktop/QZ Tray (Stakeholder: sem instalador); servidor Node do Next em
produção (desnecessário com export estático; economiza RAM).

### ⚠️ Achado que bloqueia a NFC-e real (decisão do Stakeholder no gate)
O `FiscalXmlBuilderService` **não gera o grupo `infNFeSupl` (QR Code + URL de consulta)**, obrigatório
na NFC-e modelo 65; o CSC é armazenado (`nfce_csc_configs`) mas nunca usado. A SEFAZ rejeita NFC-e sem
QR Code, e o DANFE NFC-e precisa imprimi-lo (critério 13). O modo MOCK esconde isso. Ele entra no plano
como **tarefa 9 (sr)**; sem ela o sinal de sucesso do PRD (NFC-e autorizada em produção) não é atingível.
Não verifiquei contra a SEFAZ de homologação; a confirmação é a própria tarefa 9.

## Impact map
- **Backend**
  - `erp-backend/Dockerfile` → multi-stage, Node 22 LTS, `npm ci --omit=dev`, `node dist/main`.
  - Novo `deploy/docker-compose.prod.yml`, `deploy/Caddyfile`, `deploy/.env.example`,
    `deploy/backup.sh`, `deploy/restore.sh`, `deploy/README.md` (runbook: provisionar, deploy, backup,
    restore, custos).
  - `src/commands/seed.command.ts` → recusa rodar com `NODE_ENV=production`.
  - Novo `src/commands/create-superadmin.command.ts` (registrado em `command.module.ts`): cria tenant
    "platform" ativo + usuário SUPERADMIN com e-mail/senha vindos de env/args (falha se a senha for fraca
    ou o e-mail já existir).
  - `src/modules/fiscal-documents/fiscal-documents.service.ts` `getDanfeHtml` → template 80 mm NFC-e com
    QR Code (tarefa 8) e escape de HTML nos campos.
  - `src/modules/fiscal-documents/services/fiscal-xml-builder.service.ts` → `infNFeSupl` (tarefa 9).
- **Frontend**
  - `next.config.ts` → `output: 'export'`, `images.unoptimized`; `NEXT_PUBLIC_API_URL` no build.
  - Novos `app/manifest.ts`, `public/sw.js`, ícones em `public/`, registro do SW no layout.
  - `app/page.tsx` + `components/landing/*` → landing revisada, sem preço, CTA contato + cadastro.
  - Novas páginas `app/termos/page.tsx`, `app/privacidade/page.tsx`.
  - `components/pos/receipt-dialog.tsx` + `hooks/use-fiscal-documents.ts` → espera autorização e
    imprime o DANFE via iframe.
- **Repo**: `.gitignore` raiz (`.secure-files/`, `.env*`, `*.log`, `dist/`), `git rm --cached` dos
  `.p12`/logs; os mocks de `fiscal-mock/` saem do repo (ou ficam marcados como teste e fora da imagem).
- **Data/contract changes**: nenhuma migration. Contrato do `GET …/danfe` mantém o formato `{ html }`.
- **Architecture note**: o README raiz e o `SETUP.md` ganham uma seção "Produção" apontando para
  `deploy/README.md`.

## Test strategy
- Backend: unit (jest) para `create-superadmin` (cria SUPERADMIN, recusa duplicado/senha fraca), guarda
  do seed em produção, `infNFeSupl` (QR Code no formato da NT, hash com CSC, contra um vetor conhecido) e
  DANFE (contém QR, chave, escapa HTML). `cd erp-backend && npm test` verde.
- Frontend: sem suíte de testes; a prova é `next build` com export passando + checagem manual.
- Infra: subir o compose de produção localmente (Docker Desktop), rodar migrations, login via Caddy
  local; backup → restore num banco vazio → login (critério 4).
- PWA / impressão: manual no Chrome do Windows (instalar, reabrir após nova versão; imprimir em PDF
  80 mm e, se houver, numa térmica real com `--kiosk-printing`). Registrado em `QA.md`.

## Task breakdown
| # | Task | Size | Owner | Acceptance test | PRD |
|---|---|---|---|---|---|
| 1 | Higiene do repo: `.gitignore` raiz; tirar `.secure-files/`, `.p12` de teste e logs do índice | jr | dev | `git ls-files \| grep -E '\.p12\|\.pem\|\.env$\|\.log$'` vazio | 9 |
| 2 | Seed recusa produção + comando `create-superadmin` | jr | backend | jest: seed lança com `NODE_ENV=production`; superadmin criado, duplicado/senha fraca recusados | 3, 11, 12 |
| 3 | Dockerfile multi-stage Node 22 + `deploy/` (compose prod, Caddyfile, `.env.example`) | sr | backend | compose sobe local; `curl https://api.localhost/api` responde; `db` sem porta publicada; nenhum segredo padrão no compose | 1, 2, 8 |
| 4 | Backup + restore (`backup.sh`, `restore.sh`, cron, rclone) | sr | backend | restore num volume vazio → login funciona e o `.p12` do tenant volta | 4 |
| 5 | Front: export estático + `NEXT_PUBLIC_API_URL` de produção, servido pelo Caddy | jr | frontend | `npm run build` gera `out/`; navegar por login → PDV → fiscal no compose local sem processo Node do front | 5 |
| 6 | PWA: manifest, ícones, `sw.js` (network-first HTML) | jr | frontend | Chrome mostra "Instalar"; após rebuild com mudança visível, reabrir o app mostra a versão nova | 5, 6 |
| 7 | Landing sem preço + CTA contato/cadastro + termos + privacidade | sr | frontend | `/`, `/termos`, `/privacidade` no build; sem "R$" na landing; CTA aponta para o canal escolhido | 7 |
| 8 | DANFE NFC-e 80 mm (template) + impressão do PDV via iframe com espera da autorização | sr | backend + frontend | jest do template; manual: venda → imprime só o cupom, 80 mm, com QR e chave; com `--kiosk-printing` sem diálogo | 13, 14 |
| 9 | `infNFeSupl` (QR Code NFC-e com CSC) no XML | sr | backend | jest contra vetor conhecido; NFC-e autorizada na **homologação** da SEFAZ do estado do 1º cliente | 13, sucesso |
| 10 | Runbook `deploy/README.md` + custo mensal documentado + seção Produção no README | jr | curator | runbook seguido do zero num VPS limpo sobe tudo; custo listado | 1, 10 |
| 11 | Go-live: contratar VPS BR, domínio, DNS, deploy, criar superadmin, teste de restore | self | Orchestrator + Stakeholder | critérios 1–12 checados em produção | todos |

Ordem: 1 → 2 → 3 → (4, 5 em paralelo) → 6 → 7 → 9 → 8 → 10 → 11. As tarefas 7 e 8 têm UI: passam pelo
`/design-brief` (contrato de estados) antes do build, salvo se o Stakeholder dispensar.

## Risks / rollout
- **SEFAZ homologação (tarefa 9)** é o risco maior: regras por UF, versão do QR Code (v2/v3) e
  rejeições só aparecem com certificado e CSC reais de homologação do 1º cliente.
- **`--kiosk-printing`** depende do driver da térmica no Windows; largura ≠ 80 mm → ajuste de CSS.
- **Export estático do Next 16**: alguma página pode usar API de servidor sem que eu tenha visto; o
  build da tarefa 5 é a prova.
- **Token em `localStorage`** continua (sem mudança de auth neste escopo).
- **VPS de 1–2 GB**: Postgres + API + Caddy cabem; build do front e do back feito fora do VPS
  (localmente ou em CI) para não estourar a RAM.
- Branch `deploy-producao` a partir de `master`, um commit por tarefa, merge após o sign-off.
  A mudança não commitada em `products/page.tsx` (fix de `categoryId`) é do Stakeholder e fica fora.

## Resume point
- 2026-12-18: PRD + TECHPLAN aprovados. Branch `deploy-producao`. Tarefa 1 feita (no índice do git, sem
  commit: hook de commit precisa de restart do Claude Code para ler `SDLC_TEST_CMD` de
  `.claude/settings.json`). Tarefas 2, 3, 5 delegadas e em andamento. Pendente com o Stakeholder:
  dispensar ou não o `/design-brief` das tarefas 7 e 8; canal de contato; UF do 1º cliente.
- 2026-12-18 (2): tarefas 2 e 5 entregues e revisadas (jest 39/39; `next build` export com 16 rotas
  estáticas). Stakeholder: fazer `/design-brief` das tarefas 7 e 8; CTA = WhatsApp (número a enviar) +
  e-mail; 1º cliente em MG. Tarefa 3 em andamento. Contrato de design em ./DESIGN.md (gate 2).
- 2026-12-19: gate 2 aprovado (landing Direção A; cupom + 6 estados do PDV como no contrato, salvo em
  ./contract/). Tarefa 3 entregue e revisada (compose sobe, migrations sem ts-node, db sem porta).
  Delegadas em paralelo: 4 (backup), 6 (PWA), 7 (landing + legais), 9 (infNFeSupl). Próxima: 8, após a 9.
  Nada commitado ainda (aguarda restart para o hook ler SDLC_TEST_CMD).
- 2026-12-19 (2): entregues e revisadas 4 (backup/restore testado ponta a ponta com destino local; rclone
  real não testado), 6 (PWA; instalabilidade no Chrome não testada), 7 (landing A + legais; gate visual
  pendente), 9 (infNFeSupl + hash testados). Corrigido: migration `AddSuperadminRole` (enum sem
  'superadmin'; testada em Postgres limpo). ⚠️ BLOQUEIO: o builder de XML da NFC-e não é conforme SEFAZ
  (chave de acesso falsa, ICMSTot/ide incompletos, tPag fixo 99). Parado para o Stakeholder decidir uma
  demanda nova "NFC-e conforme SEFAZ" (A emissão própria × B API fiscal de terceiros). Tarefa 8 parada.
- 2026-12-19 (3): Stakeholder escolheu A (emissão própria, integração direta SEFAZ). Demanda aberta em
  `docs/specs/nfce-conforme-sefaz/PRD.md` (draft, aguardando aprovação). Tarefa 8 segue parada até ela.
- 2026-12-19 (4): sessão do scheduler editou deploy/ (Caddyfile, compose, .env.example) para servir o
  scheduler no mesmo Caddy via rede externa `edge` (`docker network create edge` antes do `up`). Manter essas
  linhas. Tarefa 10: linkar o runbook combinado `scheduler/docs/deploy/VPS.md` (branch fix/deploy), sem duplicar.

# Tech plan — Cartão Fidelidade Digital   (← PRD: ./PRD.md · CONTRACT v1 §1–3)

Baseline (30/12/2026, banco local `erp_fidelidade_dev` em :55432): unit 48 suítes / 274 testes ✅,
e2e 17 suítes / 235 testes ✅.

## Abordagem
Um módulo Nest `loyalty` (`erp-backend/src/modules/loyalty`), no padrão dos módulos que já existem
(TypeORM, SQL explícito onde for mais claro, `ModuleGuard` + `@RequiresModule`). Nenhuma dependência
nova:
- **JWT RS256 do Google e OAuth da conta de serviço:** `crypto.sign` nativo.
- **PKCS#7 da Apple:** `node-forge`, que já está instalado.
- **Zip do `.pkpass`:** um writer *stored* mínimo com `zlib.crc32`, nativo no Node 22.
- **APNs:** `http2` nativo.
- **QR no front:** `qrcode`, que já está instalado.
- **Leitura de QR por câmera:** `BarcodeDetector` nativo; sem suporte, cai na busca por celular.

### Dados (migração `CreateLoyalty`)
- `loyalty_programs`, 1 por tenant:
  - `tenantId` (unique), `name`, `logoUrl?`, `color`, `ruleType` (`per_visit|per_amount`),
    `amountPerPointCents?`, `goal`, `rewardDescription`, `redeemMode` (`reset|subtract`);
  - `lat?`, `lng?`, `radiusM` (padrão 100), `relevantText?`, `contactText?`, `termsText?`;
  - `googleClassId?` e timestamps.
- `loyalty_cards`:
  - `tenantId`, `programId`, `serial` (uuid), `authToken` (32 bytes base64url, que é o token do cartão
    web e o `authenticationToken` da Apple), `customerName?`, `phoneE164?`;
  - `points`, `status` (`active|deleted`), `consentAt`, `googleObjectId?`, `lastActivityAt?`;
  - unique parcial `(tenantId, phoneE164) WHERE status='active'`.
- `loyalty_movements`:
  - `tenantId`, `cardId`, `kind` (`credit|reversal|redeem|adjust`), `origin`
    (`manual|caixa|agendador`), `points` (com sinal), `balanceAfter`, `sourceRef`, `reason?`,
    `actorUserId?`, `createdAt`;
  - **unique `(tenantId, sourceRef, kind)`**: é a idempotência da decisão 6.
- `loyalty_apple_devices`: `deviceLibraryId`, `pushToken`, `cardId`, `tenantId`, com unique
  `(deviceLibraryId, cardId)`.
- `loyalty_wallet_outbox`: `cardId`, `tenantId`, `provider` (`google|apple`), `attempts`, `nextAt`,
  `lastError?`, `doneAt?`. Há no máximo uma linha pendente por (card, provider), porque o worker sempre
  envia o estado atual.
- Seed do plano `fidelidade` na mesma migração (Q3).

FKs só entre as tabelas `loyalty_*` e com `tenants`. Nenhuma para sales, service_orders, products ou
customers.

### Serviços
- **`LoyaltyLedgerService`**: `credit / reverse / redeem / adjust`. Todo método recebe
  `{tenantId, cardId|phone, sourceRef, origin, amountCents?, actor?}` e roda numa transação com
  `SELECT … FOR UPDATE` no cartão. Dentro dela, aplica R1–R7, grava o movimento, atualiza o saldo e
  enfileira o outbox. Antes, faz o *gate* de acesso (`tenant ativo` + `fidelidade` ligado, senão
  `MODULE_DISABLED` / `TENANT_INACTIVE`). A violação da unique vira `duplicate`.
  - Regras puras em `loyalty-rules.ts`, `pointsFor` e `applyRedeem`, com testes unitários.
- **`LoyaltyService`**: programa, adesão, busca, métricas, exclusão e cartão web.
- **`GoogleWalletService`**: monta a classe e o objeto, assina o JWT do "Save" e faz PATCH/insert pela
  REST (`walletobjects.googleapis.com`) com token OAuth. Env:
  - `LOYALTY_GOOGLE_ISSUER_ID`;
  - `LOYALTY_GOOGLE_SA_EMAIL`;
  - `LOYALTY_GOOGLE_SA_PRIVATE_KEY` (PEM);
  - `LOYALTY_GOOGLE_ORIGINS`.
  
  Sem env, a adesão não mostra o botão do Google e aponta para o cartão web.
- **`ApplePassService`**: gera o `pass.json` (storeCard), o manifest SHA-1 e a assinatura PKCS#7
  detached, e monta o zip. Env:
  - `LOYALTY_APPLE_ENABLED`;
  - `LOYALTY_APPLE_PASS_TYPE_ID`;
  - `LOYALTY_APPLE_TEAM_ID`;
  - `LOYALTY_APPLE_CERT_PEM`, `LOYALTY_APPLE_KEY_PEM` e `LOYALTY_APPLE_KEY_PASSPHRASE?`;
  - `LOYALTY_APPLE_WWDR_PEM`;
  - `LOYALTY_APPLE_APNS_HOST?`;
  - `LOYALTY_PUBLIC_API_URL`, usado no `webServiceURL`.
  
  O APNs usa o mesmo certificado do Pass Type ID, por TLS, como manda a Apple para passes.
- **`WalletOutboxWorker`**: roda no padrão de `recurrence.job.ts` (setInterval, com
  `LOYALTY_OUTBOX_DISABLED` para os testes). Envia um lote, aplica backoff exponencial até 10
  tentativas e pula o tenant com o módulo desligado (decisão 4: os passes não mudam).

### Rotas
- **Painel** (`JwtAuthGuard, RolesGuard, ModuleGuard`, `@RequiresModule(FIDELIDADE)`), base
  `/loyalty`:
  - `GET/PUT program`;
  - `GET cards?q=` (celular ou nome), `GET cards/:id`, `GET cards/:id/movements`;
  - `POST cards/:id/credit {requestId, amountCents?}`, `POST cards/:id/undo`, `POST cards/:id/redeem`,
    `POST cards/:id/adjust {points, reason}`;
  - `DELETE cards/:id` (exclusão LGPD pelo balcão);
  - `GET metrics`, `GET movements?limit`;
  - `GET lookup/:serial`, para o QR lido pela câmera.
- **Público** (`@Public`, rate-limited, `no-store`), base `/public/loyalty`:
  - `GET :slug`, que devolve o programa ou `{available:false}`;
  - `POST :slug/enroll {name, phone, consent}`;
  - `GET :slug/cards/:token`, o cartão web;
  - `GET :slug/cards/:token/google`, que redireciona para o save link;
  - `GET :slug/cards/:token/pass.pkpass`;
  - `DELETE :slug/cards/:token`, a exclusão a pedido.
- **PassKit Web Service** (`@Public`, `Authorization: ApplePass <authToken>`), base `/passkit/v1`:
  - `POST/DELETE devices/:dev/registrations/:ptid/:serial`;
  - `GET devices/:dev/registrations/:ptid?passesUpdatedSince`;
  - `GET passes/:ptid/:serial`, com `Last-Modified`/304;
  - `POST log`.
- **Inbound:** `POST /integrations/inbound/loyalty-events`, no controller que já existe e com o mesmo
  bloco de auth (o trecho é extraído para um helper privado reutilizado pelas duas rotas).
- **Interno:** `GET /internal/admin/v1/loyalty/overview` e `GET .../tenants/:id/loyalty/summary`.
- **PDV:**
  - `checkout` e `closeSale`: depois do commit da venda, chamam `loyaltyHooks.onSaleClosed(tenantId,
    saleId, total, customerId)` dentro de `try/catch` com log sem dados pessoais. Nunca falha a venda.
  - `POST /sales/:id/cancel`, conforme a Q1.

### Front (`erp-frontend`)
- `lib/labels.ts` ganha `fidelidade: 'Cartão Fidelidade'`. A sidebar ganha o item "Fidelidade".
- Tenant sem `pdv`:
  - o `/dashboard` redireciona para `/fidelidade` quando `fidelidade` está ligado;
  - os itens Painel e Relatórios ficam escondidos, porque dependem de vendas.
- `app/(dashboard)/fidelidade/page.tsx`, mobile-first:
  - abas **Balcão** (busca/câmera → cartão → Creditar / Desfazer / Resgatar), **Clientes**,
    **Histórico**, **Métricas** e **Configurar** (admin/manager);
  - o QR de adesão sai com `qrcode` e pode ser impresso.
- `app/f/[slug]/page.tsx` (adesão) e `app/f/[slug]/c/[token]/page.tsx` (cartão web): fora do
  `(dashboard)`, sem login. A detecção iOS/Android é feita por user agent só para ordenar os botões.
- PDV: botão "Cancelar venda" no detalhe da venda (`/sales`), para admin/manager.

## Mapa de impacto
- `entitlements/module-keys.ts`: a nova chave. Os testes que listam `MODULE_KEYS` ou snapshot de
  módulos precisam ser revistos (`module-keys.spec`, `modules.e2e`, `entitlements-dump`).
- `pos.service.ts`: o gancho e o cancelamento. `pos.module.ts` passa a importar `LoyaltyModule`.
- `integrations` e `internal-admin`: as rotas novas.
- `app.module.ts`: o `LoyaltyModule`. `main.ts` já usa `rawBody: true`, o que basta.
- Front: `labels.ts`, `sidebar.tsx`, `dashboard/page.tsx`, a página de vendas e as páginas novas.

## Estratégia de teste
- **Unit:**
  - `loyalty-rules.spec` (pontos, resgate, piso zero);
  - `google-wallet.spec` (JWT RS256 verificado com a chave pública gerada no teste, payload do
    objeto/classe, PATCH com `fetch` mockado);
  - `apple-pass.spec` (cert autoassinado gerado com forge: o zip abre, o manifest bate e a assinatura
    verifica);
  - `outbox.spec` (backoff, módulo desligado não envia).
- **E2E** (`test/loyalty.e2e-spec.ts`), no padrão de `integrations.e2e-spec`:
  - critérios 1–11, 15 e 16 em banco real;
  - concorrência: dois créditos paralelos com o mesmo `requestId` resultam em 1 movimento.
- **Front:** `tsc --noEmit` e `next build`. Os GIFs Playwright saem de um seed `seed:fidelidade`.

## Tarefas (etapas do prompt)
| # | Tarefa | Tamanho | Aceite |
|---|---|---|---|
| 1 | Chave, migração, entidades, regras, ledger, gate de acesso, rotas do painel (API), plano seed | sr/self | unit de regras + e2e critérios 2, 5–9 |
| 2 | Painel mobile-first (balcão, clientes, histórico, métricas, config, QR) + navegação só-Fidelidade | sr (frontend) | critério 1, tsc/build |
| 3 | Adesão pública + cartão web + Google (classe, objeto, JWT) | self | critérios 3, 4, 12 (link), 16 |
| 4 | Apple: pkpass + Web Service atrás da flag | self | critério 13 |
| 5 | Outbox + worker (PATCH Google, APNs) | self | critério 12 (fila), outbox.spec |
| 6 | Proximidade nos dois passes | jr | critério 14 |
| 7 | Gancho do PDV + cancelamento + inbound do Agendador | self | critérios 10, 11 |
| 8 | Rotas internas overview/summary | jr | critério 15 |
| 9 | Seed, GIFs Playwright, README | self | Definição de pronto |

## Riscos
- O cancelamento de venda é uma funcionalidade nova do Caixa (Q1). O escopo fica mínimo e com bloqueio
  se houver NFC-e.
- A assinatura e o push da Apple só são validados de ponta a ponta com uma conta real. Aqui ficam
  validados por estrutura e por criptografia com um cert autoassinado.
- A geolocalização do Google tem efeito limitado (Q4).

## Emenda v1.3: QR impresso, antifoto, resgate pelo cliente (30/12/2026)

- **Migração `1769400000000-LoyaltyQr`:**
  - `loyalty_programs`: `qrKey` (único), `qrRotatedAt`, `cooldownHours` (CHECK 1..720, padrão 12) e `locationCheck` (padrão true);
  - `loyalty_movements`: origens `qr` e `web`, mais `deviceHash` com índice parcial `(tenantId, deviceHash, createdAt) WHERE origin='qr'`.
- **Ledger:** `qrCredit` faz advisory lock do dispositivo, depois `FOR UPDATE` do cartão. Depois do lock procura um crédito `qr` do cartão ou do dispositivo dentro do cooldown e responde `COOLDOWN` ou `DEVICE_LIMIT`; se não houver, `apply` grava +1.
- **Rotas públicas novas:** `POST :slug/scan`, `GET/DELETE :slug/me` e `POST :slug/me/redeem`.
  - O `enroll` devolve a versão mínima quando o cookie não é o do cartão.
  - O `DELETE :slug/cards/:token` exige o cookie.
- **Impressão:** `loyalty-qr-print.ts`.
  - `qr.png` sai do `qrcode`, a única dependência nova, a mesma do front.
  - `qr.pdf` é um PDF 1.4 escrito à mão, com o QR vetorial e Helvetica/WinAnsi.
- **API interna:** em `internal-admin.controller`. O body do PUT é validado à mão para responder `VALIDATION_ERROR` (as outras rotas seguem com `BAD_REQUEST`).
- **Front:**
  - `components/loyalty/scan-flow.tsx` é a página `/f` com `q`;
  - o cartão web abre pelo cookie quando não há `t`, com o comprovante de resgate e o LGPD só com o cookie;
  - `GoogleWalletButton` mostra só o Google; no iPhone aparece a dica "tela inicial".
- **Google:**
  - `merchantLocations` no lugar de `locations`, que está deprecado;
  - a chave vem de `LOYALTY_GOOGLE_SA_KEY_FILE`, lida no runtime;
  - `ensureClass` e `npm run smoke:google-wallet` servem para o smoke em Demo Mode.

## Ponto de retomada (30/12/2026, v1.3)
- **Feito:** etapas 1–8 + emenda v1.3 em `feat/fidelidade`, GIFs `gifs/01..06` e README.
- **Smoke Google em Demo Mode:** LoyaltyClass criada; link Save entregue ao Ômega por arquivo.
- **Caixa dev de pé:** API em `:3110`, front em `:3111`, banco `erp_fidelidade_dev`.
- **Aguardando o Ômega:**
  - ok do delta do PRD v1.3;
  - pendências de contrato (`origin` qr/web no summary; QR sem logo);
  - ok do UI-CONTRACT §4–5 (estados da leitura e do resgate).

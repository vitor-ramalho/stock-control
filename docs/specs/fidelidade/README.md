# Cartão Fidelidade Digital (`fidelidade`)

**1ª versão comercial (CONTRACT emenda v1.3):**
- O estabelecimento recebe só um **QR impresso e fixo**. Ele não opera tela nenhuma.
- O cliente aponta a câmera, pontua e guarda o cartão:
  - no **Google Wallet** (Android);
  - ou no **cartão web**, com a dica "adicione à tela inicial" (iPhone e o resto).
- A softV configura o programa e baixa o QR pelo backoffice.
- Quem também tem Caixa ou Agendador pontua pelos ganchos: uma venda ligada a um cliente credita e o cancelamento estorna; o Agendador manda `loyalty-events`.

Documentos: [PRD](./PRD.md) (delta v1.3 no fim) · [Tech plan](./TECHPLAN.md) · [Contrato de UI](./UI-CONTRACT.md) (§4–5 = v1.3) · contratos em `softv-admin-fidelidade/docs/specs/fidelidade/CONTRACT.md` e `…/backoffice-unificado/CONTRACT.md` (emenda v1.3).

## Demonstração (dados semeados no banco local)

**Fluxo v1.3:**
1. a empresa só-Fidelidade;
2. o QR impresso;
3. o cliente escaneia, faz a adesão e pontua;
4. a 2ª leitura é bloqueada pelo cooldown;
5. uma leitura "longe" é bloqueada (geolocalização mockada no Playwright); sem permissão de localização, a página explica como permitir (iPhone e Android) e tem "Tentar de novo";
6. o resgate pelo cliente, com o comprovante.

![](./gifs/06-v13-qr-impresso.gif)

Exemplo do QR impresso (`qr.pdf` renderizado): [qr-impresso-exemplo.png](./gifs/qr-impresso-exemplo.png)

O painel do estabelecimento e os ganchos continuam no código. Não são requisito da v1:

| | |
|---|---|
| Empresa só com Fidelidade: o login abre em `/fidelidade`, e o menu não tem PDV | ![](./gifs/01-empresa-so-fidelidade.gif) |
| Adesão pela página pública | ![](./gifs/02-adesao.gif) |
| Painel: crédito manual por busca, desfazer e resgate | ![](./gifs/03-credito-desfazer-resgate.gif) |
| Venda no PDV ligada à cliente credita (R$ 62,50 = 6 pontos); o cancelamento estorna | ![](./gifs/04-pdv-venda-e-cancelamento.gif) |
| Módulo desligado: o painel e a página pública bloqueiam | ![](./gifs/05-modulo-desligado.gif) |

Para reproduzir:

1. Rode o seed:
   ```bash
   cd erp-backend && npm run seed:fidelidade
   ```
2. Suba a API (`PORT`) e o front com `NEXT_PUBLIC_API_URL=<API>/api`.
3. Rode o gravador `gifs/record.mjs` (precisa de `playwright-core`, `gifenc` e `pngjs` numa pasta à parte):
   ```bash
   BACKEND_ENV=<arquivo com ADMIN_INTERNAL_TOKEN> node record.mjs <saída>
   ```
   - Grave o 06 sozinho, logo depois de um seed.
   - Espere 1 min entre as gravações, por causa do rate limit de 10 escritas/min.

O seed é só de desenvolvimento: recusa `NODE_ENV=production` e recria os tenants a cada execução. Login: `<user>@<slug>.test` / `Demo@123`.

- `cafe-fidelidade`:
  - plano `fidelidade`, com lat/long e verificação de localização;
  - cartões: Maria (8 pontos), João (3), Ana e Bruno (10, prontos para resgatar).
- `padaria-fidelidade`:
  - plano Essencial + override `fidelidade`, R$ 10 por ponto;
  - caixa aberto e cliente Carla, que tem cartão.

## Como funciona a leitura (v1.3)

O QR impresso aponta para `/f?e=<slug>&q=<qrKey>`. A `qrKey` tem 256 bits, nunca sai da API e é girável. A página chama `POST /api/public/loyalty/:slug/scan`:

1. **Chave e programa:** chave errada ou girada → `QR_INVALID`; módulo desligado → `MODULE_DISABLED`.
2. **Localização:** quando o programa tem lat/long e `locationCheck` (ligado por padrão), o navegador manda a posição só nesse momento, e ela não é guardada. A leitura só vale até `raio + 200 m`. Sem permissão: `LOCATION_REQUIRED`; longe: `TOO_FAR`.
3. **Quem é o cliente:** o cookie httpOnly `lfc_<slug>`, gravado na adesão. Sem ele, a página pede o celular:
   - celular com cartão: credita e mostra só a inicial e os pontos;
   - celular sem cartão: nome + consentimento criam o cartão, creditam o 1º ponto e gravam o cookie.
4. **Antifoto, sob lock:**
   - 1 crédito por cartão a cada `cooldownHours` (padrão 12 h);
   - 1 cartão por dispositivo (cookie `lf_dev`, guardado como hash) por cooldown;
   - 10 escritas/min por IP.
5. **Crédito:** a leitura vale sempre +1, com `sourceRef` `qr:<uuid>` e origem `qr`.

**Resgate:**
- Com a meta atingida, o cartão web mostra "Resgatar agora", só no navegador que tem o cookie.
- O cliente confirma na frente do atendente e a tela vira o comprovante: "RESGATADO", o prêmio, hora e data, e um relógio correndo para distinguir um print antigo.
- A origem é `web`.

**Exclusão LGPD pelo cliente:** só com o cookie. Fora dele, o cliente pede no estabelecimento, e o `DELETE` do painel cobre esse caso.

## Backoffice (softV)

Base `/internal/admin/v1`, com o token interno e o `X-Admin-Actor`.

| Rota | Faz |
|---|---|
| `GET /tenants/:id/loyalty/program` | `{ program \| null, slug }` (sem `qrKey`) |
| `PUT /tenants/:id/loyalty/program` | cria ou atualiza; o 1º PUT gera a `qrKey`; body inválido → 400 `VALIDATION_ERROR` |
| `POST /tenants/:id/loyalty/program/rotate-qr` | `{ rotatedAt }`; o QR impresso anterior para de valer |
| `GET …/qr.png` | só o QR, 1200 px (attachment) |
| `GET …/qr.pdf` | cartaz A5: cor e nome do programa, QR vetorial, "Aponte a câmera e ganhe pontos" (attachment) |
| `GET /loyalty/overview`, `GET /tenants/:id/loyalty/summary` | adoção e últimos eventos (CONTRACT §3) |

Para ligar o módulo:
- **Só-Fidelidade:** plano `fidelidade`.
- **Junto do Caixa:** `PUT /tenants/:id/modules/fidelidade`.

## Variáveis de ambiente

Todas são opcionais. As chaves vêm só por env ou por arquivo fora do repositório: nunca commite e nunca imprima.

| Variável | Para quê |
|---|---|
| `LOYALTY_PUBLIC_WEB_URL` | Base do QR impresso e do cartão web. Na falta dela, usa `FRONTEND_URL` |
| `LOYALTY_PUBLIC_API_URL` | URL pública da API, com `/api`. Usada pela imagem da cartela no Google Wallet (só https; sem ela o passe sai sem imagem) e pelo PassKit (Apple). Em produção o padrão é `https://${API_DOMAIN}/api` |
| `LOYALTY_OUTBOX_DISABLED`, `LOYALTY_OUTBOX_INTERVAL_MS` | Worker que atualiza as carteiras (padrão: 15 s) |
| `LOYALTY_GOOGLE_ISSUER_ID` | Issuer ID do Google Wallet |
| `LOYALTY_GOOGLE_SA_KEY_FILE` | **Caminho** do JSON da service account, lido no runtime. Alternativa: `LOYALTY_GOOGLE_SA_EMAIL` + `LOYALTY_GOOGLE_SA_PRIVATE_KEY` |
| `LOYALTY_GOOGLE_DEFAULT_LOGO_URL` | Logo https usado quando o programa não tem um. **Obrigatório** para o Google ficar ativo |
| `LOYALTY_GOOGLE_ORIGINS` | Origens do JWT "Salvar", separadas por vírgula. Padrão: `FRONTEND_URL` |
| `LOYALTY_APPLE_*` | Próxima fase (ver abaixo); desligado por padrão |
| (cartela) | Regra por visita com meta até 12: o cartão web e o Google Wallet mostram uma cartela de checks. Imagem pública `GET /api/public/loyalty/stamps/:goal/:filled.png?c=<hex>` |
| (produção) | `deploy/docker-compose.prod.yml` repassa as `LOYALTY_*` acima com padrão vazio (vazio = desligado) e monta `/opt/softv-secrets` do VPS, somente leitura, em `/run/softv-secrets`. Para ligar o Google: copie o JSON para lá e defina `LOYALTY_GOOGLE_SA_KEY_FILE=/run/softv-secrets/<arquivo>.json`, o Issuer ID e o logo no `deploy/.env` |
| `DB_DATABASE_E2E` | Banco próprio da suíte e2e (local: `erp_fidelidade_e2e`, migrado com `DB_DATABASE=erp_fidelidade_e2e npm run migration:run`). Assim os tenants de teste não aparecem no banco de dev |

Os cookies `lfc_<slug>` (cartão) e `lf_dev` (dispositivo) são httpOnly, valem **1 ano**, têm `Path=/api/public/loyalty` (só as rotas públicas do Fidelidade os recebem) e são `SameSite=Lax`, `Secure` em produção. O path sai da URL da requisição, então segue o prefixo `/api`; isso supõe um proxy sem reescrita de path, como o Caddy de hoje. A API e o front precisam ser **same-site** (por exemplo `caixa.softv…` e `api.softv…`) e o front faz `fetch` com `credentials: 'include'`; o CORS já usa `credentials: true` com `FRONTEND_URL`.

## Google Wallet

- **Emissor:** `3388000000023285366`, em **Demo Mode**. Só as contas de teste do console salvam o passe. Peça o acesso de publicação antes de vender.
- **Smoke real:**
  ```bash
  LOYALTY_GOOGLE_DEFAULT_LOGO_URL=<https-logo> npm run smoke:google-wallet -- <slug>
  ```
  Cria (ou atualiza) a LoyaltyClass do tenant e imprime um link "Save".
- **Atualização:** a classe e o objeto também nascem no 1º "Salvar", pelo JWT. Depois, o worker do outbox faz PATCH; um 404 quer dizer "ainda não salvo".
- **Proximidade (Nearby Passes notifications, desde 14/10/2025):**
  - `merchantLocations` vai na classe e no objeto, a partir de lat/long da loja (até 10 por classe e por objeto). O `locations` antigo está deprecado e não dispara nada;
  - **o aviso só aparece para quem tem as notificações da Wallet ativas e deu ao app Google Wallet a localização precisa "sempre"**;
  - o raio, o tempo de permanência e o texto são do Google.
- **Link do passe:** aponta para `/f/cartao?e=<slug>`, sem token, e abre pelo cookie. Assim, um passe salvo a partir da versão mínima não carrega o token.

## Apple Wallet: próxima fase

Ainda não há conta Apple Developer. Nesta versão, o iPhone usa o cartão web e não há botão Apple. O passe `.pkpass` e o PassKit Web Service já existem no código, atrás de `LOYALTY_APPLE_ENABLED`, que fica desligado.

Para ligar será preciso:
1. **Conta e certificado:** conta Apple Developer (US$ 99/ano), um Pass Type ID e o seu certificado (`.cer` → PEM) com a chave, mais o WWDR G4.
2. **Variáveis:** `LOYALTY_APPLE_PASS_TYPE_ID`, `_TEAM_ID`, `_CERT_PEM`, `_KEY_PEM` e `_WWDR_PEM`.
3. **API pública:** `LOYALTY_PUBLIC_API_URL` precisa ser https e acessível pela internet, porque o iPhone registra o aparelho e busca as atualizações.
4. **Validação:** teste num iPhone real (adicionar, atualizar via APNs, aviso de proximidade pelos `locations` do passe). A validação local já está nos testes (`openssl smime -verify`).

## Testar num celular de verdade

1. Exponha o front e a API por https, por exemplo com um túnel. Os dois precisam ser same-site por causa do cookie.
2. Aponte `LOYALTY_PUBLIC_WEB_URL` para o front.
3. Baixe o `qr.pdf` pelo backoffice e escaneie com a câmera.
4. Para a localização, configure lat/long da loja e teste perto e longe.
5. No Android com conta de teste do emissor, toque no selo oficial "Adicionar à Carteira do Google".

## Limitações conhecidas (v1)

- **Quem sabe o celular de alguém vê a inicial e os pontos dessa pessoa:**
  - isso vale tanto na adesão quanto na leitura sem cookie;
  - na leitura, além disso, credita 1 ponto ao dono do celular, dentro das regras de cooldown, localização e dispositivo;
  - não dá para resgatar, excluir nem obter o token: é o limite aceito pelo Ômega.
- **Antifoto é melhor esforço:**
  - quem limpa os cookies passa pelo limite por dispositivo;
  - quem falsifica a localização passa pelo raio;
  - o cooldown por cartão continua valendo. Fraude residual fica com o estabelecimento (contrato).
- **Cookie preso ao navegador:** trocar de celular ou de navegador perde o resgate e a exclusão pelo cliente. Os pontos ficam, e a exclusão sai pelo estabelecimento.
- **QR para imprimir:**
  - o `qr.png` sai sem texto (não há biblioteca de imagem no backend);
  - o `qr.pdf` sai sem logo; a centralização do texto usa largura média da Helvetica;
  - para a v2, uma biblioteca de imagem.
- **Domínio:**
  - o módulo não tem FK para venda, OS ou produto; só `sourceRef`;
  - um evento sem cartão para o celular é ignorado com `NO_CARD`.
- **Cancelamento de venda** (`POST /api/sales/:id/cancel`): não cancela a NFC-e no fiscal.
- **Rate limit:** é por processo (memória). Com mais de uma instância da API, use um store compartilhado.

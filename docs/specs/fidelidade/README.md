# Cartão Fidelidade Digital (`fidelidade`)

Cartão de pontos na carteira do celular (Google Wallet / Apple Wallet) ou num link web, sem app.
O balcão credita por busca (celular ou nome) ou lendo o QR do cartão. Funciona sozinho (plano
`fidelidade`) ou junto do Caixa: a venda do PDV ligada a um cliente credita, e o cancelamento estorna.

Documentos: [PRD](./PRD.md) · [Tech plan](./TECHPLAN.md) · [Contrato de UI](./UI-CONTRACT.md) ·
contrato entre produtos: `softv-admin-fidelidade/docs/specs/fidelidade/CONTRACT.md` §1–3 (v1.3).

## Demonstração (dados semeados no banco local)

| | |
|---|---|
| Empresa só com Fidelidade: o login abre direto em `/fidelidade`, e o menu não tem PDV, Painel nem Relatórios | ![](./gifs/01-empresa-so-fidelidade.gif) |
| Adesão pelo QR do balcão (`/f?e=<slug>`) até o cartão web | ![](./gifs/02-adesao.gif) |
| Crédito manual por busca, desfazer (janela de 15 min) e resgate do prêmio | ![](./gifs/03-credito-desfazer-resgate.gif) |
| Venda no PDV ligada à cliente credita R$ 62,50 = 6 pontos; o cancelamento da venda zera de novo | ![](./gifs/04-pdv-venda-e-cancelamento.gif) |
| Módulo desligado: o painel e a página pública bloqueiam | ![](./gifs/05-modulo-desligado.gif) |

Para reproduzir:

1. Rode o seed:
   ```bash
   cd erp-backend && npm run seed:fidelidade
   ```
2. Suba a API em `:3100` e o front em `:3101` com `NEXT_PUBLIC_API_URL=http://localhost:3100/api`.
3. Rode o gravador `gifs/record.mjs` (precisa de `playwright-core`, `gifenc` e `pngjs` numa pasta à parte):
   ```bash
   node record.mjs <pasta-de-saída>
   ```

O seed é só de desenvolvimento: recusa `NODE_ENV=production` e recria os tenants a cada execução. Login de todos os usuários: `<user>@<slug>.test` / `Demo@123`.

- `cafe-fidelidade` ("Café da Praça"):
  - plano `fidelidade`;
  - usuários `admin@` e `caixa@`;
  - 3 cartões: Maria com 8 pontos, João com 3 e Ana com 10, pronta para resgatar.
- `padaria-fidelidade` ("Padaria Pão Quente"):
  - plano Essencial, com override `fidelidade` ligado;
  - regra de R$ 10 por ponto;
  - caixa aberto e cliente Carla Mendes, que tem cartão.

## Ligar para um cliente (backoffice)

- **Só Fidelidade:** assine o plano `fidelidade`. Ele é semeado pela migration, com o módulo `{fidelidade}`, 3 usuários e nenhum caixa aberto. A empresa entra direto em `/fidelidade`.
- **Junto do Caixa:** ligue o override do módulo `fidelidade` no tenant. Ligar ou desligar invalida o cache de entitlements, que dura 30 s.
- **Módulo desligado:** a API responde 403 `MODULE_DISABLED`; a página pública mostra "indisponível"; o worker de carteira pausa os envios; os ganchos do PDV e do Agendador ignoram com `MODULE_DISABLED` e nunca bloqueiam a venda.
- **Visão interna:** `GET /internal/admin/v1/loyalty/overview` e `GET /internal/admin/v1/tenants/:id/loyalty/summary` (CONTRACT §3).

## Variáveis de ambiente

Todas são opcionais. Sem as credenciais Google ou Apple, o cartão funciona só pelo link web e o botão da carteira correspondente não aparece. As chaves vêm só por env: nunca commite e nunca use valores inventados.

| Variável | Para quê |
|---|---|
| `LOYALTY_PUBLIC_WEB_URL` | Base do link do cartão web e do QR de adesão. Na falta dela, usa `FRONTEND_URL` |
| `LOYALTY_PUBLIC_API_URL` | URL pública da API. O `webServiceUrl` do passe Apple é esta URL + `/passkit` |
| `LOYALTY_OUTBOX_DISABLED` | `true` desliga o worker de atualização das carteiras |
| `LOYALTY_OUTBOX_INTERVAL_MS` | Intervalo do worker. Padrão: 15000 |
| `LOYALTY_GOOGLE_ISSUER_ID` | Issuer ID do Google Wallet |
| `LOYALTY_GOOGLE_SA_EMAIL` | E-mail da service account com acesso ao issuer |
| `LOYALTY_GOOGLE_SA_PRIVATE_KEY` | Chave PEM da service account. Aceita `\n` literal |
| `LOYALTY_GOOGLE_DEFAULT_LOGO_URL` | Logo https usado quando o programa não tem um |
| `LOYALTY_GOOGLE_ORIGINS` | Origens do JWT "Salvar no Google", separadas por vírgula. Padrão: `FRONTEND_URL` |
| `LOYALTY_APPLE_ENABLED` | `true` liga o passe Apple e o PassKit Web Service. Desligado, `/api/passkit/*` responde 404 |
| `LOYALTY_APPLE_PASS_TYPE_ID`, `LOYALTY_APPLE_TEAM_ID` | Pass Type ID (`pass.com.…`) e Team ID |
| `LOYALTY_APPLE_CERT_PEM`, `LOYALTY_APPLE_KEY_PEM`, `LOYALTY_APPLE_KEY_PASSPHRASE` | Certificado do Pass Type ID e sua chave, em PEM |
| `LOYALTY_APPLE_WWDR_PEM` | Certificado intermediário Apple WWDR (G4) |
| `LOYALTY_APPLE_APNS_HOST` | Host do APNs. Padrão: `https://api.push.apple.com` |

## Apple Wallet: certificados

1. Na conta Apple Developer, crie um Pass Type ID em Identifiers → Pass Type IDs.
2. Gere o certificado desse ID a partir de um CSR e baixe o `.cer`.
3. Converta para PEM:
   ```bash
   openssl x509 -inform der -in pass.cer -out cert.pem
   ```
4. Exporte a chave do Keychain como `.p12` e extraia o PEM:
   ```bash
   openssl pkcs12 -in key.p12 -nocerts -out key.pem
   ```
5. Baixe o WWDR G4 em apple.com/certificateauthority e converta para PEM.
6. Preencha as variáveis `LOYALTY_APPLE_*`. `LOYALTY_PUBLIC_API_URL` precisa ser **https e acessível pela internet**, porque o iPhone chama `…/passkit/v1/devices/...` para se registrar e baixar atualizações. O APNs usa o próprio certificado do passe, sem chave `.p8`.

Para validar o `.pkpass` sem um iPhone:

```bash
unzip -t pass.pkpass
```

```bash
openssl smime -verify -inform DER -in signature -content manifest.json -noverify
```

Os dois passaram nos testes, com um certificado autoassinado.

## Google Wallet: conta e Demo Mode

1. No Google Pay & Wallet Console, crie o emissor e anote o Issuer ID.
2. No Google Cloud, crie uma service account, habilite a Google Wallet API e adicione o e-mail da conta como usuário do emissor.
3. Contas novas ficam em **Demo Mode**: só usuários de teste cadastrados no console conseguem salvar o passe. Peça o acesso de publicação ao Google antes de vender para clientes reais.
4. A classe e o objeto são criados no "Salvar" via JWT. Depois disso, o worker faz PATCH na classe e no objeto, e um 404 significa que o cliente ainda não salvou.

## Testar num celular de verdade

- Exponha o front e a API por https, por exemplo com um túnel. Aponte `LOYALTY_PUBLIC_WEB_URL` e `LOYALTY_PUBLIC_API_URL` para eles.
- Abra `/f?e=<slug>` no celular, faça a adesão e salve na carteira.
- Credite no balcão: o passe atualiza em segundos, pelo APNs ou pelo PATCH do Google, conforme o intervalo do worker.
- No iPhone, o Safari não tem `BarcodeDetector`, então "Ler QR" não funciona lá. O operador de iPhone usa a busca. No Android e no desktop com Chrome a leitura funciona.

## Limitações conhecidas (v1)

- **Proximidade:**
  - a Apple garante o aviso na tela de bloqueio pelos `locations` e `relevantText` do passe, no raio configurado;
  - o Google recebe os `locations`, mas não garante uma notificação por geolocalização (decisão Q4).
- **Nova adesão com um celular já cadastrado** devolve o cartão existente:
  - quem souber o celular de alguém consegue abrir o cartão dessa pessoa e ver o primeiro nome, os pontos e o celular mascarado;
  - mitigações: rate limit por IP (10 escritas/min, 60 leituras/min) e dados mascarados;
  - aceito para a v1.
- **LGPD:**
  - "Excluir dados", feito no balcão por gerente ou pelo próprio cliente no cartão web, anonimiza nome e celular;
  - o link web para de funcionar e o passe Apple vira "anulado";
  - uma nova adesão com o mesmo celular cria um cartão novo.
- **Domínio:**
  - o módulo não tem FK para venda, OS ou produto. A referência é só `sourceRef`, por exemplo `caixa:sale:<id>`;
  - um evento sem cartão para o celular é ignorado com `NO_CARD` (decisão 7).
- **Cancelamento de venda** (`POST /api/sales/:id/cancel`):
  - devolve o estoque e lança uma saída no mesmo caixa;
  - é bloqueado com NFC-e ativa ou com o caixa fechado;
  - não cancela a NFC-e no fiscal.
- **Leitor de QR** sem dependência nova: usa só o `BarcodeDetector` nativo.

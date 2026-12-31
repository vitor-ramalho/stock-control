# UI contract — Fidelidade (painel, adesão, cartão web)   (← PRD, TECHPLAN)

Mobile-first: o alvo é 375 px, e 1024 px+ só alarga o conteúdo (`max-w-2xl` no painel). Os componentes
são os da casa (`components/ui/*`: Button, Card, Input, Label, Select, Badge, Dialog, ConfirmDialog,
states, loading-spinner), os ícones são `lucide-react`, os toasts são `sonner` e o QR sai de `qrcode`.
O texto é em pt-BR. Um estado que não estiver aqui é lacuna: pare e pergunte, não improvise.

O front é `output: export`, então as rotas são estáticas e os parâmetros vão na query.

## 0. Navegação e home
- A sidebar ganha o item **Fidelidade** (`/fidelidade`, ícone `Stamp`), módulo `fidelidade`, visível para
  todos os papéis.
- Tenant **sem `pdv`**: os itens **Painel** e **Relatórios** somem, porque dependem de vendas. O
  `/dashboard`, com `fidelidade` ligado e `pdv` desligado, faz `router.replace('/fidelidade')`.
  - Sem fidelidade e sem pdv, o comportamento atual fica como está.
  - O login continua mandando para `/dashboard`, e o redirect resolve o caso só-Fidelidade.
- A página `/fidelidade` usa `withAuth(withModule(Page, 'fidelidade'))`, então o módulo desligado mostra
  o `UpsellLock` que já existe.

## 1. `/fidelidade?tab=<balcao|clientes|historico|metricas|config>` (padrão: `balcao`)
O cabeçalho mostra "Fidelidade" e o nome do programa. As abas usam o mesmo padrão de botões de
`/cobrancas`. A aba **Configurar** só aparece para admin e manager (`usePermissions().canManageUsers`
ou o papel).

| Estado global | Gatilho | UI |
|---|---|---|
| carregando | `GET /loyalty/program` pendente | `PageLoading` |
| erro | falha no fetch | `ErrorState` com "Tentar de novo" |
| sem programa (admin/manager) | `program: null` | Card "Configure seu programa", botão que abre a aba Configurar |
| sem programa (caixa) | `program: null` | Card "O programa ainda não foi configurado. Fale com o gerente." |

### 1.1 Balcão
- **Topo:** um Input grande "Celular ou nome" (`inputMode=search`) e o botão **Ler QR** (ícone
  `ScanLine`).
  - A busca chama `GET /loyalty/cards?q=` com debounce de 300 ms a partir de 3 caracteres.
  - Os resultados formam uma lista de toque: nome, celular mascarado `(31) 9••••-0001` e
    `pontos/meta`.
- **Ler QR:** um Dialog com `<video>` e `BarcodeDetector({formats:['qr_code']})`.
  - Ao ler um UUID, chama `GET /loyalty/lookup/:serial` e abre o cartão.
  - Sem suporte ao `BarcodeDetector` ou sem permissão de câmera: "Câmera indisponível neste aparelho,
    busque pelo celular." O Dialog fecha e o foco vai para a busca.
- **Cartão selecionado:** um Card com o nome, o celular mascarado, uma barra de progresso
  `points/goal` e o texto `8/10 — faltam 2 pro prêmio`.
  - **Creditar +N:** é o botão primário, `h-14`, largura total. Com a regra `per_amount`, mostra antes
    um `CurrencyInput` "Valor da compra" e o botão fica desabilitado até haver valor.
  - **Resgatar prêmio:** fica visível só com `points >= goal`, estilo `success`, e abre um
    ConfirmDialog "Entregar: <prêmio>?".
  - **Desfazer último crédito:** botão `ghost`, mostrado por 15 min depois do crédito desta sessão.
  - **Ajustar:** só admin e manager; um Dialog com pontos ± e motivo, obrigatório com 3 ou mais
    caracteres.
  - **Excluir dados (LGPD):** só admin e manager; um ConfirmDialog que avisa que a ação não pode ser
    desfeita.
- **Confirmação visual do crédito:** o Card pisca em verde (`ring-4 ring-green-500`, 1,2 s), o saldo
  aparece grande e sai o toast "+1 ponto para Maria". O `requestId` é um `crypto.randomUUID()` por
  toque e fica desabilitado enquanto o crédito está pendente.

| Estado do balcão | UI |
|---|---|
| busca vazia | dica: "Busque pelo celular ou leia o QR do cartão do cliente" |
| busca sem resultado | "Nenhum cartão com esse celular. Mostre o QR de adesão para o cliente." e um link para a aba Configurar → QR |
| crédito ok | flash verde e toast |
| crédito `duplicate` | toast neutro "Crédito já registrado" |
| erro 409 `GOAL_NOT_REACHED` / `NOTHING_TO_UNDO` | toast de erro com a `message` da API |
| erro 403 `MODULE_DISABLED` | ErrorState "Módulo desligado. Fale com a softV." |

### 1.2 Clientes
Lista `GET /loyalty/cards?limit=100` com o mesmo filtro de busca. Cada linha mostra o nome, o celular
mascarado, os pontos e a última atividade (`dd/MM HH:mm`). O toque abre o cartão no Balcão (`?tab=balcao`,
com o cartão em estado de URL `&card=<id>`). Quando a lista está vazia: "Nenhum cliente aderiu ainda."

### 1.3 Histórico
`GET /loyalty/movements?limit=100`. Cada linha mostra o ícone por tipo (crédito `Plus`, estorno
`Undo2`, resgate `Gift`, ajuste `SlidersHorizontal`), o nome (ou "Cliente excluído" quando
`customerName` é null), um Badge de origem (Manual, Caixa ou Agendador), os pontos com sinal, o saldo
após, o motivo quando houver e a data. Quando a lista está vazia: "Sem movimentações ainda."

### 1.4 Métricas
`GET /loyalty/metrics`: quatro cards (Cartões emitidos, Ativos nos últimos 30 dias, Prêmios entregues,
Última atividade) e a lista dos "Últimos créditos" (10).

### 1.5 Configurar (admin/manager)
Formulário com `react-hook-form` + `zod`, espelhando `UpsertProgramDto`:
- nome; URL da logo (https); cor (`<input type=color>`);
- regra (radio: "1 ponto por compra/atendimento" ou "1 ponto a cada R$ X", com `CurrencyInput` de X);
- meta; prêmio; modo do resgate (radio "Zerar os pontos" ou "Descontar a meta");
- localização: lat, lng, raio (m, padrão 100) e o botão "Usar minha localização"
  (`navigator.geolocation`);
- texto de proximidade, contato e regras.

O botão Salvar faz `PUT /loyalty/program`. Um erro 400 aparece no campo.

Abaixo, o card **QR de adesão**, mostrado só com o programa salvo:
- o QR (`qrcode`, 240 px) de `${origin}/f?e=<slug>`, com o `slug` vindo de `GET /loyalty/program` →
  `{ program, slug }`;
- o link em texto com o botão Copiar;
- o botão **Imprimir**, que abre `window.print()` com um CSS de impressão que deixa só o cartaz: nome do
  programa, "Junte pontos e ganhe <prêmio>", o QR e "Aponte a câmera do celular".

## 2. Adesão pública `/f?e=<slug>`
Fora do `(dashboard)`, sem login, com fetch direto (igual a `/pagar`), `referrer: no-referrer` e
`robots noindex`. A página fica em `max-w-md` e usa a cor do programa no topo.

| Estado | Gatilho | UI |
|---|---|---|
| carregando | GET pendente | spinner |
| inexistente | 404 | "Programa não encontrado" |
| indisponível | `available:false` ou 403 | "Programa indisponível no momento." |
| formulário | `available:true` | logo, nome, "A cada N… ganhe <prêmio>"; campos Nome e Celular (máscara `(31) 99999-0000`); checkbox LGPD obrigatório "Concordo que <empresa> guarde meu nome e celular para o programa de pontos. Posso pedir a exclusão a qualquer momento."; botão **Quero meu cartão** |
| inválido | 400 | erro no campo celular: "Informe um celular válido com DDD" |
| limite | 429 | "Muitas tentativas. Tente de novo em 1 minuto." |
| sucesso | 200 | redireciona para `/f/cartao?e=<slug>&t=<token>` |

## 3. Cartão web `/f/cartao?e=<slug>&t=<token>`
`GET /public/loyalty/:slug/cards/:token`.

| Estado | UI |
|---|---|
| carregando / 404 | spinner / "Cartão não encontrado" |
| ok | cartão visual: cor do programa, logo, nome do programa, primeiro nome, `progressText`, barra de progresso e o QR do `serial` (para o operador ler); verso: regras (`termsText`) e contato |
| Wallet | os botões vêm em ordem por user agent: iOS mostra Apple primeiro, Android mostra Google primeiro. o selo oficial "Adicionar à Carteira do Google" (SVG do Google em `public/wallet/`, link `wallet.google`) e "Adicionar à Apple Wallet" (link `wallet.apple`) só aparecem quando a URL não é null. Sem nenhuma URL, o texto é "Guarde este link: ele é o seu cartão." |
| programa indisponível | o cartão aparece em cinza, com "Programa pausado: seus pontos estão guardados" |
| exclusão | link discreto "Excluir meus dados", que abre um ConfirmDialog, chama `DELETE` e mostra a tela "Seus dados foram excluídos." |

## Formas da API pública (o backend implementa na etapa 3)
```
GET  /public/loyalty/:slug            → { available: true, tenantName, program: { name, logoUrl, color, goal, rewardDescription, ruleText, termsText, contactText } }
                                       | { available: false, tenantName }        (404 slug desconhecido)
POST /public/loyalty/:slug/enroll     { name, phone, consent: true } → { token, created }
GET  /public/loyalty/:slug/cards/:t   → { available, program: {...igual}, card: { firstName, phoneMasked, points, goal, progressText, serial },
                                          wallet: { google: string|null, apple: string|null } }
DELETE /public/loyalty/:slug/cards/:t → { deleted: true }
```

## 4. Leitura do QR impresso `/f?e=<slug>&q=<qrKey>` (v1.3)

A leitura começa sozinha ao abrir a página: escanear é o gesto inteiro. Quando `program.locationRequired` está ligado, a página pede a posição do navegador só nesse momento.

| Estado | Gatilho | Tela |
|---|---|---|
| Carregando | abrindo ou localizando | cabeçalho do programa, spinner e "Confirmando que você está na loja…" (quando houver localização) |
| Pedir celular | `need_phone` (sem cookie) | campo "Seu celular" + "Pontuar" |
| Adesão | `need_enroll` | celular (só leitura), Nome, consentimento LGPD, "Criar cartão e pontuar" |
| Celular inválido | 400 | o formulário continua, com "Informe um celular válido com DDD" |
| Pontuou (cookie) | `credited` + `card` | faixa animada "+1 ponto!", nome e progresso, botão Google (Android) ou a dica "tela inicial", e "Ver meu cartão" |
| Pontuou (sem cookie) | `credited` + `minimal` | "+1 ponto!", "Cartão de M.", progresso, Google ou dica, e "Para ver o cartão completo e resgatar, use o celular onde você criou o cartão" |
| Cooldown | 409 `COOLDOWN` | relógio, "Você já pontuou agora há pouco", "Próximo ponto a partir de dd/mm, hh:mm" |
| Limite por dispositivo | 409 `DEVICE_LIMIT` | relógio, "Este celular já pontuou outro cartão agora há pouco" |
| Longe | 403 `TOO_FAR` | pino riscado, "Você parece longe da loja", "Tentar de novo" |
| Sem localização | permissão negada ou erro do navegador, ou 403 `LOCATION_REQUIRED` | pino riscado, "Precisamos da sua localização" ("só confirma que você está na loja e não é guardada"); bloco "Como permitir a localização" com os passos de iPhone (Safari) e Android (Chrome); "Tentar de novo" |
| QR antigo | 404 `QR_INVALID` | "Este QR não vale mais. Peça o QR atual no balcão." |
| Programa fora | 403 `MODULE_DISABLED`/`TENANT_INACTIVE` | "Programa indisponível no momento." |
| Limite/rede | 429 ou outro erro | mensagem + "Tentar de novo" |

## 5. Cartão web e adesão (mudanças da v1.3)

- **`/f/cartao?e=<slug>` sem `t`:** abre o cartão do cookie (`GET :slug/me`). É também o destino do link do passe Google; sem cookie, mostra "Cartão não encontrado".
- **Resgatar agora:**
  - aparece só com `canManage` e com o programa disponível, quando os pontos já atingiram a meta;
  - antes pede confirmação ("Faça isso na frente do atendente…");
  - depois mostra o comprovante em tela cheia na cor do programa: presente pulando, "RESGATADO" pulsando, o prêmio, "hh:mm, dd/mm/aaaa", "agora: hh:mm:ss" correndo e "Mostre esta tela ao atendente".
- **Excluir meus dados:** só com `canManage`. Sem ele, o texto é "Para excluir seus dados, peça no estabelecimento."
- **Adesão de um celular que já tem cartão, num navegador sem o cookie:** mostra a versão mínima (§4 "Pontuou (sem cookie)", sem o "+1").
- **Wallet:**
  - só o botão Google, e só no Android, enquanto a Apple está adiada;
  - nos outros casos aparece a dica "adicione esta página à tela inicial".

# PRD — Cartão Fidelidade Digital (módulo `fidelidade`)
Status: **approved** (Ômega, 30/12/2026) · Stakeholder: Ômega (pelo dono) · Squad Caixa (Bento) · Data: 30/12/2026

Fontes: `softv-admin/docs/specs/fidelidade/CONTRACT.md` (v1, decisões fechadas) e `PROMPT.md` (escopo do dono).
Este PRD cobre só o lado do softV Caixa: as seções 1, 2 e 3 do contrato.

## Problema / por quê
O pequeno comércio usa cartão de papel com carimbo: o cliente perde, e o lojista não sabe quem volta.
A softV quer um cartão de pontos na Apple/Google Wallet, sem app, vendável sozinho (produto de entrada)
ou junto do Caixa e do Agendador. Sem Caixa nem Agendador, ele funciona no modo manual.

## Usuários e tarefa
- **Dono/gerente do tenant (admin/manager):** configura o programa, imprime o QR de adesão, vê métricas e
  ajusta saldo com motivo.
- **Operador de balcão (qualquer papel, inclusive caixa):** acha o cartão (câmera ou celular), credita com
  um toque, desfaz o último crédito e registra o resgate.
- **Cliente final (sem login):** escaneia o QR do balcão, informa nome e celular, aceita a LGPD e adiciona
  o cartão à Wallet, ou usa o cartão web. Pode pedir a exclusão.
- **softV (softv-admin):** liga e desliga o módulo e vê a adoção (overview e summary).

## Escopo
**Dentro**
1. `ModuleKey.FIDELIDADE = 'fidelidade'`, sem dependências; plano `fidelidade` semeado (só esse módulo)
   para aprovar uma empresa só-Fidelidade sem `DEFAULT_MODULES`.
2. Domínio `loyalty_*`: programa (1 por tenant), cartão, movimentações, dispositivos Apple, outbox da
   Wallet. Nenhuma FK para venda, OS ou produto; a ligação é só `sourceRef`.
3. `LoyaltyLedgerService.credit / reverse / redeem / adjust`: serviço único, idempotente por
   `(tenantId, sourceRef, kind)`, sem saldo negativo, auditável.
4. Painel mobile-first `/fidelidade`: configuração, QR de adesão (imprimir), balcão (buscar, creditar,
   desfazer, resgatar), clientes, histórico com origem e métricas.
5. Adesão pública `/f/<slug>` e cartão web `/f/<slug>/c/<token>`, com exclusão a pedido.
6. Google Wallet: Loyalty Class por tenant, Loyalty Object por cartão, link "Save to Google Wallet" (JWT
   RS256) e PATCH dos pontos via outbox.
7. Apple Wallet atrás de `LOYALTY_APPLE_ENABLED`: `.pkpass` assinado (node-forge, já instalado), PassKit
   Web Service completo e push APNs (HTTP/2 nativo do Node).
8. Proximidade: `locations` + `relevantText` (Apple) e `locations` (Google), a partir do lat/long/raio.
9. Ganchos do PDV: venda finalizada com cliente vinculado credita; cancelamento estorna.
10. Rota `POST /integrations/inbound/loyalty-events` (contrato §2).
11. Rotas `GET /internal/admin/v1/loyalty/overview` e `/tenants/:id/loyalty/summary` (contrato §3).
12. Seeds locais, GIFs Playwright e README da funcionalidade.

**Fora (contrato §5 e mais):** expiração de pontos, mais de um programa por tenant, campanhas e push de
marketing, resgate no PDV (o resgate é só pelo painel nesta v1), cobrança automática, app nativo, upload
de imagem de logo (a logo é uma URL https, veja a Q5).

## Regras de negócio
- **R1, regra de pontos:** `per_visit` dá 1 ponto por evento; `per_amount` dá `floor(valor / X)` pontos.
  Um evento abaixo de X (ou sem valor) vira um crédito de 0 pontos: fica no histórico e o estorno
  correspondente devolve `reversed`, sem precisar de um `reason` novo no contrato.
- **R2, meta e prêmio:** `goal` (padrão 10) e `rewardDescription`. O resgate só acontece com
  `points >= goal`. O modo de resgate é `reset` (zera o saldo) ou `subtract` (desconta a meta), à escolha
  do programa.
- **R3:** os pontos nunca ficam negativos. Um estorno maior que o saldo zera o saldo e registra o valor
  efetivamente estornado.
- **R4, idempotência:** `(tenantId, sourceRef, kind)` é único. A repetição devolve `duplicate`, sem efeito.
  - O crédito manual usa `sourceRef = manual:<uuid do cliente HTTP>`, assim um duplo toque não credita
    duas vezes.
  - Venda: `caixa:sale:<saleId>`. Agendador: o `externalRef` do contrato.
- **R5, desfazer:** desfaz só o último crédito manual do cartão, feito há no máximo 15 minutos e ainda
  não estornado. Vira um `reversal` com o mesmo `sourceRef`.
- **R6, ajuste:** o ajuste é manual, ± pontos, exige motivo (3 caracteres ou mais) e é só para
  admin/manager.
- **R7, sem cartão (decisão 7):** uma venda ou atendimento de um telefone sem cartão devolve
  `ignored: NO_CARD`. O cartão só nasce pela adesão, com consentimento.
- **R8, módulo desligado ou tenant suspenso (decisão 4):**
  - O painel devolve 403 `MODULE_DISABLED`, a adesão mostra "programa indisponível" e todo crédito ou
    resgate é recusado.
  - O PDV continua vendendo normalmente: o gancho só registra `ignored: MODULE_DISABLED` e não falha.
  - Nada é apagado. O outbox não gera atualização enquanto o módulo estiver desligado.
- **R9, multi-tenancy:** o cartão é único por `(tenantId, phoneE164)`. O mesmo celular em outro tenant é
  outro cartão. Toda query filtra por `tenantId`.
- **R10, LGPD:** a adesão grava só nome e celular, mais `consentAt`. A exclusão anonimiza o cartão (nome
  e celular viram null, status `deleted`) e mantém as movimentações sem dados pessoais, para as
  métricas. Os logs nunca levam nome ou telefone.
- **R11, Wallet nunca bloqueia (decisão 6):** todo movimento grava uma linha no outbox na mesma
  transação. Um worker envia com retry e backoff.

## Critérios de aceite
1. Dado um tenant só com `fidelidade`, quando o admin loga, então cai em `/fidelidade`, a navegação mostra
   só o que está ativo e nenhuma tela de PDV, caixa ou estoque aparece ou quebra.
2. Dado o módulo desligado, então `/loyalty/*` devolve 403 `MODULE_DISABLED`, a página de adesão mostra
   "programa indisponível", e o inbound devolve 403 `MODULE_DISABLED`. Ao religar, saldo e histórico
   voltam intactos.
3. Dado um programa configurado, quando o cliente adere com nome, celular válido e consentimento, então
   nasce um cartão com serial e token. Repetir com o mesmo celular devolve o mesmo cartão.
4. Dado um celular inválido ou sem consentimento, então a adesão devolve 400.
5. Quando o operador busca por celular e credita, então o saldo sobe pela regra, o histórico mostra
   `manual`, e repetir o mesmo `requestId` não credita de novo.
6. "Desfazer" estorna o último crédito manual dentro de 15 min; fora da janela, ou já desfeito, devolve
   409.
7. O resgate com `points < goal` devolve 409 `GOAL_NOT_REACHED`; com a meta atingida, registra o prêmio e
   aplica `reset` ou `subtract`.
8. O ajuste sem motivo devolve 400; o ajuste feito por caixa devolve 403; nenhuma operação deixa o saldo
   negativo.
9. O mesmo celular em dois tenants gera dois cartões independentes; um tenant nunca lê o cartão de
   outro.
10. Uma venda finalizada no PDV com cliente cujo celular tem cartão credita `caixa:sale:<id>`. Sem
    cartão, registra NO_CARD e a venda passa. O cancelamento da venda estorna. Uma falha da fidelidade
    nunca falha a venda.
11. O inbound do Agendador cumpre o contrato §2 por inteiro: auth, 400/401/403/429, `credited`,
    `reversed`, `duplicate`, `ignored` (NO_CARD, NOT_CREDITED, PROGRAM_NOT_CONFIGURED).
12. O link do Google gera um JWT RS256 válido com a classe e o objeto. Cada movimento enfileira um PATCH.
    A falha fica no outbox com retry e não afeta o crédito. Tudo isso é testado com mock HTTP.
13. Com `LOYALTY_APPLE_ENABLED=true` e o certificado por env, o `.pkpass` gerado tem `pass.json`,
    `manifest.json` e `signature` válidos (testado com cert autoassinado gerado no teste). O Web Service
    cumpre os 5 endpoints da Apple. Com a flag desligada, a adesão no iOS mostra o cartão web.
14. O passe leva `locations` e `relevantText` quando o programa tem localização.
15. O overview e o summary internos seguem o contrato §3, sem tenants internos e sem dados pessoais.
16. O pedido de exclusão anonimiza o cartão; ele some do painel, e as métricas continuam somando.

## Sinal de sucesso
O tenant só-Fidelidade opera o balcão inteiro pelo celular. Os GIFs mostram os 7 fluxos pedidos.

## Dúvidas para o Ômega (com recomendação)
- **Q1: o cancelamento de venda não existe no PDV hoje.** Não há `SaleStatus.CANCELLED` em uso, nem rota
  ou tela. O critério "cancelamento estorna" pede uma. **Recomendo** um cancelamento mínimo
  `POST /sales/:id/cancel`, com estas regras:
  - quem pode: admin/manager;
  - só a venda `closed` e com o caixa daquela venda ainda aberto;
  - devolve o estoque (movimento IN, origem `pos-cancel`) e lança uma saída "Estorno venda #X" no mesmo
    caixa;
  - devolve 409 se houver NFC-e autorizada ou em andamento ("cancele a NFC-e primeiro");
  - chama `reverse` da fidelidade.
  
  A alternativa seria só expor o gancho e deixar a tela de cancelamento para depois, o que deixa o GIF
  "cancelamento estornando" sem tela.
- **Q2: vínculo venda ↔ cartão.** **Recomendo** usar o celular do `Customer` já vinculado à venda,
  normalizado para E.164, e casar com o cartão. Assim não entra FK nem coluna nova em `sales`. Sem
  cliente ou sem celular, a venda não credita.
- **Q3: plano "Fidelidade".** **Recomendo** semear um plano `fidelidade` (módulos `{fidelidade}`) na
  migração. O softv-admin aprova a empresa com esse plano, e a empresa nasce só-Fidelidade pelo fluxo de
  aprovação que já existe. O preço fica no softv-admin (Fase 3).
- **Q4: Google `locations`.** A documentação atual do Google marca o campo de geolocalização da
  classe/objeto como sem efeito de notificação em parte dos casos. **Recomendo** preencher o campo
  assim mesmo, documentar a limitação no README e garantir a proximidade pela Apple.
- **Q5: logo.** **Recomendo** uma URL https da logo na v1, porque o Google exige uma URL pública e o
  Apple embute o PNG no `.pkpass`, baixado na geração. Upload de arquivo fica fora. Sem logo, o passe
  sai só com o nome.
- **Q6: papel do operador.** **Recomendo** que creditar, desfazer e resgatar sejam permitidos a
  admin/manager/caixa, e que configurar e ajustar sejam só de admin/manager.
- **Q7: resgate no PDV.** O contrato §5 tira o "resgate no PDV antes da etapa 7". **Recomendo** deixar o
  resgate só no painel em toda a v1: o PDV fica só com crédito e estorno.

## Decisões do Ômega (30/12/2026)
- Q1 aprovado com condições: commit separado `feat(pos)`; testes de estoque devolvido, saída no mesmo caixa,
  409 com NFC-e autorizada/em andamento, 409 com caixa fechado, 403 por papel; auditoria de quem cancelou;
  o reverse da fidelidade roda fora da transação da venda (falha nunca impede o cancelamento); cancelamento
  fiscal de NFC-e fora.
- Q2 aprovado: um helper único de normalização E.164, usado pelo PDV, pelo inbound e pela adesão.
- Q3 aprovado: plano `fidelidade` = {fidelidade}; o tenant só-Fidelidade abre direto em /fidelidade, testado.
- Q4, Q5 (URL https validada no DTO), Q6, Q7 aprovados.
- LGPD: a exclusão anonimiza nome e telefone; uma nova adesão com o mesmo celular cria um cartão novo.
- `/f/<slug>`: rate limit por IP na adesão; token do cartão web com ≥128 bits, não enumerável (256 bits aleatórios).

## Delta v1.3 (30/12/2026, CONTRACT emenda v1.3, aguardando ok do Ômega)

A 1ª versão comercial passa a ser um **QR impresso e fixo + o cartão do cliente**. O estabelecimento não opera tela nenhuma. O painel e o crédito manual ficam no código, mas não são requisito da v1. A Apple fica adiada: nesta versão a Wallet é só Google, e o iPhone usa o cartão web.

**Regras novas**
- **R11. QR fixo:**
  - um por programa, em `/f?e=<slug>&q=<qrKey>` (o front é export estático);
  - a `qrKey` tem 256 bits e nunca sai da API, só dentro da imagem;
  - a softV gira a chave pelo backoffice, e o QR antigo dá `QR_INVALID`.
- **R12. Identidade por cookie:** é o cookie httpOnly `lfc_<slug>`, gravado na adesão. Sem cookie, a página pede o celular:
  - celular com cartão: credita e mostra a versão mínima (inicial e pontos), sem token e sem cookie;
  - celular sem cartão: nome + consentimento fazem a adesão, creditam o 1º ponto e gravam o cookie.
- **R13. Leitura vale sempre 1 ponto:** com `sourceRef` = `qr:<uuid>` e origem `qr`.
- **R14. Antifoto:**
  - **cooldown** por cartão: `cooldownHours`, padrão 12, só nos créditos `qr` → 409 `COOLDOWN` com `nextAt`;
  - **localização:** quando o programa tem lat/lng e `locationCheck` (ligado por padrão), a leitura só vale dentro de `raio + 200 m`. Sem posição → 403 `LOCATION_REQUIRED`; longe → 403 `TOO_FAR`. A posição não é guardada;
  - **1 cartão por dispositivo por cooldown:** cookie `lf_dev`, guardado como hash na movimentação → 409 `DEVICE_LIMIT`;
  - **rate limit por IP:** 10 escritas/min;
  - o cooldown e o limite por dispositivo são checados sob lock (cartão + advisory do dispositivo), então leituras simultâneas não passam juntas.
- **R15. Resgate pelo cliente:**
  - "Resgatar agora" no cartão web, só com o cookie;
  - origem `web`, idempotente por `requestId`;
  - mostra um comprovante grande e animado ("RESGATADO — prêmio — hh:mm, data"), com um relógio correndo.
- **R16. Exclusão LGPD pelo cliente:** só com o cookie (`DELETE /me` ou `/cards/:token` com o cookie igual). Sem ele: "peça a exclusão no estabelecimento".
- **R17. A re-adesão de um celular que já tem cartão, num navegador sem o cookie,** devolve só a versão mínima. Ela não revela o token, não grava cookie e não permite excluir.
- **R18. API interna** (formato do Davi):
  - `GET/PUT /internal/admin/v1/tenants/:id/loyalty/program` → `{program|null, slug}`, sem `qrKey`;
  - `POST …/rotate-qr` → `{rotatedAt}`;
  - `…/qr.png` (só o QR, 1200 px) e `…/qr.pdf` (cartaz A5) como attachment;
  - erros: 404 `TENANT_NOT_FOUND`/`PROGRAM_NOT_CONFIGURED`, 400 `VALIDATION_ERROR`.
- **R19. Google:** `merchantLocations` na classe e no objeto, que dispara as Nearby notifications. O link do passe aponta para `/f/cartao?e=<slug>`, sem token.

**Critérios de aceite novos** (cobertos em `test/loyalty-qr.e2e-spec.ts`, 19 testes):
- scan sem cookie → `need_phone` → `need_enroll` → crédito com cookie;
- 2ª leitura → `COOLDOWN`;
- mesmo dispositivo e 2º cartão → `DEVICE_LIMIT`;
- 6 leituras simultâneas → exatamente 1 crédito;
- 1 dispositivo e 2 cartões simultâneos → 1 crédito + `DEVICE_LIMIT`;
- longe → `TOO_FAR`; sem posição → `LOCATION_REQUIRED`;
- resgate sem cookie → 403; abaixo da meta → 409; repetido → `duplicate`;
- rotate invalida o QR antigo;
- API interna no formato do contrato.
Em `test/loyalty.e2e-spec.ts`: re-adesão sem cookie não expõe token e não exclui.

**Pendências de contrato** (pedidas ao Ômega):
- (a) `lastEvents.origin` passa a incluir `qr` e `web`;
- (b) o `qr.png` sai sem texto e sem logo, e o `qr.pdf` sai sem logo na v1.

# PRD — Deploy em produção + landing page de venda + impressão do cupom fiscal
Status: approved (rev. 2) · aprovado pelo Stakeholder em 2026-12-18 · Stakeholder: Vitor · Date: 2026-12-18

## Problema / por quê
O ERP (NestJS + Postgres + Next.js) só roda em dev. Para começar a vender precisamos (1) do backend em
produção, seguro e com backup, gastando o mínimo de infra; (2) do frontend rodando na máquina de cada
cliente como PWA, falando com o backend central; (3) de uma landing page pública que leve ao contato e
ao cadastro; (4) de o PDV imprimir o cupom fiscal (DANFE NFC-e) na impressora térmica do caixa.

## Usuários & job-to-be-done
- **Lojista (cliente pagante):** instala o sistema no computador do caixa/escritório, faz login e opera
  estoque, PDV, caixa e emissão fiscal sem depender de nós.
- **Visitante/prospect:** chega na landing, entende o que o produto faz e quanto custa, e se cadastra ou
  fala com a gente.
- **Nós (operação):** subimos versões, restauramos backup e acompanhamos se o servidor está no ar.

## Decisões já tomadas pelo Stakeholder
- Só o **backend** (API + Postgres + worker fiscal + certificados) roda como serviço na infra.
- O **frontend do app é um PWA, sem instalador**: arquivos estáticos (`next export`) servidos pelo mesmo
  VPS, só como arquivos (sem servidor Node do Next), instalados e cacheados no navegador de cada usuário.
  Roda na máquina do cliente; a infra só entrega os arquivos (custo ~0).
- **Servidor no Brasil** (latência menor no PDV), aceitando custo um pouco maior.
- **Cadastro público aberto**; a empresa nasce **inativa** (já é assim no código, `auth.service.ts:32`) e
  só o Stakeholder, como SUPERADMIN, ativa pelo backoffice (`PATCH backoffice/tenants/:id/status`, que já
  existe).
- **Landing sem preço**: só apresentação + CTA de contato (e link para cadastro).
- **Impressão do cupom fiscal em impressora térmica** entra no escopo, sem instalar nada na máquina do
  cliente (só o driver da impressora).
- Infra com o **menor custo possível**: um único VPS com Docker (ver análise na conversa de 2026-12-18:
  worker fiscal em `setInterval` e certificados A1 em disco exigem processo sempre ligado + disco
  persistente).
- Os `.p12` commitados são só de teste (não precisam de revogação).
- Domínio: o Stakeholder ainda vai escolher (não bloqueia o plano técnico; bloqueia o go-live).

## Escopo
- **Dentro:**
  - Backend em produção num VPS: Docker Compose de produção (API, Postgres não exposto, proxy com HTTPS
    automático), segredos fora do repositório, Node LTS atual, migrations no deploy.
  - Backup diário do Postgres + pasta de certificados para storage externo barato, com restauração testada.
  - Seed de produção sem `admin@example.com`/`admin123`.
  - CORS do backend aceitando o frontend local (hoje aceita uma única origem, `FRONTEND_URL`).
  - Frontend do app como PWA (exportação estática + manifest + service worker), instalável pelo
    navegador, apontando para a URL de produção da API; atualização automática ao publicar uma versão nova.
  - Usuário SUPERADMIN de produção criado de forma segura (não pelo seed padrão) para operar o backoffice.
  - Landing page pública: já existe um rascunho em `erp-frontend/app/page.tsx`, que deve ser revisado,
    **sem preço**, com CTA de contato (e link para cadastro) e as páginas legais (termos de uso +
    política de privacidade/LGPD). Servida do mesmo VPS.
  - Impressão do cupom fiscal (DANFE NFC-e) a partir do PDV, formatado para bobina térmica (80 mm, e
    58 mm se couber sem esforço), usando o HTML que o backend já gera (`GET fiscal-documents/:id/danfe`),
    via impressão do navegador. Impressão sem a caixa de diálogo é feita pela configuração documentada
    do Chrome (`--kiosk-printing`), não por software instalado.
  - Domínio próprio + HTTPS na API e na landing.
  - Limpeza de higiene: `.secure-files/` no `.gitignore` e arquivos de teste fora do repositório.
- **Fora (não-objetivos):**
  - Cobrança automática/assinatura recorrente (no começo: Pix/boleto manual).
  - Modo offline do PDV / contingência offline de NFC-e.
  - Instalador/app desktop (Tauri/Electron) e qualquer software instalado no cliente além do driver da
    impressora.
  - Impressão direta ESC/POS (WebUSB/Serial/QZ Tray), abertura de gaveta, balança.
  - Preço na landing.
  - Alta disponibilidade, múltiplos servidores, autoscaling.
  - Monitoramento pago (APM, etc.).
  - Apps mobile.

## Critérios de aceite
1. Dado o VPS provisionado, quando rodo o procedimento de deploy documentado, então API e Postgres sobem
   via Docker Compose de produção, as migrations rodam e `https://<api-domínio>` responde com certificado
   válido.
2. Dado o ambiente de produção, então o Postgres não fica acessível pela internet e nenhum segredo
   (senha do banco, `JWT_SECRET`, `SECRET_ENCRYPTION_KEY`) está no repositório ou com valor padrão.
3. Dado um banco de produção recém-criado, quando o seed roda, então não existe o usuário
   `admin@example.com` nem a senha `admin123`.
4. Dado o backup diário, quando restauro o último backup num banco/pasta vazios, então os dados e os
   certificados A1 voltam e um login funciona (testado pelo menos uma vez antes do primeiro cliente).
5. Dado um usuário no Chrome/Edge do Windows, quando abre o app e escolhe "Instalar", então o app abre em
   janela própria e, após o login, opera produtos, estoque, PDV, caixa e fiscal contra a API de produção;
   no servidor não roda nenhum processo de frontend (só arquivos estáticos).
6. Dada uma nova versão do frontend publicada, quando o usuário reabre o app, então ele passa a usar a
   versão nova sem reinstalar nada.
7. Dado um visitante em `https://<domínio>`, então vê a landing com o que o produto faz, **sem preço**,
   um CTA de contato, um link para cadastro, e links para os termos e a política de privacidade.
8. Dado um cliente emitindo NFC-e, quando o backend está em produção, então o worker fiscal processa a
   fila de forma contínua (processo sempre ligado) e os certificados persistem entre deploys/reinícios.
9. Dado o repositório, então `.secure-files/` está no `.gitignore` e não há certificados nem
   `.env` versionados.
10. O custo mensal recorrente de infra fica documentado e é o do VPS de menor custo no Brasil que roda a
    stack (API + Postgres + proxy), + domínio + storage de backup.
11. Dado um visitante que se cadastra, então a empresa é criada inativa e ele não consegue usar o sistema
    até o SUPERADMIN ativá-la no backoffice; depois da ativação, o login funciona.
12. Dado o backoffice, então só o usuário SUPERADMIN acessa; nenhum usuário de empresa vê ou chama
    `/backoffice` (403).
13. Dada uma venda no PDV com NFC-e autorizada, quando o caixa imprime, então sai na impressora térmica
    (80 mm) o DANFE NFC-e legível, com QR Code e chave de acesso, sem cortar margens nem sair a tela
    inteira do PDV.
14. Dado o Chrome configurado conforme o guia documentado (`--kiosk-printing` + térmica como padrão),
    quando a venda é finalizada, então o cupom imprime sem abrir a caixa de diálogo.

## Sinal de sucesso
Primeiro cliente pagante operando (vendas no PDV + NFC-e autorizada) a partir do frontend local contra a
API de produção, com backup diário rodando.

## Perguntas em aberto
(Rev. 1 respondida pelo Stakeholder em 2026-12-18: PWA, sem instalador, cadastro aberto + ativação no
backoffice, landing sem preço, servidor no Brasil.)
1. **Domínio**: o Stakeholder vai pesquisar. Não bloqueia o techplan; bloqueia o go-live.
2. **Modelo/largura da impressora térmica** dos primeiros clientes (80 mm assumido). Se for 58 mm ou se
   alguma não tiver driver Windows, avisar.
3. ~~Canal de contato do CTA~~ → **WhatsApp + e-mail** (número do WhatsApp: o Stakeholder envia depois;
   placeholder até lá).
4. **UF do 1º cliente: MG** → homologação NFC-e na SEFAZ-MG (tarefa 9).

<!-- Perguntas da rev. 1 (resolvidas) -->
<!--
1. **Por que o front local?** Servir o front estático do mesmo VPS custa ~R$ 0 a mais. Se o objetivo for
   desempenho, funcionamento offline ou integração com periférico (impressora térmica, balança, gaveta),
   isso muda a forma de empacotar. Qual é o motivo?
2. **Forma do front local:**
   (a) app desktop instalável (Tauri ou Electron) com atualização automática;
   (b) pasta de arquivos estáticos (`next export`) aberta no navegador / servidor local simples;
   (c) PWA instalável a partir de uma URL.
   O código atual permite exportação estática (tudo é client-side, token em `localStorage`, sem rotas
   dinâmicas nem route handlers). Recomendação: (a) com Tauri se precisar de periféricos/offline;
   senão (c).
3. **Sistema operacional dos clientes:** só Windows? Instalador Windows sem assinatura de código mostra o
   alerta do SmartScreen; o certificado de assinatura custa em torno de US$ 100–400/ano. Aceitamos o alerta
   no começo?
4. **Cadastro:** `/auth/register` público e self-service, ou liberado só por nós após o pagamento?
5. **Preço e forma de cobrança** que aparecem na landing.
6. **Região do VPS:** Europa (mais barato, ~200 ms até o Brasil) ou Brasil (mais caro, menor latência no
   PDV)?
7. **Domínio:** nome do produto/domínio a registrar.
-->

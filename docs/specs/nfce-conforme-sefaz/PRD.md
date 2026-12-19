# PRD — NFC-e conforme SEFAZ (emissão própria, MG)
Status: draft · Stakeholder: dono do produto · Date: 2026-12-19
Origem: bloqueio fiscal encontrado em `deploy-producao` (tarefa 8 parada). Decisão: **opção A**, emissão própria integrada direto com a SEFAZ (sem API fiscal de terceiros).

## Problema / por quê
O PDV já envia a NFC-e para a SEFAZ (SOAP com certificado A1, endpoints de MG, série/numeração, CSC, QR Code), mas o XML gerado **não passa na SEFAZ**:
- a chave de acesso é falsa (montada com ids do banco);
- faltam campos obrigatórios em `ide` (cNF, cDV, natOp), em `total/ICMSTot` (só vProd e vNF) e em `pag` (sempre "99 - outros");
- NCM `99999999` e CFOP `5102` são preenchidos à força, e o telefone do emitente cai num valor falso;
- o produto não tem campos fiscais (NCM, CFOP, origem, CST/CSOSN, unidade);
- o validador só confere se algumas tags existem, sem usar o XSD oficial.

Sem isso, nenhuma venda sai com nota válida, e não dá para vender para o primeiro cliente (MG).

## Usuários e job-to-be-done
- **Operador de caixa:** fecha a venda e o cupom sai autorizado sem ter que pensar em nota.
- **Dono/gerente da loja:** cadastra os dados fiscais dos produtos uma vez; cancela ou inutiliza nota quando precisa.
- **Nós (SUPERADMIN):** levamos cada estabelecimento de homologação para produção com segurança.

## Escopo
**Dentro:**
- NFC-e modelo 65, layout 4.00, **somente MG**, ambientes homologação e produção.
- Chave de acesso real (cUF, AAMM, CNPJ, mod, série, nNF, tpEmis, cNF aleatório, cDV módulo 11).
- XML completo conforme o Manual de Orientação do Contribuinte e as Notas Técnicas vigentes: ide, emit, dest (opcional, CPF/CNPJ do consumidor), det/prod/imposto, total, transp (modFrete 9), pag, infAdic, infRespTec se exigido, infNFeSupl (já feito).
- **Dados fiscais no produto:** NCM, CFOP, origem, CST/CSOSN, unidade comercial, CEST quando aplicável. Sem eles, a emissão é bloqueada com mensagem clara. Os valores padrão falsos são removidos.
- **Formas de pagamento** do PDV mapeadas para tPag (dinheiro, crédito, débito, PIX), com troco (vTroco) e grupo de cartão não integrado.
- **Validação offline contra o XSD oficial** antes de transmitir.
- Fluxos na SEFAZ-MG: status do serviço, autorização, consulta por chave, **cancelamento** (evento 110111) e **inutilização** de numeração.
- Robustez: timeout ou queda da SEFAZ não perde a venda nem duplica a nota (consulta pela chave antes de reenviar).
- Passagem de homologação para produção por estabelecimento, só no backoffice (SUPERADMIN), depois de pelo menos uma autorização bem-sucedida em homologação.

**Fora (não-objetivos):**
- NF-e modelo 55, outras UFs, SAT/MF-e.
- TEF / cartão integrado (tpIntegra=1).
- MDF-e, CT-e, NF-e de devolução e carta de correção (CC-e não existe para NFC-e).
- Cálculo de ICMS-ST e regime normal com crédito, **se** o primeiro cliente for do Simples (ver pergunta 1).
- Contingência offline (tpEmis 9), **a menos** que o Stakeholder decida incluir (ver pergunta 2).

## Critérios de aceite
1. **Chave de acesso:** dada uma nota com UF MG, CNPJ, série e número conhecidos, a chave tem 44 dígitos no layout oficial, o cNF é aleatório e diferente do nNF, e o cDV confere pelo módulo 11. Coberto por teste unitário com vetor conhecido.
2. **XSD:** para cada cenário de teste, o XML assinado valida contra o pacote de schemas oficial vigente da NFC-e 4.00, num teste automatizado que roda sem rede. Cenários: 1 item; vários itens; desconto; cada forma de pagamento; com e sem CPF do consumidor.
3. **Bloqueio por dado fiscal:** dado um produto sem NCM, CFOP, origem ou CST/CSOSN, quando a venda pede emissão, então a nota não é transmitida e o erro diz qual produto e qual campo faltam. Nenhum valor fictício (NCM 99999999, telefone falso) aparece em nenhum XML.
4. **Cadastro:** o dono da loja preenche e edita os campos fiscais na tela de produto; NCM com 8 dígitos e CFOP com 4 são validados.
5. **Pagamento:** dinheiro → tPag 01 com vTroco correto; crédito → 03; débito → 04; PIX → código PIX vigente. A soma dos vPag confere com o vNF mais o troco.
6. **Status SEFAZ-MG:** com certificado A1 e CSC de homologação reais, a consulta de status retorna cStat 107.
7. **Autorização ponta a ponta (homologação):** uma venda fechada no PDV gera NFC-e com cStat 100. O protocolo e o XML autorizado (nfeProc) ficam guardados, e o QR Code do cupom abre a nota no portal da SEFAZ-MG.
8. **Rejeição:** dada uma rejeição da SEFAZ, a nota fica como rejeitada com cStat e motivo visíveis (estado 4 do contrato do PDV), sem novas tentativas automáticas, e a numeração segue a regra da SEFAZ (número reaproveitado ou inutilizado, nunca um buraco sem inutilização).
9. **Sem duplicidade:** dado um timeout na autorização, a próxima tentativa consulta a chave primeiro. Se já estiver autorizada, grava o protocolo sem reenviar. Teste simulando timeout.
10. **Cancelamento:** uma nota autorizada, dentro do prazo da SEFAZ-MG, cancelada com justificativa (15+ caracteres), retorna cStat 135 em homologação, e o estado e o XML do evento ficam guardados.
11. **Inutilização:** uma faixa de números não usados, inutilizada com justificativa, retorna cStat 102 em homologação.
12. **Produção protegida:** um estabelecimento só passa para produção pelo backoffice (SUPERADMIN) e só se já tiver uma autorização com cStat 100 em homologação; caso contrário, a ação é recusada.
13. **Modo MOCK** continua funcionando para testes locais e CI, sem rede.
14. **Sem regressão:** a suíte do backend continua verde.

## Sinal de sucesso
A primeira venda real do cliente de MG sai com NFC-e autorizada em produção, o cupom é impresso e o QR Code é consultável no portal da SEFAZ-MG.

## Perguntas em aberto (mudam o escopo)
1. **Regime tributário do primeiro cliente:** Simples Nacional (CSOSN, ex. 102/500) ou regime normal (CST, ICMS próprio/ST)? Simples reduz muito o escopo.
2. **Contingência offline (tpEmis 9):** entra agora? Sem ela, se a SEFAZ-MG cair, a venda fecha e a nota fica pendente até a SEFAZ voltar. Recomendo deixar para depois.
3. **Lei da Transparência (valor aproximado dos tributos no cupom):** usar a tabela IBPT importada (mais correto, mais trabalho) ou um percentual por produto ou categoria? Recomendo a tabela IBPT.
4. **Pré-requisitos externos (com você ou o cliente):** credenciamento como emissor de NFC-e na SEFAZ-MG, CSC de homologação e de produção, e certificado A1 válido do cliente. Sem eles, os critérios 6, 7, 10 e 11 não podem ser verificados.
5. **Reforma tributária (IBS/CBS):** o plano técnico vai conferir nas Notas Técnicas vigentes o que já é obrigatório para NFC-e em 2027 e para o regime do cliente. Ainda não verifiquei.

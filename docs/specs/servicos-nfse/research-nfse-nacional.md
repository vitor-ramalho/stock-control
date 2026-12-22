# Research: NFS-e Padrão Nacional, direct integration (Sefin Nacional / ADN)

Researched 2026-12-22. Sources are official (gov.br/nfse, CGIBS, PBH) unless marked as [community/vendor].
Anything not confirmed in a primary source is marked **UNCONFIRMED**.

## TL;DR

- The national model is real and in force. LC 214/2025 (art. 62) requires every municipality to let its taxpayers issue NFS-e in the national standard from 2026-01-01. The official adherence sheet (2026-11-24) lists 5,545 of 5,571 municipalities as "Conveniado Ativo" on the Ambiente Nacional, and 3,550 that also use the Emissor/Sefin Nacional.
- **Pedro Leopoldo/MG and Belo Horizonte/MG are both fully on the national platform** (convênio active, ADN = Sim, Emissor Nacional = Sim). So one integration, the **Sefin Nacional API**, covers both. No ABRASF/municipal webservice is needed for these two cities.
- Integration: mTLS with an ICP-Brasil certificate (e-CNPJ A1) → `POST /nfse` with JSON `{ "dpsXmlGZipB64": "<gzip+base64 of signed DPS XML>" }` → the NFS-e XML comes back synchronously.
- **Layout transition in progress:** two production endpoints run in parallel. The current one takes layout **1.01** and the new **v2** takes **1.02 (NT 009)**. Build for 1.02 (v2).
- **IBS/CBS group:** mandatory for regular-regime services from **2027-01-01**. For Simples Nacional providers it is 2027-01-01 or 2027-03-01 depending on the service. It is optional in the XSD and must be planned for now.
- **DANFSe (PDF):** the national DANFSe API was discontinued (Aug 2026). **Our system must render the DANFSe itself** per NT 008/2026.

## 1. Status in 2026 and the two target municipalities

### Legal basis
- LC 214/2025 art. 62 §7: from 2026-01-01, municipalities and the DF must allow NFS-e in the national standard. A municipality that does not adhere loses voluntary transfers. Sources: https://www.contabeis.com.br/noticias/71679/nfs-e-nacional-sera-obrigatoria-para-municipios-a-partir-de-2026/ [secondary] and RFB course material https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/reforma-tributaria-do-consumo/curso/material-de-apoio/5deg-modulo-cfc-rfb-obrigacoes-acessorias-documentos-fiscais-nfs-e-hermano.pdf
- A municipality has two options:
  - **(a)** Use the **Sefin Nacional** (Emissor Nacional web/app/API) as its NFS-e issuer.
  - **(b)** Keep its **own issuing system** but follow the national layout and share every document with the **ADN** (Ambiente de Dados Nacional).
- In both cases the ADN receives everything.

### Official adherence sheet
- Source: "Monitoramento das Adesões", https://www.gov.br/nfse/pt-br/municipios/monitoramento-adesoes (file `municipios-aderentes-20261124.xlsx`). Live Power BI is linked from the same page.
- Totals: 5,571 rows. 5,545 are `Conveniado Ativo` / `AderenteAmbienteNacional=Sim`. 3,550 have `AderenteEmissorNacional=Sim` and 2,021 have `Não`; the `Não` ones use their own system and share with the ADN.

| Município | IBGE | Convênio | Ambiente Nacional (ADN) | Emissor Nacional (Sefin) | Publicação | Início vigência |
|---|---|---|---|---|---|---|
| BELO HORIZONTE | 3106200 | Conveniado Ativo | Sim | Sim | 02/09/2022 | 01/12/2022 |
| PEDRO LEOPOLDO | 3149309 | Conveniado Ativo | Sim | Sim | 12/09/2025 | 29/12/2025 |

**Belo Horizonte.** PBH moved its taxpayers to the Emissor Nacional in waves (2025-10-01, 2025-11-01, 2025-12-01, 2026-01-01). BHISS local issuance is being discontinued. BHISS stays as the local system for ISSQN apuração/DES, and it imports the national notes. Software houses issue "via API" using the national DPS XML, including fields such as `regEspTrib`, `cTribMun`, `IM` and `xInfComp`.
- Sources: https://prefeitura.pbh.gov.br/fazenda/bhiss/avisos and https://prefeitura.pbh.gov.br/noticias/belo-horizonte-adere-ao-emissor-nacional-de-nota-fiscal-de-servico-eletronica
- BH-specific notes:
  - Since 2026-01-01, BH requires **NBS** (`cNBS`) on non-export notes.
  - From 2027-01-01, individuals must issue with a CNPJ, not a CPF.
  - Taxpayers migrated on 2025-12-01 issue **without** `IM`.
  - **UNCONFIRMED:** the exact date the BHISS ABRASF webservice will be shut off. It is irrelevant if we only use the national API.

**Pedro Leopoldo.** The official sheet says it uses the Emissor Nacional (from 2025-12-29). Two vendor pages conflict:
- [vendor] Focus NFe still lists the city as running its own system (GovDigital "nfe-cidades", ABRASF): https://focusnfe.com.br/guides/nfse/municipios-integrados/pedro-leopoldo-mg/
- [vendor] NFE.io lists the opposite (Amb. Nacional Sim / Emissor Nacional Não): https://nfe.io/docs/prefeituras-integradas/minas-gerais/pedro-leopoldo-mg-3149309/

The official sheet wins. **Action:** before go-live, confirm with `GET /parametros_municipais/3149309/convenio` in produção restrita and production. The legacy GovDigital system may still exist for notes with competência before 2025-12-29 (**UNCONFIRMED**).

### If a municipality is NOT on the Sefin Nacional
- Business rule **E0039** (Anexo I, RN DPS 1.02) rejects a DPS whose issuing municipality is not set up for the national public issuers, with two exceptions:
  - **MEI**, always;
  - **ME/EPP (Simples Nacional)** with competência on or after **2026-11-01**.
- Otherwise the official path is the municipality's own system, usually an ABRASF webservice, which shares with the ADN. That is a per-city integration.
- Out of scope for PL/BH. A later "provider adapter" seam is enough (YAGNI now).

## 2. Sefin Nacional / ADN API (contributor-facing)

### Base URLs
- Production, per the NT 009 rollout notice (2026-12-08/10):
  - Sefin Nacional (current, layout 1.01): `https://sefin.nfse.gov.br/SefinNacional` (docs: `/SefinNacional/docs/index`)
  - Sefin Nacional **v2** (layout 1.02, NT 009 only): `https://sefin.nfse.gov.br/v2` (docs: `/v2/docs/index`)
  - ADN (current): `https://adn.nfse.gov.br` (docs: `/docs/index.html`). Contributor distribution is under `/contribuintes` [community].
  - ADN **v2**: `https://adn.nfse.gov.br/v2` (docs: `/v2/docs/index.html`)
  - Source [secondary, quoting the Portal NFS-e notice]: https://fenacon.org.br/reforma-tributaria/releases-1-2-e-3-da-nota-tecnica-009-sao-disponibilizadas-em-ambiente-de-producao/
  - The current endpoints stay up during the transition, with no shut-off date announced yet. Official docs page: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual
- **Produção restrita (homologação):**
  - Sefin: `https://sefin.producaorestrita.nfse.gov.br/SefinNacional` [community, ACBr forum: https://www.projetoacbr.com.br/forum/topic/92867-...]
  - ADN contributor Swagger (official): `https://adn.producaorestrita.nfse.gov.br/contribuintes/docs/index.html`
  - **UNCONFIRMED:** the path of a v2 equivalent in produção restrita (`/v2/docs/index` returned 404 on 2026-12-22). The restrita XSDs are already 1.02 (`esquemas-xsd-producao-restrita-20261208.zip`).
- Probing without a client certificate returned HTTP 403 (sefin) or a dropped TLS connection (adn). This is consistent with mTLS being required at the gateway.

### Endpoints
Source: Manual Contribuintes – Emissor Público Nacional API v1.2, https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/manual-contribuintes-emissor-publico-api-sistema-nacional-nfs-e-v1-2-out2025.pdf/@@download/file

| Method | Path (Sefin) | Purpose |
|---|---|---|
| POST | `/nfse` | Synchronous: DPS → NFS-e. If the DPS has `subst/chSubstda`, it also creates the "Cancelamento por Substituição" event (105102) on the original note. |
| GET | `/nfse/{chaveAcesso}` | Get NFS-e XML by its 50-char access key |
| GET / HEAD | `/dps/{idDPS}` | GET returns the chaveAcesso for a DPS Id, only if the caller's certificate is prestador, tomador or intermediário. HEAD only says whether a note exists. Use it for **idempotent retry after a timeout**. |
| POST | `/nfse/{chaveAcesso}/eventos` | Register an event, e.g. cancellation `e101101` (body is a signed `pedRegEvento` XML, gzip+b64 in JSON) |
| GET | `/nfse/{chaveAcesso}/eventos[/{tipoEvento}[/{nSeq}]]` | List events |
| GET | `/parametros_municipais/{cMun}/convenio` | Municipality convênio parameters |
| GET | `/parametros_municipais/{cMun}/{codigoServico}` | Rates, special regimes and deductions per LC 116 subitem |
| GET | `/parametros_municipais/{cMun}/{CPF/CNPJ}` | Taxpayer retentions and municipal benefits |

ADN contributor endpoints (Manual Contribuintes API ADN v1.1, 2026-11-03, https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/manual-contribuintes-api-adn-snnfse-v1-1-20261103.pdf/@@download/file):
- `GET /DFe/{NSU}` distributes every document where we are emitente, tomador or intermediário. It accepts `cnpjConsulta` for the same CNPJ base, or for another taxpayer with an RFB procuração.
- `GET /NFSe/{chave}/Eventos`.
- Errors come back as `Erros[]` / `Alertas[]` with `{Codigo, Descricao}`. E999 is an unhandled error and carries a support id.

### Authentication
- **mTLS with an ICP-Brasil certificate.** These are reception rules in Anexo I, sheet RN_RECEP_DPS:
  - X.509 v3 with KeyUsage "client auth", not a CA certificate (E1200);
  - within its validity dates (E1203);
  - ICP-Brasil chain and root (E1205, E1208);
  - CRL reachable and not revoked (E1206, E1207);
  - must carry the CNPJ/CPF OtherName OID 2.16.76.1.3.3 (E1209).
- So an **e-CNPJ A1 or A3** works. An A1 (.pfx) is the practical choice for a server.
- No OAuth or API key; the certificate is the identity.
- **Multi-tenant implication:** each customer (prestador) needs its own certificate, held by us, or a procuração.
  - Procuração is documented only for ADN reads (E2245); it is **UNCONFIRMED** whether it works for issuing via `/nfse`.
  - A same-CNPJ-base certificate is accepted for ADN queries.

### Payload
- Body: JSON `{"dpsXmlGZipB64": "..."}`. The value is the UTF-8 DPS XML, signed, GZip-compressed and then Base64-encoded. Reception errors: E1225 bad base64/gzip, E1226 malformed, E1229 not UTF-8, E1235 XSD failure.
  - The field name comes from [community] ACBr, not an official doc read here, and is **UNCONFIRMED in official text**. Verify it against the Swagger.
- The XML must use **no namespace prefixes** (E1228). Namespace: `http://www.sped.fazenda.gov.br/nfse`.
- Root: `<DPS versao="1.02"><infDPS Id="DPS...">…</infDPS><Signature …/></DPS>`.
- Signature: enveloped XMLDSig over `infDPS`, referencing `#Id`, with no `ds:` prefix. The XSD requires `ds:Signature` (E0717 if missing).
  - **UNCONFIRMED:** the exact algorithms (RSA-SHA1 vs RSA-SHA256, C14N). The NF-e family uses RSA-SHA1 + C14N 1.0 + enveloped. Validate empirically in produção restrita.
- Response fields seen [community]: `tipoAmbiente`, `versaoAplicativo`, `idDPS`, `chaveAcesso`, the NFS-e XML (gzip+b64), and `erros[{Codigo,Descricao}]`. **UNCONFIRMED** exact names; take them from the Swagger.

### Schema version
- Production currently accepts **1.01** (NT 004 + NT 007) on the old endpoints and **1.02** (NT 009) on v2.
- The XSD 1.02 bundle (`DPS_v1.02.xsd`, `tiposComplexos_v1.02.xsd`, `pedRegEvento_v1.02.xsd`, …): https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita (zip `esquemas-xsd-producao-restrita-20261208.zip`)
- Layout and business rules: `anexo_i-sefin_adn-dps_nfse-snnfse_prodrest-v1-02-20261210.xlsx`. Events: `anexo_ii-…-v1-02-20261208.xlsx`.
- [vendor] NFE.io says the 1.01 → 1.02 production cutover is "recommended by 2027-01-01": https://nfe.io/docs/release-notes/2026-12-nfse-nt-009-producao-sefin-adiada/

### DPS 1.02, infDPS fields
Extracted from the XSD. `?` means optional; otherwise the field is required.

- `@Id` (`TSIdDPS`)
- `tpAmb`: 1 = Produção, 2 = Homologação. Must match the endpoint (E0006).
- `dhEmi`: UTC with offset, `AAAA-MM-DDThh:mm:ss-03:00`. Must be ≤ processing time (E0008).
- `verAplic`
- `serie`: 1–5 digits. **00001–49999 = own application** (E0010). 50000+ are reserved for mobile, web and manual.
- `nDPS`: 1–15 digits, no leading zero.
- `dCompet`: `AAAA-MM-DD`, ≤ `dhEmi` (E0015), and ≥ the convênio start date (E0016).
- `tpEmit`: 1 = Prestador.
- `finNFSe`: 0 = regular (new in 1.02).
- `cLocEmi`: issuing municipality IBGE code.
- `subst?`
- `prest`, `toma?`, `indDest` (new in 1.02), `dest?`, `interm?`
- `serv`, `valores`, `IBSCBS?`

Sub-groups:
- `prest`:
  - one of CNPJ / CPF / NIF;
  - `CAEPF?`, `IM?`, `xNome?`, `end?`, `fone?`, `email?`;
  - **`regTrib`**:
    - `opSimpNac`: 1 = not opted in, 2 = MEI, 3 = ME/EPP;
    - `regApTribSN?`: 1/2/3, **required if opSimpNac=3** (E0166) and **forbidden for 1 or 2** (E0162);
    - `regEspTrib`: 0 = none, 1–6, 9. Must be 0 when opSimpNac=3 and regApTribSN=1 (E0175).
  - `opSimpNac` must match the Simples registry at `dCompet` (E0160).
- `toma?`: CNPJ / CPF / NIF, `IM?`, `xNome`, `end?`, `fone?`, `email?`.
- `serv`:
  - `locPrest`: `cLocPrestacao` (IBGE) or `cPaisPrestacao`;
  - `cServ`:
    - `cTribNac`: 6 digits = LC 116 item (2) + subitem (2) + national breakdown (2);
    - `cTribMun?`;
    - `cNBS?` (9 digits; BH requires it);
    - `cIntContrib?`;
    - `xDescServ`;
  - `comExt?`, `obra?`, `atvEvento?`, `infoCompl?`.
- `valores`:
  - `vServPrest/vServ` (plus `vReceb?`);
  - `vDescCondIncond?`, `vAjusteBC?` (1.02 replaces the old deductions);
  - `trib?` → `tribMun`:
    - `tribISSQN`: 1 = tributável, 2 = imunidade, 3 = exportação, 4 = não incidência;
    - `cPaisResult?`, `tpImunidade?`, `exigSusp?`, `BM?`;
    - `tpRetISSQN`: 1 = não retido, 2 = tomador, 3 = intermediário;
    - `pAliq?`;
  - `tribFed?` (PIS/COFINS/IR/CSLL/CP retentions);
  - **`totTrib`**: a choice of `vTotTrib` / `pTotTrib` / `indTotTrib=0` / `pTotTribSN` (Lei 12.741).
- `IBSCBS?` (new): `indFinal`, `cIndOp`, `tpOper`, …, `valores/trib` (CST, `cClassTrib`, …).
  - The NFS-e-side values must match the official IBS/CBS calculator (E1539 and similar). Calculator docs: https://piloto-cbs.tributos.gov.br/servico/calculadora-consumo/calculadora/documentacao
  - The annex itself notes: "Para optantes do Simples Nacional, os grupos IBSCBS só serão obrigatórios a partir de 2027."

### Identifiers and numbering
- **DPS Id** (45 chars): `"DPS" + cMun(7) + tpInsc(1: 1=CPF, 2=CNPJ) + inscrição(14, CPF left-padded with 000) + serie(5, zero-padded) + nDPS(15, zero-padded)`. The XSD regex accepts an alphanumeric CNPJ (`2[0-9A-Z]{14}`).
- **Uniqueness:** (serie, nDPS, cLocEmi, CNPJ) must never repeat (E0014). The DPS numbering sequence is **ours** and must be atomic per (tenant, CNPJ, série). The note number `nNFSe` is assigned by the Sefin.
- **NFS-e key** (50 chars, Id `"NFS"+…`): `cMun(7) + ambGer(1) + tpInsc(1) + inscrição(14) + nNFSe(13) + AAMM(4) + serieDPS(5)… + random(4) + DV(1)`, per `TSIdNFSe`.
  - The documented components add up to 49, so one slot is unclear. Treat the key as an opaque 50-char string and validate it with the regex.
- **Event ids:** `pedRegEvento` Id = `"PRE" + chave(50) + tipoEvento(6) + nPedRegEvento(3)`. Event Id = `"EVT" + …`.

### Response / document
- Success returns the NFS-e XML (`infNFSe`: `nNFSe`, `cLocIncid`, `cStat`, `dhProc`, `valores` with the computed `vBC`/`pAliqAplic`/`vISSQN`, the embedded signed DPS, and Sefin's signature).
- Store the raw XML, `chaveAcesso` and `nNFSe`.
- **DANFSe:** NT SE/CGNFS-e 008/2026 (v1.02) moved DANFSe rendering to issuers' own systems. The national DANFSe API was discontinued (deadline extended to 2026-08-03).
  - Sources: https://www.gov.br/nfse/pt-br/noticias/se-cgnfs-e-publica-nota-tecnica-no-008-2026-com-regras-para-emissao-do-danfse and https://www.gov.br/nfse/pt-br/noticias/danfse-novos-ajustes-de-leiaute-e-prorrogacao-do-prazo-para-adequacao
  - **We must generate the PDF** to the NT 008 layout: municipal, federal and IBS/CBS sections, a QR code, and the public consultation link `https://www.nfse.gov.br/ConsultaPublica`.

### IBS/CBS: mandatory when?
Ato Conjunto RFB/CGIBS nº 7, 2026-11-11, amending Ato 4 of 2026-07-30: https://www.cgibs.gov.br/upload/arquivos/202611/13061456-ato-conjunto-7-rfb-cgibs-alteracao-ato-4.pdf
- General services (alínea h), rentals and condominiums: **2027-01-01**.
- LC 116 subitems 1.03, 1.05, 1.09 and 16.01, plus digital platforms: **2027-03-01**.
- **Simples Nacional:** 2027-01-01 for alíneas d–h (general services) and 2027-03-01 for the rest.
- In Dec 2026 the group is optional and its absence is not rejected [secondary: https://www.legisweb.com.br/noticia/?id=34132]. From 2027 we should expect rejection, so implement `IBSCBS` from day one, behind per-tenant config.

## 3. Homologation (produção restrita)

- It exists: a copy of production, with no legal validity, and the same layouts and rules as production since Sept 2025.
  - RFB live deck: https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/apresentacoes/reforma-tributaria-do-consumo/nfs-e_live_rj_es.pdf/@@download/file
  - Both API manuals: "Swagger em ambiente de produção restrita destinada a testes por parte dos contribuintes".
- **Requirements:**
  - A valid **ICP-Brasil e-CNPJ (or e-CPF) certificate** for mTLS and the XML signature;
  - `tpAmb=2`.
- **No separate credenciamento is documented** for using the API. Access is by certificate. **UNCONFIRMED** whether the CNPJ needs prior registration or "habilitação" in the restrita environment. An ACBr user asked exactly this after getting E999 and got no answer.
- There is **no public sandbox without a certificate.** For CI, test against XSD validation and recorded fixtures. Use real produção restrita only with a real e-CNPJ, e.g. the user's own CNPJ.
- **UNCONFIRMED:** whether municipal parameters such as rates are faithfully mirrored in restrita for PL and BH.

## 4. Simples Nacional, retenção, cancellation

### Simples Nacional, ME/EPP (`opSimpNac=3`)
From Anexo I, RN DPS 1.02 (E06xx):
- `regApTribSN` is required.
  - `1` = ISS inside the DAS.
  - `2` or `3` = ISS outside the SN (sublimit exceeded).
- With `regApTribSN=1` and an active municipality:
  - **no retention** (`tpRetISSQN=1`): `pAliq` **must NOT be sent** (E0625);
  - **with retention** (`tpRetISSQN=2/3`): `pAliq` **is required** (E0621). This is the SN effective rate, **minimum 1.8%**, maximum 5% (E0595).
- With `regApTribSN=2/3` and an active municipality, `pAliq` must NOT be sent (E0635); the system uses the municipal rate.
- Not opted in (`opSimpNac=1`) with an active municipality: `pAliq` must NOT be sent (E0617). The rate comes from the municipality's parameters.
- **MEI:** retention forbidden (E0583). MEI is mandatory on the national NFS-e.
- ME/EPP issuance on the national standard is mandatory **from 2026-11-01** (Resolução CGSN 191/2026). Rule E0039 reflects this date.
- **Rule of thumb for our engine:** send `pAliq` **only** when the ISS is retained by an SN ME/EPP inside the DAS, or when the incidence municipality is not active. Otherwise leave it out and read the computed `pAliqAplic`/`vISSQN` from the returned NFS-e.

### Retenção
- `tpRetISSQN` = 1 / 2 / 3.
- Retention obligations per tomador come from `GET /parametros_municipais/{cMun}/{CNPJ}`.

### Cancellation
- Event `e101101`, code `101101`, sent to the system that generated the note (Sefin). It must be signed.
- `cMotivo`: 1 = erro na emissão, 2 = serviço não prestado, 9 = outros, plus `xMotivo`.
- **The deadline is set by each municipality** in its parameters. There is no national deadline. Outside it, the request is rejected:
  - E0822: deadline expired;
  - E0823: value above the municipality's limit;
  - E0824: no tomador identified;
  - E0827: taxes already collected;
  - E0844: cancellation blocked.
- Outside the deadline, use "Solicitação de Análise Fiscal para Cancelamento" (`101103`), which the municipality approves (`105104`) or rejects (`105105`). Alternatively use **substitution** (a new DPS with `subst`), which is limited by the municipal deadline too (E0050).
- **UNCONFIRMED:** the actual deadlines for PL and BH. Read them from `/parametros_municipais/{cMun}/convenio` at runtime; do not hardcode them.

## Implications for softV (input to TECHPLAN)
1. **One adapter (Sefin Nacional v2, layout 1.02) covers PL and BH.** Inputs come from the parameter endpoints. Keep a per-environment base URL config (restrita / prod, v1 / v2).
2. **Per-tenant A1 certificate vault.** Store the encrypted PFX plus its password. Handle expiry alerts, mTLS through Node's `https.Agent({pfx, passphrase})`, and XMLDSig through an existing library. This is the main security surface.
3. Keep an **atomic DPS sequence** per (tenant, CNPJ, série 1–49999). Make issuance idempotent: on timeout, `HEAD /dps/{id}` before resending.
4. Persist the raw DPS and NFS-e XML. Render our own DANFSe (NT 008). Sync events via ADN `/DFe/{NSU}` if needed.
5. Ship the IBS/CBS group (with calculator parity) before 2027-01-01 for regular-regime tenants.
6. In tests, use XSD validation plus fixtures, then a manual smoke test in produção restrita with the user's own e-CNPJ.

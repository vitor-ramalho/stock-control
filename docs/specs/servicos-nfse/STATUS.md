# Resume point: servicos-nfse

**Gates:** PRD approved · TECHPLAN approved. Both by the Orchestrator under delegated authority on
2026-12-22.

**In flight (2026-12-22):**
- T1, entitlements backend: repo A, branch `feat/servicos-nfse`.
- T6, Agendador OS producer: repo B, branch `feat/agendador-os`.
- Research on the national NFS-e standard: `research-nfse-nacional.md`.

**Next:**
- T2 and T3 start after T1.
- T5 next, then T7 once the research has landed.
- T8 after T7, then T9 (QA and the GIF).

**Rules:**
- No push to main or master.
- No production changes.
- Separate local ports and databases for each stack.

## T7 backend (NFS-e national): done, validated against STUB only
- Module `erp-backend/src/modules/nfse`; migration `1768500000000-CreateNfse`.
- Config lives in the new `establishment_nfse_configs` (one row per establishment), not in
  `EstablishmentFiscalProfile`: that one is per model+environment and carries NFC-e/ICMS fields.
- nDPS counter: `tenant_sequences` key `nfse-dps:<establishmentId>`. A rejected DPS consumes its nDPS;
  re-emit creates a new `fiscal_documents` row.
- `accessKey` widened to varchar(50) (NFS-e chave). `NFSE_TRANSMISSION_MODE` defaults to STUB outside
  production and NACIONAL in production; STUB in production fails at boot.
- DANFSe is a dependency-free text PDF without QR code (no PDF lib in the repo).
- UNCONFIRMED (needs the Swagger / a real e-CNPJ in produção restrita): request/response JSON field
  names, signature algorithm accepted by the Sefin, `xDescServ`/`cNBS` element order, `indDest` value,
  pedRegEvento field layout, produção restrita base path, XSD validation (none ran).

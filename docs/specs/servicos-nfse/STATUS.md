# Resume point — servicos-nfse (updated 2026-12-22 ~00:00 BRT)

## State
All tasks T1–T8 built on local branches (no push, no deploy):
- A: stock-control `feat/servicos-nfse` (worktree stock-control-servicos)
- B: scheduler `feat/agendador-os` (worktree scheduler-servicos)

T9 in progress: code review done (7 findings → all fixed with tests: NFS-e double-transmit, NFC-e paths touching NFS-e docs, autoNfse without module, inactive tenant inbound, bill atomicity, per-IP limit, SSRF in Agendador outbox) + timezone fix (process TZ=UTC + pg session UTC). QA gate running.

## Verified locally (claude-in-chrome)
- GIF 1 `~/Downloads/softv-fluxo-agendador-os-nfse.gif`: backoffice (modules/audit/NFS-e readiness) → integration key → Agendador settings → appointment realizado → OS-000002 in Caixa → start/conclude/bill PIX → NFS-e Autorizada (STUB). GIF keeps the last 50 frames only; the earliest backoffice frames may be cut.
- GIF 2 `~/Downloads/softv-recorrencia-os-nfse.gif`: recurrence run → OS billed → NFS-e Autorizada.

## NOT verified
- Real Sefin Nacional / produção restrita (needs the tenant's e-CNPJ A1). Fields marked UNCONFIRMED in nfse.constants.ts / adapter.
- DANFSe PDF visual (opened as blob; not inspectable by the browser tool). No QR code.
- XSD validation of the DPS.

## Known gaps / follow-ups
- STUB nNFSe counter is in-memory (resets on restart) — stub only.
- (fixed) Dashboard cards + quick actions now module-gated.
- Revoke audit entry shows raw payload (no key name).
- Currency input in recurrence form takes reais (not cents) — consistent with OS form? check.
- Next dev overlay "1 Issue" on the Caixa frontend not investigated.

## Local demo
- Caixa API :3010 (DB erp_demo on container softv-caixa-servicos-db :55432, NFSE_TRANSMISSION_MODE=STUB), web :3011
- Agendador API :3020 (DB scheduler_servicos same container), web :3021
- Test credentials in the session scratchpad only.

## Next gate
Stakeholder sign-off → then: push branches + PRs (stakeholder), real e-CNPJ homologation test, production env (NFSE_*, OS_CAIXA_ALLOWED_HOSTS).

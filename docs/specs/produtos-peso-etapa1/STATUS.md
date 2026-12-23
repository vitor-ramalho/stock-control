# STATUS — produtos-peso (etapas 1 + 2) · resume point · 2026-12-23

Branch `feat/produtos-peso` (not pushed, not deployed). PRDs + TECHPLANs approved (orchestrator, delegated).

## Verified
- Backend: tsc 0 · unit 182/182 · e2e 127/127 (`--runInBand`, one green run) after the review fix pass.
- Frontend: tsc 0 · test:scale 17/17 · build 0 with and without NEXT_PUBLIC_SCALE_SIMULATOR=1.
- Browser (Chrome, local, tenant "Mercearia Exemplo", GIF `softv-caixa-peso-balanca.gif`):
  label scan 2001200024474 → picanha 0,350 kg R$ 24,47 (no dialog); manual weight 0,3501 rejected, 0,350 queijo
  R$ 13,97; Balança dialog → Simulador → Testar conexão instável→1,250 kg estável; banana via scale 1,250 kg R$ 8,74
  read-only "· balança"; UN barcode scan + Enter; checkout PIX R$ 58,17, Itens 4 (AC28), receipt with units;
  stock after sale exact (8,150 / 3,850 / 18,750 / 23).

## Not verified / pending
- Real scale hardware smoke test (required before advertising etapa 2) · real pilot scale label · SEFAZ homologação.
- Port busy / reload re-pairing / unsupported-browser paths (need real port or other browsers).
- Cosmetic: weighed cart line truncates long names ("Banana...") next to "1,250 kg · balança"; kg low-stock badge
  uses the UN threshold (red under 10 kg).
- Migration renamed to 1768650000000 (collision with financeiro 1768700000000 fixed).

## Next gate
Stakeholder sign-off → push + PR → deploy only on explicit request.

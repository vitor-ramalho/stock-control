# STATUS — financeiro + cobrança + planos · resume point · 2026-12-23

**DEPLOYED 2026-12-23** — merged with feat/produtos-peso and pushed to master as eff1023 (CI test+preflight+migrations+smoke green). All PRDs/TECHPLANs
approved by the orchestrator under delegation. One consolidated review+QA fix pass applied (c1d1389, b8d39d5,
fa8b850, e44b77f).

## Verified
- Backend tsc 0 · unit 222/222 (orchestrator re-ran) · full e2e 189/189 `--runInBand` (agent-reported after fix pass;
  QA independently ran 179/179 before it).
- QA: zero access change on a 9-tenant production-shaped fixture; BR Code CRC verified independently; 4–5 parallel
  same-key payments → one payment; DRE matches seeded SQL.
- Browser GIFs (Chrome, local, seeded data):
  - `softv-caixa-financeiro.gif` — dashboard cards, payables list, 3x installment preview 333,34/333,33/333,33, partial
    receipt (300→200), cash flow with overdue banner, DRE updated live (1.429,60 → 1.529,60).
  - `softv-caixa-cobranca.gif` — Lembrar hoje (D-3/D0/D+3, "Cliente sem telefone"), wa.me text with amount+fees+link,
    inadimplência (fees 450→10,50; 180→3,78), public /pagar (QR + copia-e-cola, no PII), mark paid PIX → title pago +
    separate "Multa e juros" 3,78 title → public page "Pagamento confirmado".
  - `softv-caixa-planos.gif` — Meu plano (Essencial, usage 3/3), upsell lock on /servicos, restrito banner + disabled
    create, backoffice plans list (all R$ 0,00 · a definir), tenant subscription panel → Ativo → access restored.

## Not verified / pending
- Real bank app reading the copia-e-cola; BCB manual vector equality (CRC derived only).
- Gateway (Asaas) = next phase. Automatic WhatsApp sending = later (manual wa.me now).
- Cosmetic: a partially paid overdue title shows only "Vencido" (not "Parcial · vencido"); cash-flow day view lists
  empty days. DRE dates sales by createdAt (no close timestamp exists).
- Deploy pre-flight: run `npm run planos:preflight` on production before migrating (migration aborts on orphan
  module rows). New migrations: 1768700000000, 1768800000000, 1768900000000, 1769000000000.
- Merge with feat/produtos-peso: reconcile the shared numeric transformer (peso) vs string decimals + cents (finance).
- Pricing still undecided (plans seeded at 0). SALES_WHATSAPP must be set in production for the upgrade button.

## Next gate
Stakeholder sign-off → merge both branches → push + PR → deploy only on explicit request.

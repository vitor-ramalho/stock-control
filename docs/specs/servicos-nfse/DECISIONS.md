# Servicos + NFS-e initiative: stakeholder decisions (2026-12-22)

Source: stakeholder message on 2026-12-22. The stakeholder delegated every pipeline gate (PRD,
contract, sign-off) to the Orchestrator for this run, and was offline during it.
"Done" means: requirements met, implemented, and validated locally with a claude-in-chrome GIF of the
flow. No production deploys.

## Scope chosen by the stakeholder
1. **Service orders (OS)** inside softV Caixa (stock-control).
2. **NFS-e** with a direct integration to government systems; no paid intermediary.
   - National standard first.
   - If the national API is not available: Pedro Leopoldo/MG first, then Belo Horizonte/MG.
3. **Recurrence**: contracts, monthly fees and plans.
4. **Agendador → OS link**.
   - The two systems stay separate: no shared users and no request proxying between them.
   - The Agendador only *generates* an OS.
   - softV Caixa *receives* it and handles it in its normal service-control flow.
5. **Backoffice hardening**.
   - Per-customer **module entitlements** with granular modules. Example: customer X gets caixa,
     estoque, NFC-e, NFS-e, PDV and serviço; customer Y gets NFS-e, serviço and recorrência.
   - This prepares per-feature pricing later.
   - Robustness and refinement wherever control makes sense.

## Orchestrator decisions (taken under the delegated gates)
- **Worktrees.**
  - stock-control: `feat/servicos-nfse`, at `/Users/vitorramalho/Documents/Projects/stock-control-servicos`.
  - scheduler: `feat/agendador-os`, at `/Users/vitorramalho/Documents/Projects/scheduler-servicos`.
  - The main checkouts are not touched.
- **No push to `main`/`master`**: a push to main deploys to production. Branches stay local.
- **Fiscal credentials.** Real emission needs the customer's ICP-Brasil A1 certificate, so the
  NFS-e client is validated against the **homologation** endpoint when it is reachable.
  Otherwise it is validated against a local contract-faithful stub. The report must say which one was
  used.

## Gate notes after T2 (Orchestrator)
- **Fiscal configuration page.** Visible when `nfce` OR `nfse` is enabled; T7 changes the gate.
  The NFC-e documents list stays `nfce` only.
- **Superadmin.** Follows its own tenant's modules; this is accepted. Backoffice routes are not gated.
- **Custom tabs, switch and title tooltip.** Accepted, with no new dependency.
- **Dependency rules.** The backoffice modules endpoint will return `requires` per module
  (follow-up, T7/T9), so the client copy of the rules can be removed.
- **Audit actor name.** Show the actor's name, not the id (follow-up, small backend join).

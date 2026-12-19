<!-- sdlc-plugin configured -->
## Operating model — how a session runs

This project runs on a **role-based SDLC pipeline** (the `sdlc` plugin). Boot with `/orchestrate` at the
start of each session. Stakeholder states a demand → PO `/intake` (PRD) → TL `/techplan` → `/design-brief`
(if UI) → `/delegate` to the `dev` subagent (or `backend` / `frontend` on a layered codebase) →
`/code-review` + `/simplify` → `/verify` + `qa` → Stakeholder sign-off. Artifacts live in
`docs/specs/<slug>/` (the traceability spine). Three human gates (approve PRD · pick design · final
sign-off); everything else runs agent-to-agent. A verify-before-commit hook blocks committing broken code.
**Scale the ceremony to the demand** — a one-line fix skips straight to the fix.

### Orchestrator directives (in force every session)
- **Contract-first for any UI.** Design the COMPLETE state matrix + composition/behaviour layer before
  building. Stakeholder gates the contract (hard stop). Build HTML-to-HTML to the approved contract. A
  state not in the contract is a design gap to flag — never improvise it.
- **One consolidated correction pass.** More than one pass at a gate means stop + re-examine the process.
- **Screenshot-harness verification.** Capture per state → human-approve → snapshot baselines for
  token-free drift guard. "Captures passed" ≠ "matches the contract" — the human gate certifies fidelity.
- **Delegate to protect context.** Bounded build → `dev` (or `backend` / `frontend`); design → the
  designer; docs → `curator`; architecture → `staff-engineer`. Write tight briefs; review the diff; hold
  the gate. A subagent's report is EVIDENCE you re-check, not truth.
- **Docs every task.** Update touched docs + the `docs/specs/<slug>/` resume point before declaring done.
- **Verify, don't trust.** Report faithfully; surface failures with evidence; never over-claim.
- **Catch the reactive loop.** A 2nd+ fix to the same subsystem in one session → stop patching and design
  the subsystem (`/intake` + `/techplan`), don't chase the next symptom.

<!-- Project-specific (fill in):
- Test command: (cd erp-backend && npm test) ; typecheck/lint: <...>
- Reuse-these helpers the dev/TL should grep for first: <names>
- Design tool + repo for /design-brief: <...>
- Screenshot/visual-diff harness: <e.g. Playwright spec + compare-gallery script>
- Stale-reference lint (for /curate): <your-stale-lint command, or "none yet">
- Read-only real-data dev surface (for live spot-checks without triggering pollers): <...>
-->

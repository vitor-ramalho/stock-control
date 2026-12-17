# docs/specs/ — the traceability spine

One folder per feature/demand: `docs/specs/<slug>/`. It accumulates the artifacts as the demand moves
through the pipeline: `PRD.md` (intake) → `TECHPLAN.md` (tech plan) → review notes → QA report. Slug =
short-kebab. Keep specs after shipping — they're the record from intent to merged code.

---

## `PRD.md` template (Stage 0 — `/intake`)

```md
# PRD — <feature>
Status: draft | approved · Stakeholder: · Date:

## Problem / why
<the demand in one paragraph — the user pain or product goal>

## Users & job-to-be-done
<who hits this, what they're trying to do>

## Scope
- In:  <what we will do>
- Out: <explicit non-goals>

## Acceptance criteria
<numbered, testable. Prefer Given/When/Then. These become the QA checklist + the dev's done-bar.>
1. Given … when … then …

## Success signal
<how we know it worked>

## Open questions
<anything needing a Stakeholder decision before/at the gate>
```

## `TECHPLAN.md` template (Stage 1 — `/techplan`)

```md
# Tech plan — <feature>   (← PRD: ./PRD.md)

## Approach
<the chosen approach + why; alternatives rejected>

## Impact map
- Files/modules touched: <list>
- Data / contract changes: <list, or none>
- Architecture note: <new pattern? update arch docs?>

## Test strategy
<what proves it: which unit/integration/e2e; the acceptance test per task>

## Task breakdown
| # | Task | Size | Owner | Acceptance test |
|---|---|---|---|---|
| 1 | … | jr/sr/self | dev / orchestrator | <the failing test or concrete check> |

## Risks / rollout
<what could break; branch/merge plan>
```

Review notes + QA report go in the same folder (`REVIEW.md`, `QA.md`) or appended to the TECHPLAN.

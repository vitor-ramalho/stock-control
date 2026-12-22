# PRD: Serviços (OS), NFS-e, Recorrência, Agendador→OS and Module entitlements
Status: **approved** by the Orchestrator under delegated authority (see DECISIONS.md) · Stakeholder: Vitor · Date: 2026-12-22

## Problem / why
- **What softV Caixa covers today:** retail, meaning PDV, stock, cash and NFC-e.
- **What service businesses need and don't have:** a way to record the work they do, bill it (once or
  on a recurring basis), and issue the municipal service invoice (NFS-e).
- **What the Agendador does today:** it books services, but nothing happens downstream once the
  service is done.
- **The commercial risk:** a heavy system where most layers go unused.
- **What softV needs:** to sell modules à la carte and later price by feature.

## Users & job-to-be-done
- **Service business owner/manager (Caixa admin/manager):**
  - Open an OS, record the services and parts, and close it.
  - Charge for it and issue the NFS-e.
  - Set up monthly contracts that bill on their own.
- **Receptionist / Agendador staff:** mark an appointment as done, so that an OS shows up in the Caixa
  without typing it again.
- **softV operator (superadmin, backoffice):** decide which modules each customer has, and control
  integrations and fiscal readiness.

## Scope
### In
- **E1. Module entitlements (Caixa backoffice).**
  - A per-tenant set of modules: `pdv`, `caixa`, `estoque`, `nfce`, `servicos`, `nfse`, `recorrencia`,
    `integracao_agendador`.
  - The backoffice turns them on and off.
  - The backend enforces them (guard): a disabled module returns 403 `MODULE_DISABLED`.
  - The frontend hides the navigation and routes of disabled modules.
  - Every change is audit-logged with who did it and when.
- **E2. Service orders (OS).**
  - Statuses: `aberta → em_andamento → concluida → faturada`, plus `cancelada`.
  - Content: customer, items (service lines with description, quantity and unit price; part lines
    linked to products), discounts, notes, and origin (`manual` | `agendador` | `recorrencia`).
  - Completing an OS that has parts withdraws them from stock (StockMovement with an `os` origin).
  - Billing an OS registers the receivable: it records a payment, in the open cash register when the
    payment is received immediately.
  - The OS can request an NFS-e.
  - Listing with filters, detail page, sequential number per tenant.
- **E3. Agendador → OS integration.**
  - Two independent systems: no shared users and no proxying.
  - The Caixa issues a per-tenant **integration key**: created and revoked by the tenant admin, shown
    only once, stored hashed.
  - The Agendador org admin pastes the key and the Caixa base URL into Agendador settings.
  - When an appointment becomes `realizado`, the Agendador POSTs a signed OS payload to the Caixa
    inbound endpoint.
  - Delivery is at-least-once with retry and is idempotent on an external reference.
  - The Caixa creates an OS with origin `agendador` and links or creates the customer.
  - The Agendador `Service` gains an optional price.
- **E4. NFS-e (national standard).**
  - Emission from a billed OS, through the national NFS-e API (Sefin Nacional/ADN), using the
    tenant's existing A1 certificate and establishment data.
  - Build the DPS, sign it, transmit it, store the result (access key, number, XML) and expose the
    DANFSe link/PDF.
  - Cancellation event.
  - Environments: homologation (produção restrita) and production.
  - Municipal readiness:
    - Pedro Leopoldo/MG first, then Belo Horizonte/MG.
    - Each municipality is checked against the national convênio.
    - A municipality that is not adherent is reported as unsupported, explicitly.
  - Per-establishment service settings: municipal registration (IM), default national tax code
    (cTribNac), ISS rate, Simples flag.
- **E5. Recurrence.**
  - Contracts per customer: items, value, billing day, start/end, status `ativo | pausado | encerrado`.
  - A daily job generates, on the billing day, an OS with origin `recorrencia`, already concluded and
    ready to bill.
  - The NFS-e is issued automatically when the contract says so.
  - Idempotent per contract per competence month.
- **E6. Backoffice robustness.**
  - Tenant detail shows modules, integration keys (status, last use) and NFS-e readiness.
  - Paginated tenant list with search.
  - Every backoffice mutation is audit-logged.

### Out (this run)
- Paid NFS-e intermediaries.
- Non-national municipal webservices. ABRASF/BHISS adapters only if research proves BH is not on the
  national API, and then as a documented follow-up.
- Real production emission: no customer A1 certificate is available tonight.
- Card or boleto charging for recurrence. Recurrence generates OS and NFS-e; payment is recorded
  manually.
- Price per module (billing). This PRD only lays the entitlement ground.
- Production deploy.

## Acceptance criteria
### E1 Entitlements
1. Given a tenant without module `servicos`, when its user calls any `/service-orders` endpoint, then
   the API answers 403 `{code:"MODULE_DISABLED", module:"servicos"}`.
2. Given the superadmin toggles `servicos` on for a tenant in the backoffice, when that tenant's user
   reloads, then the "Serviços" navigation item appears.
3. Every toggle writes an audit row (actor, tenant, module, from→to, at).
4. Existing tenants are migrated with the modules they already use (`pdv`, `caixa`, `estoque`, plus
   `nfce` if they have an NFC-e profile), so nobody loses access.
5. A module whose prerequisite is off cannot be enabled, with a clear message: `nfse` requires
   `servicos`, `recorrencia` requires `servicos`, `nfce` requires `pdv`.

### E2 OS
6. A manager creates an OS with 1 service line and 1 part line. Totals are computed server-side, and
   the number is `OS-000001` per tenant, sequential with no gaps.
7. Status transitions outside `aberta→em_andamento→concluida→faturada` (and `→cancelada` before
   `faturada`) are rejected with 409.
8. Concluding an OS with a part line decreases that product's stock and records a StockMovement with
   origin `os`. Cancelling a concluded but unbilled OS restores the stock.
9. Billing an OS records the payment method and, when a cash register is open, a FinancialEntry `in`.
   A billed OS is read-only.
10. Cross-tenant access to an OS returns 404.

### E3 Agendador→OS
11. The Caixa admin creates an integration key. The plaintext is shown once, and only a hash is
    stored. Revoking it makes inbound calls with that key return 401.
12. In the Agendador, marking an appointment `realizado` (org with the integration configured)
    results in exactly one OS in the Caixa with origin `agendador`. It contains the client, the
    service as a line with its price, and the professional and date in the notes. This holds even
    when the call is retried.
13. If the Caixa is unreachable, the Agendador keeps the delivery pending and retries with backoff.
    The appointment status change itself is never blocked.
14. No Agendador user can log into the Caixa through this integration, and the inbound endpoint
    accepts nothing but OS creation.

### E4 NFS-e
15. From a billed OS of an establishment with NFS-e configured, "Emitir NFS-e" builds a DPS that
    validates against the national schema. It is signed with the tenant certificate and transmitted.
    On authorization, the access key, number and XML are stored and the OS shows the NFS-e as
    authorized.
16. Rejections surface the government message and keep the OS billable for re-emission after a fix.
    Emission is idempotent per OS.
17. An authorized NFS-e can be cancelled with a reason, and the event is stored.
18. The readiness check reports, per establishment:
    - certificate present and valid;
    - IM informed;
    - municipality adherent to the national NFS-e;
    - service code set.
    Emission is blocked until it is ready.
19. Pedro Leopoldo (3149309) and Belo Horizonte (3106200) are handled per the research. If either is
    not adherent, the readiness says so explicitly.

### E5 Recurrence
20. An active contract with billing day D generates exactly one concluded OS with origin
    `recorrencia` on day D for the competence month, even if the job runs several times.
21. Paused and ended contracts generate nothing. With `emitirNfseAutomatico`, the generated OS is
    billed and an NFS-e emission is queued.

### E6 Backoffice
22. The tenant list paginates and searches by name or slug. The tenant detail shows modules (with
    toggles), integration keys (prefix, created, last used, revoked) and NFS-e readiness.
23. All backoffice mutations are audit-logged and visible on the tenant detail.

### Validation
24. Backend unit and e2e tests cover criteria 1–21.
25. A local end-to-end GIF made with claude-in-chrome shows:
    - the backoffice enabling modules;
    - an Agendador appointment marked realizado;
    - the OS appearing in the Caixa;
    - the OS concluded and billed;
    - the NFS-e emitted in the validation environment that was used.

## Success signal
A demo tenant set up as a "service business" (servicos + nfse + recorrencia, without pdv/estoque) sees
only those modules and runs: appointment → OS → billing → NFS-e, plus a contract that bills itself.

## Open questions (resolved under delegated authority)
- **Q1. Which municipal API is used?** Resolved by research-nfse-nacional.md. The national API is used
  where the municipality is adherent.
- **Q2. Where does the OS live?** In the Caixa: it owns customers, stock and the financial entries.
  The Agendador only produces OS.
- **Q3. What is the integration auth?** A per-tenant API key (hash stored) plus an HMAC body
  signature with timestamp. No OAuth, so that there are no shared users.

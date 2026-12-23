# PRD: Produtos em peso, etapa 2: leitura da balança de checkout no PDV (Web Serial)
Status: approved · Stakeholder: Vitor (Orchestrator under delegated authority) · Date: 2026-12-23
Depends on: `../produtos-peso-etapa1/PRD.md`, which provides the product unit (UN/KG), decimal quantities,
manual weight entry in the PDV and parsing of weighed-label barcodes. Etapa 2 assumes etapa 1 has shipped.

## Problem / why
- **Today (after etapa 1):** a KG product is sold by typing its weight by hand, or by scanning a label printed
  by a labelling scale. At a checkout scale (the scale beside the cashier), the cashier reads the display and types it.
- **The pain:** typing is slow, errors cost money (a typed 1,25 kg instead of 0,125 kg), and a hand-typed weight
  is a weak position legally. The scale is the certified instrument (INMETRO), and the sale should carry the
  weight the scale reported.
- **The goal:** the PDV (`/pos`, which runs in the browser) reads the stable weight straight from a checkout scale
  connected to the PC by RS-232 or USB-serial. It uses the **Web Serial API**, so the customer installs no local agent.

## Users & job-to-be-done
- **Cashier:** adds a KG product, puts it on the scale, and the stable weight lands in the cart. No typing.
- **Store admin/manager, or the softV installer:** pairs the scale once per PC, chooses the protocol and serial
  settings, and confirms a live reading with "Testar conexão".
- **QA / Orchestrator (claude-in-chrome GIF):** checks the whole flow without hardware, using the built-in simulator.

## Platform facts (researched; sources at the end)
- **Supported browsers:** Chromium desktop has Web Serial since 89 (Chrome, Edge, Opera). caniuse also lists
  Chrome Android (159) and Firefox desktop (151+). Safari macOS/iOS and Samsung Internet do not support it, and
  WebKit's position is "opposed" [1][2][3].
  ⇒ **Detect the feature, never sniff the browser:** supported means `'serial' in navigator && window.isSecureContext`.
- **Secure context:** Web Serial works only on HTTPS or `http://localhost`. Production is HTTPS through Caddy
  (deploy-producao). **Opening the PDV by a LAN IP over plain http (`http://192.168.x.x`) is NOT a secure
  context**, so there the PDV behaves as "unsupported" [1].
- **User gesture:** `navigator.serial.requestPort()` must run from a user gesture (click). It cannot run on page
  load or from a timer [1][2].
- **Permission persistence:** `getPorts()` returns the ports this origin was already granted, so after a reload
  the PDV reopens the scale without asking. `port.forget()` (Chrome 103+) revokes access.
  UNCONFIRMED: whether the grant survives for native COM ports and for USB-serial adapters with no serial number.
  Mitigation: if `getPorts()` comes back empty, show "Selecionar porta" again (one click).
- **Permissions-Policy:** the `serial` feature defaults to `self`. Today `deploy/Caddyfile` sends no
  Permissions-Policy for the app domain, and that must stay so. The PDV must not be embedded in an iframe [1].
- **Opening the port:** `port.open({ baudRate, dataBits: 7|8, stopBits: 1|2, parity: 'none'|'even'|'odd', flowControl })`.
  - Events: `navigator.serial` fires `connect` and `disconnect`.
  - An open stream errors when the device is unplugged.
  - Data arrives in **arbitrary chunks**, so frames must be reassembled from a buffer [2].
  - A port that is already open (another tab, or another app on Windows) makes `open()` reject. The exact
    `DOMException` name is UNCONFIRMED, so any rejection of `open()` is treated as "porta ocupada/indisponível".

## Scale protocols (researched; reference implementation: ACBr `ACBrBAL*`, the de-facto BR open-source library [4])
| Family | Request | Response frame | Status codes | Typical serial |
|---|---|---|---|---|
| **Toledo Prix 3/4 "Prt3"/P03 (ACBr "Protocolo B")** | `ENQ` (0x05) | `STX` + 5 ASCII digits + `ETX`. Weight in grams, no decimal point (`00512` = 0,512 kg) | payload `IIIII` = unstable, `NNNNN` = negative, `SSSSS` = overload | **2400 baud default** (2400/4800/9600), 8N1 [5]. Scale parameter C14 = Prt3/P05A [5] |
| Toledo "Protocolo C" (e.g. 9098) | `ENQ` | `STX` + weight + `CR` (may carry `kg`, may have a decimal point) | same letters | UNCONFIRMED |
| **Filizola BP/MF (and Elgin SA-110 "somente peso 1", which is compatible with Filizola BP and Toledo Prix3 [6])** | `ENQ` | `STX` + weight + `ETX` (some models end with `CR`). 5–6 digits, implied 3 decimals, or with a `.`/`,` | `I` / `N` / `S` as the first char | Varies by model. Field reports: 2400 8N1 and 9600 7E2/7N2 [7]. UNCONFIRMED: factory default |
| Urano | `ENQ` (per ACBr) | ESC-sequence text containing `PESO: 5,10kg`. A blank before `PESO` = unstable, `-` = negative [4] | overload not handled by ACBr | UNCONFIRMED. ACBr forum: old Urano models do not answer [8] |

Decisions for this etapa:
- Ship **one parser, "Toledo / Filizola (ENQ → STX…ETX)"**:
  - Accepts `ETX` or `CR` as the terminator.
  - Uses the **last complete frame** in the buffer (ACBr learned this from concatenated responses [4]).
  - Strips a trailing `kg`.
  - A payload with a `.` or `,` is read as kg. A payload of digits only is divided by 10^decimals, where
    **decimals = 3 by default, configurable to 2** (calibration; see Toledo protocol A in ACBr [4]).
  - First char `I`/`N`/`S` → `unstable`/`negative`/`overload`. Anything else that is not numeric → `invalid`.
- **Urano is out of scope** (see Open questions) until a real device or manual is at hand.

## Legal / INMETRO note (recommendation, not legal advice)
- **The regulation:** Portaria Inmetro 157/2022 is the consolidated RTM for non-automatic weighing instruments
  (in force since 2023-01-02) [9]. It is OIML R76-based. UNCONFIRMED: the exact clause numbering for
  POS/peripheral data transmission, because the PDF text could not be extracted. Under R76, a result transmitted
  to a peripheral must come only from **stable equilibrium**, and a peripheral must not alter it.
- **What the PDV commits to:**
  1. Use only **stable** frames. Never derive a weight from an unstable frame.
  2. A scale-sourced weight is **read-only**: no edit field, no rounding beyond the scale's resolution.
  3. **Show the weight** (kg, 3 decimals) and the computed line total to the operator before adding it.
  4. Manual entry (etapa 1) is allowed **only** when no scale is configured, or as an explicit fallback after a
     failed read. It is never a silent override of a successful reading.
  5. Never send tare or zero commands to the scale. Tare is done on the scale.
- **Compliance evidence:** the cart line keeps `weightSource: 'scale' | 'manual' | 'label'` on the client only.
  Persisting it on the sale is an open question.

## Scope
### In
- **Scale service (frontend only, no backend change):**
  - Feature detection.
  - Pairing (`requestPort`), then reopening (`getPorts`) on PDV mount, matched on `getInfo()` usbVendorId/usbProductId.
  - open/close with the configured settings.
  - `readStableWeight()`, which sends ENQ every 300 ms until a stable non-zero frame arrives or **10 s** pass.
  - `connect`/`disconnect` handling.
  - The port closes when the PDV unmounts.
- **Per-terminal configuration** in `localStorage` key `pos-scale-config` (per PC; see the open question).
  Fields: `protocol: 'off' | 'toledo-filizola' | 'simulator'`, `baudRate` (2400 default; 4800/9600),
  `dataBits` (8 default/7), `parity` (none default/even/odd), `stopBits` (1 default/2), `decimals` (3 default/2),
  `autoRead` (true).
- **"Balança" dialog**, opened from a button in the PDV header (cashier role included, because pairing needs a
  click on that PC). It has the protocol and serial fields, "Selecionar porta", "Testar conexão" (a live reading
  refreshing about every 500 ms with weight + status), "Esquecer porta" (`forget()`), and Save.
- **PDV weight capture:** adding a KG product (grid click or search/barcode Enter) while a scale is connected and
  `autoRead` is on opens the **weight capture dialog**, which reads automatically. Shortcut **F2** re-reads.
  Enter confirms a stable weight. Esc cancels (nothing is added).
- **Simulator:** a protocol-level fake port behind the same serial interface (below).
- Unit tests for the frame parser and the read loop, run against the simulator.

### Out
- Label printing, programming prices and PLUs into the scale (carga de PLU), and Ethernet/Wi-Fi scale protocols.
- Urano, Toledo protocol A (with checksum), continuous-send mode, and tare/zero commands.
- A local agent or native bridge, and Safari support. Safari falls back to manual entry.
- Backend or schema changes, unless open question 3 is answered "yes".
- Weighed-label barcodes and manual entry themselves (etapa 1, reused unchanged).

## Simulator (exact behaviour)
- **Who can see it:** offered in the protocol select only when `process.env.NODE_ENV !== 'production'` or the
  build flag `NEXT_PUBLIC_SCALE_SIMULATOR=1` is set. Production builds never show it.
- **While active:** the PDV header shows a persistent amber **"SIMULADOR"** badge.
- **What it fakes:** an object with the same `open/readable/writable/close` surface the service uses. Each
  `ENQ` written queues one response frame, produced byte-exact as the real protocol (STX + 5 digits + ETX), and
  delivered in **2 chunks** to exercise reassembly.
- **Settings** (in the Balança dialog, saved under `pos-scale-config.simulator`):
  - `weightKg` (default 0.512).
  - `unstableReads` (default 3): the first N ENQs of each read return `IIIII`, then `PPPPP` from `weightKg`.
  - `mode`:
    - `normal`: as above.
    - `never-stable`: always `IIIII`.
    - `zero`: `00000`.
    - `negative`: `NNNNN`.
    - `overload`: `SSSSS`.
    - `silent`: no answer, which tests the timeout.
    - `disconnect-mid-read`: after the 2nd ENQ, the stream errors and a `disconnect` event fires.
- **Why it is deterministic:** no randomness, so GIFs and tests can be reproduced.

## UI contract
**Balança dialog states** (all copy pt-BR):
| State | Shows | Actions |
|---|---|---|
| `unsupported` | "Este navegador/endereço não acessa a balança. Use Chrome ou Edge no computador, em https. O peso será digitado." | Close |
| `off` | protocol select = Desligada | choose a protocol |
| `no-port` | "Nenhuma porta selecionada" | **Selecionar porta** (user gesture) |
| `connecting` | spinner "Conectando…" | — |
| `connected` | port label (vendor:product or "Porta serial"), current settings | Testar conexão, Esquecer porta, Salvar |
| `testing` | big live weight `0,512 kg` + status chip (Estável / Instável / Zero / Negativo / Sobrecarga / Sem resposta) | Parar teste |
| `error` | "Porta ocupada ou indisponível. Feche outros programas/abas que usam a balança." or "Balança não respondeu: confira protocolo e velocidade (baud)." | Tentar novamente, Selecionar outra porta |

**PDV header chip:** `Balança: conectada` (green) · `desconectada` (red, clickable → dialog) · `SIMULADOR` (amber).
When the scale is off or unsupported, no chip is shown.

**Weight capture dialog** (one per KG product added; shows the product name and R$/kg):
| State | Shows | Keys |
|---|---|---|
| `waiting` (zero) | "Coloque o produto na balança" | Esc cancel |
| `unstable` | "Estabilizando…" (no number: the protocol sends none) | Esc |
| `stable` | read-only `0,512 kg`, `× R$ 39,90/kg = R$ 20,43` (rounding per etapa 1), source "Balança" | **Enter confirm**, F2 re-read, Esc |
| `negative` / `overload` | "Peso negativo: zere a balança" / "Acima da capacidade da balança" | F2 re-read, Esc |
| `timeout` | "Não foi possível ler um peso estável" | F2 re-read, **Digitar peso** (etapa 1 manual input), Esc |
| `disconnected` | "Balança desconectada" | Digitar peso, Esc |

- On an added scale-sourced line, the cart shows the quantity read-only, followed by `kg · balança`.
- Selecting the line and pressing F2 (or its "Repesar" icon) re-reads the scale and replaces the weight.

## Acceptance criteria
1. **Unsupported browser.** Given Safari (or any browser without `navigator.serial`), or the PDV opened over plain
   http on a LAN IP, when the cashier adds a KG product, then the etapa-1 manual weight input opens directly.
   The Balança dialog shows `unsupported`, and no error is thrown.
2. **Pairing.** Given a supported browser and protocol "Toledo / Filizola", when the user clicks "Selecionar porta"
   and picks a port, then the port opens with the saved settings and the dialog shows `connected`.
   `requestPort` is never called without a click.
3. **Reopen after reload.** Given a port that was paired before, when the PDV reloads, then it reopens through
   `getPorts()` without a picker and the chip shows "conectada".
   If `getPorts()` is empty, the chip shows "desconectada" and the dialog offers "Selecionar porta".
4. **Per-PC configuration.** Given a saved config, when the same user logs in on another PC, then that PC has no
   scale configured. Config lives in `localStorage` `pos-scale-config` only.
5. **Testar conexão.** When the user starts "Testar conexão" (simulator, `normal`, weight 1.250), then the
   reading refreshes and shows "Instável" and then `1,250 kg Estável` within 2 s.
6. **Auto read, happy path.** Given a connected scale and `autoRead`, when a KG product is added, then the
   capture dialog sends ENQ, goes through `unstable`, and reaches `stable`. Enter adds the line with the scale
   weight as its quantity, `weightSource: 'scale'`. The weight cannot be edited anywhere in the dialog or the cart.
7. **Unit products untouched.** Given a UN product, when it is added, then no ENQ is sent and the etapa-1/current
   behaviour holds.
8. **Weighed label untouched.** Given a weighed-label barcode (etapa 1), when it is scanned, then the weight from
   the label is used and the scale is not read.
9. **Never stabilises.** Given simulator `never-stable`, when a KG product is added, then after 10 s the dialog
   shows `timeout` with "Repetir (F2)" and "Digitar peso". Nothing is added automatically.
10. **Weight zero.** Given simulator `zero`, then the dialog stays in `waiting`, keeps polling, and never adds 0 kg.
    After 10 s it shows `timeout`. If the weight then becomes positive and stable (change the simulator weight and
    press F2), it reaches `stable`.
11. **Negative / overload.** Given `negative` or `overload`, then the dialog shows the matching message, and Enter
    does nothing.
12. **Disconnect mid-read.** Given `disconnect-mid-read` (or a cable pulled), then the dialog shows
    `disconnected`, the chip turns "desconectada", the port resources are released, and no partial weight is used.
    On a later `connect` event for the same port, the service reopens it on its own.
13. **Port busy.** Given the port is open in another tab or app, when the PDV tries to open it, then the chip shows
    "desconectada" and the dialog shows the "Porta ocupada" error. The PDV keeps working with manual entry.
14. **Wrong settings.** Given the wrong baud or protocol (simulator `silent`), when testing, then after 10 s the
    result is "Sem resposta" with the "confira protocolo e velocidade" hint.
15. **Frame reassembly.** A unit test feeds `STX 0 0 5` and then `1 2 ETX` as separate chunks, then two
    concatenated frames. The parser returns 0.512 kg from the last complete frame. It parses `IIIII`/`NNNNN`/`SSSSS`,
    a `CR` terminator, a trailing `kg`, `1.250`/`1,250`, and `decimals: 2` (`01250` → 12.50 kg). Garbage →
    `invalid`, never a number.
16. **Re-read.** Given a stable reading in the dialog, when F2 is pressed, then a new read starts. Given a selected
    scale-sourced cart line, F2 / "Repesar" replaces its weight with the new stable reading.
17. **Manual fallback is explicit.** Given a scale is connected, then the manual weight input is reachable only
    from `timeout` or `disconnected` ("Digitar peso"), and that line gets `weightSource: 'manual'`.
18. **Simulator gating.** Given a production build without `NEXT_PUBLIC_SCALE_SIMULATOR=1`, then "Simulador" is
    not offered. When the simulator is active, the "SIMULADOR" badge is always visible on the PDV.
19. **Cleanup.** When the user leaves `/pos`, then the reader is cancelled and the port is closed, and opening
    `/pos` again reconnects. A second open PDV tab hits AC 13 and does not crash.
20. **GIF.** With claude-in-chrome on the built app and the simulator, record this flow: pair the simulator, run
    the test showing unstable then stable, add a KG product, see the dialog go unstable → stable, press Enter, and
    the cart line shows `0,512 kg · balança`.

## Success signal
- A cashier at a Toledo Prix 3 (Prt3, 2400 8N1) sells a KG product with zero keystrokes for the weight.
- QA passes AC 1–20 on the simulator.
- One real-hardware smoke test, by the Stakeholder or a pilot store, before the feature is advertised.

## Open questions (with recommendation)
1. **Where does the config live: per PC (`localStorage`) or per tenant (backend)?**
   - Recommend **localStorage**. The port, baud and grant are physical facts of that PC, and the Web Serial grant
     itself is per browser profile. It needs no backend or migration.
   - Revisit only if installers ask for remote presets.
2. **After a stable reading: auto-add, or confirm with Enter?**
   - Recommend **Enter to confirm**. It costs one keystroke, and the operator sees the weight before it is added
     (legal note item 3). It also avoids adding a weight while a hand still rests on the scale.
   - An auto-add toggle can come later.
3. **Persist `weightSource` on the sale item (backend column) for audit?**
   - Recommend **not in etapa 2**. Keep it client-side and do it only if a fiscal or inspection need appears; it
     would be a small additive migration.
4. **Urano support?**
   - Recommend **deferring it**. The ACBr implementation is text-based, overload handling and model coverage are
     UNCONFIRMED, and old models reportedly do not answer [8].
   - Many checkout scales offer a Toledo/Filizola-compatible mode (e.g. Elgin [6]), so document "set the scale to
     Prt3/BP" instead.
5. **Read-timeout value?**
   - Recommend **10 s total, polling every 300 ms**, fixed with no setting. It covers placing the item after the
     scan. ACBr uses 3 s per request [4].
6. **Shortcut key?**
   - Recommend **F2**: it is unused by Chrome/Edge and by the current PDV. It must not collide with any shortcut
     etapa 1 adds; the Orchestrator should check both TECHPLANs.
7. **Who can open the Balança dialog?**
   - Recommend **any PDV role (cashier included)**: pairing has to happen on that PC by a click, and the dialog
     changes no tenant data.

## Sources
1. MDN: Web Serial API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API
2. Chrome for Developers: Read from and write to a serial port: https://developer.chrome.com/docs/capabilities/serial
3. caniuse: Web Serial API: https://caniuse.com/web-serial
4. ACBr source (git-svn mirror): `Fontes/ACBrSerial/ACBrBAL/ACBrBALToledo.pas`, `ACBrBALFilizola.pas`,
   `ACBrBALUrano.pas`, `ACBrBALClass.pas`: https://github.com/open-fidias/ACBr
5. Toledo checkout scale manual (ENQ, 2400 default, 8N1, C14 = Prt3/P05A): https://pctoledo.org/download/file.php?id=1277
6. ACBr forum: Elgin SA-110 compatibility table: https://www.projetoacbr.com.br/forum/topic/24891-balan%C3%A7a-elgin-sa-110/
7. ACBr forum: Filizola CS-15 communication: https://www.projetoacbr.com.br/forum/topic/4934-comunica%C3%A7%C3%A3o-balanca-filizola-cs-15/
   ACBr Filizola/Toledo emulator (ENQ → STX 00000 ETX): https://www.projetoacbr.com.br/forum/files/file/430-emulador-de-balan%C3%A7as-filizola-toledo/
8. ACBr forum: Urano: https://www.projetoacbr.com.br/forum/topic/4198-acbrbal-urano/ and https://www.projetoacbr.com.br/forum/topic/993-problema-com-balan%C3%A7a-urano/
9. Portaria Inmetro 157/2022 (RTM, instrumentos de pesagem não automáticos): https://sibapem.com.br/wp-content/uploads/2023/01/Portaria-157-2022.pdf

## Gate decision (2026-12-23, orchestrator acting as Stakeholder by delegation)
APPROVED. All 7 open-question recommendations accepted: config per PC (localStorage); confirm with Enter;
no backend `weightSource` in etapa 2; Urano deferred (use Toledo/Filizola-compatible mode); fixed 10 s / 300 ms;
F2 re-read (TECHPLAN must confirm no clash with existing PDV shortcuts); Balança dialog open to any PDV role.
Added constraint: the scale capture EXTENDS etapa 1's weight dialog (one dialog, scale mode vs manual mode),
not a second parallel dialog. Scale reading applies to KG products only; L/M stay manual.
A real-hardware smoke test is required before the feature is advertised to customers.

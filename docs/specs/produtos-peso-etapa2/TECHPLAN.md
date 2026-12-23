# Tech plan: Produtos em peso, etapa 2: balança de checkout no PDV   (← PRD: ./PRD.md)
Status: draft · 2026-12-23 · Builds on `../produtos-peso-etapa1/TECHPLAN.md` (T6: `weight-dialog.tsx`, cart `lineId`)

## Approach
- **Frontend only.** No backend, schema or contract change. `weightSource` stays client-side (PRD gate, OQ3).
- **`erp-frontend/lib/scale/`** is framework-free, with no `@/` imports, no enums and relative imports that end in `.ts`.
  That lets Node run the tests directly with type stripping.
  - `web-serial.d.ts`: minimal local types for `navigator.serial`, `SerialPort` (open/close/readable/writable/
    getInfo/forget, EventTarget for `disconnect`), `SerialOptions`, `SerialPortInfo`. TS 5.9 `lib.dom` has no
    Web Serial and `@types/w3c-web-serial` is not installed, so there is no new dependency. `shortcut:` hand-written subset of the spec; swap for
    `@types/w3c-web-serial` if we need more of the API.
  - `protocol.ts` (pure): `ENQ = 0x05`. `parseLastFrame(buf: Uint8Array, decimals: 2|3) → { frame: Frame | null; rest: Uint8Array }`.
    It finds the **last** `STX…(ETX|CR)` in the buffer and keeps the bytes after it as `rest`, so a partial
    frame carries into the next chunk. It strips a trailing `kg`.
    - `I`/`N`/`S` first char → `unstable`/`negative`/`overload`.
    - A payload with `.` or `,` is read as kg. Digits only → `int / 10^decimals`, then round3. 0 → `zero`.
      Anything else → `invalid`, never a number.
    - `Frame = {status:'stable', kg} | {status:'zero'|'unstable'|'negative'|'overload'|'invalid'}`.
    - It also exports `encodeFrame(payload)` (STX+payload+ETX), which the simulator uses.
  - `reader.ts`: `createScaleReader(port: ScalePortLike, decimals)`. One pump loop holds the reader lock and
    appends chunks to the buffer.
    - `requestFrame(waitMs)` writes ENQ and resolves with the next parsed frame, or `null` after `waitMs`.
      It rejects with `ScaleDisconnectedError` when the stream errors.
    - `close()` cancels the reader, releases the locks and closes the port.
    - `readStableWeight(reader, { signal, onFrame, intervalMs = 300, timeoutMs = 10_000 })` returns
      `{status:'stable',kg} | {status:'timeout', last} | {status:'disconnected'} | {status:'aborted'}`.
      It polls until a stable frame with kg > 0. Zero, unstable, negative and overload keep polling, and
      `onFrame` drives the UI.
    - `ScalePortLike = Pick<SerialPort,'readable'|'writable'|'open'|'close'> & EventTarget` is the transport
      interface. Real `SerialPort` and the simulator both satisfy it, so there is no wrapper class.
  - `simulator.ts`: `createSimulatorPort(settings)` implements `ScalePortLike` with Web Streams (global in
    browsers and in Node 22).
    - Each ENQ queues `encodeFrame(...)`, delivered in 2 chunks, per the PRD rules: `unstableReads` counted
      per read and reset by `resetRead()`, plus every `mode`.
    - `disconnect-mid-read` errors the readable after the 2nd ENQ and dispatches `disconnect` on the port.
    - It is deterministic, with no randomness.
  - `config.ts`: `ScaleConfig` and its defaults (PRD fields, plus `simulator: {weightKg, unstableReads, mode}` and
    `port?: {usbVendorId, usbProductId}`).
    - `SIMULATOR_ENABLED = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_SCALE_SIMULATOR === '1'`.
      Both values are inlined at build, which matters because the build is `output: 'export'`.
    - `isSerialSupported() = 'serial' in navigator && window.isSecureContext`.
    - A stored `protocol: 'simulator'` with the simulator disabled is read as `off`.
- **State: `store/scale.ts`**, zustand, the same pattern as `store/pos-cart.ts`.
  - `persist` writes **config only** (`partialize`) under the key **`pos-scale-config`**. The runtime fields
    (`status: unsupported|off|no-port|connecting|connected|disconnected|error-busy`, `reader`) are not persisted.
  - On rehydrate the config goes through a zod parse, and an invalid config falls back to the defaults (it
    is an untrusted localStorage value).
- **Lifecycle: `hooks/use-scale-connection.ts`**, mounted once in `pos/page.tsx`.
  - On mount, if the protocol is not `off` and serial is supported: call `getPorts()` and match it by
    vid/pid. With no vid, use the port when `getPorts()` returns exactly one. Then `open(settings)` and
    `createScaleReader`.
  - `open()` rejects → `error-busy` (AC13, 19). No match → `no-port` and chip "desconectada" (AC3).
  - A `disconnect` event or a pump error → `reader.close()`, status `disconnected`.
  - A `navigator.serial` `connect` event for a matching port → reopen (AC12).
  - Unmount → `close()` (AC19). The simulator follows the same path, with `createSimulatorPort` in place of `getPorts`.
  - `requestPort()` is called only from the "Selecionar porta" click handler (AC2).
- **UI**
  - `components/pos/scale-settings-dialog.tsx` (Balança): the PRD state table, built with the existing
    `ui/dialog` and `ui/select`. "Simulador" is offered only when `SIMULATOR_ENABLED`, and the simulator
    settings appear when it is selected.
    - "Testar conexão" calls `requestFrame(300)` every 500 ms. After 10 s with no frame it shows "Sem resposta" (AC5, 14).
    - "Esquecer porta" calls `port.forget?.()` and clears `config.port`.
  - `components/pos/scale-status-chip.tsx`: conectada (green) / desconectada (red, opens the dialog) /
    SIMULADOR (amber, always shown while the simulator is active). Hidden when off or unsupported. It goes
    with a "Balança" button in the header of `pos/page.tsx`. All roles can open it, because the page already
    allows admin/manager/cashier.
- **Plug into etapa 1's `components/pos/weight-dialog.tsx`: one dialog with a `mode` (gate constraint).**
  - It opens in `'scale'` mode when `product.unit === 'KG'`, status is `connected` and `autoRead` is on.
    Otherwise it opens in `'manual'` mode, which is the etapa-1 flow unchanged (AC1, 7). L and M are always manual.
  - Scale mode runs `readStableWeight` with an `AbortController`, aborted on close, Esc or F2.
    - It renders the PRD states: waiting, unstable, stable, negative/overload, timeout, disconnected.
    - In `stable` the weight is read-only, with `× R$/kg = lineSubtotal(...)` from etapa 1's `lib/stock.ts`.
    - Enter confirms only in `stable`.
    - "Digitar peso" switches to manual mode, and only from `timeout` or `disconnected` (AC17).
  - The dialog handles F2 in its own `onKeyDown` with `preventDefault` (never global). **No clash:** the only key handler in the app today is Enter in `product-search-bar.tsx`, and etapa 1
    adds only Enter `onSubmit`. There is no F-key handler anywhere.
  - Cart (`store/pos-cart.ts`): the line gets `weightSource?: 'scale'|'manual'|'label'`, set by
    `addWeighedLine` (a label → `'label'`), plus `replaceWeight(lineId, q)`.
    - `cart-item.tsx`: a scale line shows a read-only `0,512 kg · balança` and a "Repesar" icon button.
    - F2 while the row is focused, or the icon, reopens the dialog in scale mode for that `lineId` and
      replaces the weight on Enter (AC16).
    - A scale line never opens the manual editor (AC6).
  - Label scans never reach the dialog in etapa 1, so AC8 holds by construction.
- **Rejected:** a second capture dialog (gate); a transport wrapper class (`SerialPort` is the interface);
  backend config (OQ1); Vitest/Jest (`node --test` is enough).
  - Polling from a `setInterval` without a reader lock owner: concurrent reads would throw on a locked stream.

## Impact map
- **New:**
  - `erp-frontend/lib/scale/{web-serial.d.ts, protocol.ts, reader.ts, simulator.ts, config.ts, scale.test.ts}`
  - `store/scale.ts`, `hooks/use-scale-connection.ts`
  - `components/pos/{scale-settings-dialog, scale-status-chip}.tsx`
- **Changed:**
  - `components/pos/weight-dialog.tsx` (scale mode), `store/pos-cart.ts` (`weightSource`, `replaceWeight`)
  - `components/pos/cart-item.tsx`, `app/(dashboard)/pos/page.tsx` (hook, chip, button), `components/pos/index.ts`
  - `tsconfig.json`: `"allowImportingTsExtensions": true`. This is legal because `noEmit` is already true,
    and it is needed for the `.ts` import suffixes.
  - `package.json`: `"test:scale": "node --experimental-strip-types --test lib/scale/"`. Node 22.14 is
    installed; the flag is harmless on ≥22.18.
- **Data / contract:** none on the backend. There is a new localStorage key `pos-scale-config`. The cart's
  persisted line gains an optional field, so no migration is needed.
- **Deploy:** `deploy/Caddyfile` must keep sending no `Permissions-Policy` (it sends none today). To turn the
  simulator on in a QA build, build with `NEXT_PUBLIC_SCALE_SIMULATOR=1`.

## Test strategy
- **Unit, `npm run test:scale`** (`node:test` + `node:assert/strict`, no dependencies; verified working on
  Node 22.14 with `.ts` imports and global `ReadableStream`). The file is `lib/scale/scale.test.ts`:
  - parser (AC15):
    - `STX 0 0 5` then `1 2 ETX` → 0.512.
    - Two concatenated frames → the last one wins.
    - `IIIII`/`NNNNN`/`SSSSS`, the CR terminator, a trailing `kg`, `1.250` and `1,250`.
    - `decimals:2` `01250` → 12.5. `00000` → zero. Garbage → invalid.
  - reader + simulator, with short timeouts (`intervalMs: 10, timeoutMs: 200`):
    - `normal`: 3 unstable reads, then stable 0.512, delivered in 2 chunks (AC6).
    - `never-stable` → timeout (AC9).
    - `zero` → timeout with `last.status === 'zero'` (AC10).
    - `negative`/`overload` → timeout with that status (AC11). `silent` → timeout, `last === null` (AC14).
    - `disconnect-mid-read` → `disconnected`, and `close()` resolves (AC12). Abort → `aborted`.
- **Static checks:** `npx tsc --noEmit`, `npm run lint` and `npm run build` must be clean, the build also with `NEXT_PUBLIC_SCALE_SIMULATOR=1`.
  Check that the production build without the flag has no "Simulador" string in `out/` (AC18).
- **Browser (QA, claude-in-chrome, simulator, `next dev` or the flagged build on localhost):** AC1–14, 16–19,
  and the AC20 GIF.
  - AC1: force unsupported by opening the PDV over `http://<LAN-IP>` (not a secure context).
  - AC13/19: two PDV tabs with a real port when one is available. Otherwise mark it UNTESTED and leave it
    to the hardware smoke test.
  - The real-hardware smoke test is the Stakeholder's, as the PRD gate requires.

## Task breakdown
Branch `feat/produtos-peso-etapa2`, cut from `feat/produtos-peso-etapa1` once etapa-1 T6 (weight dialog and
`lineId`) has landed. T1 can start before that. One `frontend` agent runs T1 → T2 → T3.

| # | Task | Size | Owner | Acceptance test |
|---|---|---|---|---|
| T1 | `lib/scale/*` (types, parser, reader, simulator, config) + `scale.test.ts` + tsconfig flag + `test:scale` script | sr | frontend | `npm run test:scale` green on the cases above (AC9–12, 14, 15 at unit level); tsc clean |
| T2 | `store/scale.ts` + `use-scale-connection` + Balança dialog + header chip/button in `pos/page.tsx` | sr | frontend | Browser: AC2, 3, 4 (key only), 5, 13, 14, 18, 19; Balança `unsupported` (AC1, dialog half); tsc/lint/build clean, both with and without the simulator flag |
| T3 | Weight dialog scale mode + F2/Enter/Esc + "Digitar peso" fallback + cart `weightSource`/`replaceWeight` + cart-item read-only line and "Repesar" | sr | frontend | Browser: AC1 (manual opens directly), 6–12, 16, 17; UN and label flows unchanged |
| T4 | Verify: code review, QA against AC1–20 + the AC20 GIF, curate docs | — | orchestrator + qa | QA GO; hardware smoke test listed as pending |

## Risks / rollout
- **The grant may not persist** for native COM ports or adapters with no serial number (UNCONFIRMED). The
  fallback is the one-click "Selecionar porta". The vid/pid match falls back to "exactly one granted port".
- **Real-scale variance** (Filizola baud/7E2, a `CR` terminator, 2 decimals) is covered by settings and the
  parser, but proven only by the hardware smoke test. Do not advertise the feature before it passes.
- **`allowImportingTsExtensions`** is used only inside `lib/scale`. Turbopack and tsc resolve explicit `.ts`. If
  `next build` objects, fall back to `.mts` test files plus a tsconfig `exclude` for `lib/scale/*.test.ts`.
- **Etapa-1 coupling:** T3 edits files that etapa-1 T6 is writing right now, so do not start T3 until that work
  is merged on the etapa-1 branch. Nothing is pushed to main; the Stakeholder merges.

## Gate decision (2026-12-23, orchestrator)
APPROVED with one change: no separate branch — etapa 2 lands on `feat/produtos-peso` after etapa 1 (same PR).
T1 may start now (new files under erp-frontend/lib/scale + tsconfig flag + test:scale script only); T2/T3 start
after etapa-1 frontend T5–T8 are committed. Decisions 2–5 accepted as written (node --experimental-strip-types
tests; F2 dialog-scoped; simulator gating at build time; transport = SerialPort shape, single read loop).

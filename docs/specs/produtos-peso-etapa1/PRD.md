# PRD: Produtos fracionados / por peso (etapa 1: sem balança conectada)
Status: approved · Stakeholder: Vitor (Orchestrator decides under delegated authority) · Date: 2026-12-23

## Problem / why
- softV Caixa only sells whole units. `products.quantity`, `sale_items.quantity` and
  `stock_movements.quantity` are `int`. The checkout DTO requires `>= 1`, the stock DTOs and
  `AddSaleItemDto` use `@IsInt`, and the NFC-e builder hardcodes `<uCom>UN</uCom>`/`<uTrib>UN</uTrib>`.
- The result: an açougue, padaria, hortifrúti or mercado cannot sell 0,350 kg of cheese, enter
  12,5 kg in stock, or scan the price/weight label the store's own scale prints. That excludes the
  most common retail customer.
- Etapa 1 adds the missing pieces:
  - units of measure;
  - 3-decimal quantities end to end;
  - weight entry in the PDV;
  - reading Brazilian scale-label EAN-13 barcodes.
- Reading the weight live from a scale connected to the PC is etapa 2.

## Users & job-to-be-done
- **Cashier (padaria, açougue, hortifrúti, mercado):**
  - Scan the label printed by the store's scale and get the right item, weight and price in the cart.
  - Type a weight by hand when there is no label, such as "0,350" for queijo.
- **Manager/admin:**
  - Register products as KG/L/M with a price per unit and a scale code (PLU).
  - Receive fractional stock (12,5 kg).
  - See stock and reports in the right unit.
  - Configure the label layout the store's scale prints.
- **Fiscal:** the NFC-e must carry the real unit and the fractional quantity, and SEFAZ must not
  reject it (rejeição 629: vProd ≠ qCom × vUnCom).

## Scope
### In
- **E1. Unit of measure on the product:**
  - `unit` ∈ `UN | KG | L | M`, default `UN`. G is not needed: weighed goods are priced per kg and
    entered as 0,350 kg.
  - `UN` keeps integer quantities. `KG | L | M` accept up to 3 decimals.
- **E2. Decimal quantities, numeric(12,3), in:**
  - `products.quantity`, `sale_items.quantity`, `stock_movements.quantity`;
  - the DTOs: checkout, add-sale-item, stock in/out, product create/update;
  - the services: the POS checkout and open-sale flow, stock in/out, product adjust, and service-order
    (OS) parts. OS parts currently reject non-integers (`assertItems`): they become decimal when the
    product is not UN. `service_order_items.quantity` is already numeric(12,3).
  - Every read goes through the existing `numeric` transformer, so quantities come back as numbers,
    never strings.
- **E3. Unit snapshot** on `sale_items.unit` and `fiscal_document_items.unit`, so that a later change to
  the product's unit does not rewrite history.
- **E4. NFC-e:**
  - `uCom`/`uTrib` come from the item's unit snapshot.
  - `qCom`/`qTrib` carry the real decimals.
  - Every `det` passes the SEFAZ product check.
  - The DANFE line prints the quantity with 3 decimals and the unit. Today it prints `toFixed(2)`.
- **E5. PDV weight entry:**
  - Adding a non-UN product opens a weight/quantity prompt.
  - The cart line shows the quantity with its unit and the price per unit.
  - The line total is rounded half-up to cents, on the server too.
- **E6. Scale labels (EAN-13 with prefix `2`):**
  - A per-tenant config.
  - A product field `scaleCode` (PLU, digits only).
  - The backend parses the label: one parser, used by a lookup endpoint and re-checked at checkout.
- **E7. Safe migration:**
  - `int → numeric(12,3) USING col::numeric`: every existing value is preserved exactly.
  - Every existing product gets `unit = 'UN'`.
  - The down migration refuses to run while fractional values exist.
- **E8. Display in the right unit** on the stock screens, product list, sales detail, receipt and
  reports.
- **E9. Low-stock rule:** `isLowStock` keeps the single threshold, now compared numerically. Making the
  threshold unit-aware is out of scope.
- **Module gating:** no new ModuleKey.
  - Product, unit and stock behaviour sits under `estoque`.
  - Weight entry and labels sit under `pdv`.
  - The NFC-e part sits under `nfce`.

### Out
- Reading the weight from a scale connected to the PC (serial/USB). This is etapa 2.
- Printing labels, and exporting the product/PLU table to the scale (Toledo MGV etc.).
- Units beyond UN/KG/L/M, and unit conversion such as buying in CX and selling in UN.
- A per-product or per-unit low-stock threshold.
- Sale cancellation or return in the PDV. No such flow exists today: `SaleStatus.CANCELLED` is only an
  enum. The decimal-exact restore requirement applies to the paths that exist: OS cancellation
  (`moveStock(..., 'in')`) and manual stock-in.
- Fixing the hardcoded NCM `99999999` and CFOP in the fiscal item snapshot. That belongs to the
  nfce-conforme-sefaz track.

## Scale-label format (research basis; validate against one real label before release)
- **Common layout:** the Brazilian scales (Toledo Prix, Filizola, Urano, Elgin) print an EAN-13 that
  starts with `2`. The layout is `2 | código (N digits) | filler (0..2 digits, ignored) | valor (5
  digits) | DV`, where DV is the EAN-13 check digit.
  - The value sits in positions 8–12.
  - The code sits in positions 2..(1+N), with N ∈ {4, 5, 6}.
- **Per-tenant config** (`scaleLabelConfig`; null means disabled):
  - `codeLength`: 4 | 5 | 6. Default 4.
  - `valueType`: `weight` | `price`. Default `price`: most Toledo installs in BR print the total price.
  - `valueDecimals`: default 3 for weight (kg) and 2 for price.
- **Weight label:** quantity = value / 10^3 kg. Line total = round2(quantity × current unitPrice).
- **Price label:** line total = value / 10^2, which is the printed price. Quantity = round3(total /
  current unitPrice).
- **Matching:** the code is compared numerically to `products.scaleCode`, so leading zeros are ignored,
  within the tenant. Only active, non-UN products can match.

## Acceptance criteria
### Product, unit, migration
1. Given the migration runs on a database with existing products, sales and movements, when it
   completes:
   - every quantity value is equal to its old integer;
   - every product has `unit = 'UN'`;
   - every existing sale, stock and report screen shows the same numbers as before.
2. Given a product form, when the user saves `unit = KG`, `price = 39,90` and `quantity = 12,5`, then
   the product stores 12.500 kg and the list shows "12,500 kg" and "R$ 39,90/kg".
3. Given `unit = UN`, when the quantity is 2,5 (form or API), then it is rejected with a 400 and the
   message "Quantidade deve ser inteira para produtos em UN".
4. Given any unit, when a quantity has more than 3 decimals (1,2345), then the API returns 400. The
   form only accepts 3 decimals.
5. Given a product with movements, when the user changes its unit between UN and a non-UN unit while
   stock is fractional, then it is rejected: "Zere ou ajuste o estoque para um valor inteiro antes de
   mudar para UN". UN → KG is always allowed.
6. Given `scaleCode = 123` already exists on another active product of the same tenant, when the user
   saves `0123`, then the API returns 409 "Código de balança já usado por <produto>". Another tenant may
   use the same code.
7. Given `scaleCode` on a product whose unit is UN, then it is rejected with 400 "Código de balança
   exige unidade KG, L ou M".

### Stock
8. Given a KG product with 12.500, when the user registers a stock-out of 0,350, then the stock is
   12.150 and the movement stores 0.350 exactly. There is no float drift: the arithmetic runs in SQL
   numeric, through parameters and not string-interpolated SQL.
9. Given a KG product with 0.200, when an out of 0,350 is attempted (stock, PDV or OS), then it is
   rejected with "Estoque insuficiente … Disponível: 0,200 kg, solicitado: 0,350 kg", and nothing
   changes.
10. Given a stock in/out of 0, a negative value or an empty value, then the API returns 400. Stock-in
    of UN still requires an integer of at least 1.
11. Given a concluded OS with part "cabo" of 2,5 m, when the OS is cancelled, then the stock grows by
    exactly 2.500. Completing it subtracts exactly 2.500.

### PDV: manual weight
12. Given a KG product, when the cashier clicks it in the grid or presses Enter on a name or SKU
    search, then the weight dialog opens with the field focused and empty. Confirming "0,350" adds a
    line "0,350 kg × R$ 39,90/kg" with total R$ 13,97 (13.965 rounded half-up).
13. Given the weight dialog, when the cashier enters 0, a negative value, an empty value, more than 3
    decimals, or more than the available stock, then the confirm button is disabled and an inline
    message explains why. Comma and dot are both accepted as the decimal separator.
14. Given a KG line in the cart, then the +/− buttons are hidden and the quantity is edited through the
    same dialog (click on the quantity). UN lines keep the current +/−, integer input and
    `parseInt` behaviour unchanged.
15. Given the same KG product added twice, then two separate lines are created. Two weighings are two
    packages.
16. Given a checkout with KG lines, then:
    - the server recomputes each subtotal as round2(quantity × price);
    - the existing `|requested − calculated| ≤ 0.01` check passes;
    - `sale_items` stores quantity, unit and subtotal;
    - the receipt and the sale detail show "0,350 kg".

### PDV: scale labels
17. Given the config `{codeLength: 4, valueType: price}` and product `scaleCode = 12` at R$ 39,90/kg,
    when the cashier scans `2001200013966` (DV valid, price R$ 13,96), then the line is added with
    total R$ 13,96 and quantity 0,350 kg, without opening the dialog.
18. Given `valueType: weight` and the same product, when the cashier scans a label encoding 00350
    (0,350 kg), then the line shows 0,350 kg and total R$ 13,97.
19. Given a 13-digit code that starts with `2` and has an invalid check digit, then nothing is added
    and a toast says "Etiqueta inválida (dígito verificador)". The search box is cleared and keeps
    focus.
20. Given a valid label whose code matches no active non-UN product, then the toast says "Produto de
    balança 0012 não encontrado" and nothing is added.
21. Given the scale-label config is disabled (null), then a code starting with `2` is treated as a
    normal barcode or search, as today.
22. Given a price label printed before a price change (label R$ 13,96, product now R$ 45,00/kg), then:
    - the line charges the printed R$ 13,96;
    - the quantity is derived from the current price: round3(13,96 / 45) = 0,310 kg;
    - stock is decremented by 0,310.

    For a weight label after a price change, the line uses the current system price.
23. Given a checkout item that carries a `scaleLabel`, then the server:
    - re-parses it with the tenant config;
    - checks that it maps to the same productId;
    - uses the label quantity and, for price labels, the label total as the subtotal;
    - returns 400 if the label is invalid or does not match.

    The client cannot inject an arbitrary price.
24. Given a label whose value is 00000, then it is rejected: "Etiqueta com peso/valor zero".

### NFC-e
25. Given a sale with a 0,350 kg line, then the XML `det` has `<uCom>KG</uCom><qCom>0.3500</qCom>`,
    `uTrib` and `qTrib` equal to them, and `vProd` equal to the line subtotal. UN lines keep `UN`.
26. For every `det`: |round2(qCom × vUnCom) − vProd| ≤ 0.01. When the line total comes from a price
    label and qCom × unitPrice does not hit vProd, the builder emits `vUnCom` and `vUnTrib` as
    vProd / qCom with up to 10 decimals (the layout allows 0–10). A unit test covers 13,96 / 0,350 at
    R$ 39,90.
27. Given fiscal documents issued before the migration, then reprocessing or a DANFE render still emits
    `UN`, from the snapshot default.

### Reports and dashboard
28. Given a mix of UN and KG items, then:
    - "itens vendidos" counts UN quantities plus 1 per non-UN line, so kg are never added to units;
    - the stock-movement report shows the quantity with its unit;
    - the revenue totals are unchanged.

## UI contract
All screens reuse the existing shadcn `Dialog`, `Form`/zod, `Input`, `Select`, `Badge`, `CurrencyInput`,
`states.tsx` and toast. Number formatting is pt-BR. A small shared `formatQuantity(q, unit)` in
`lib/stock.ts` renders "3" for UN and "0,350 kg", "1,500 L" or "2,500 m" for the other units.

- **Product form** (create and edit dialogs in `app/(dashboard)/products/page.tsx`):
  - **New fields:**
    - "Unidade" (`Select` UN/KG/L/M, default UN).
    - "Código de balança (PLU)", optional, digits only, at most 6. It shows only when the unit is not
      UN.
  - **Labels follow the unit:** "Quantidade" becomes "Estoque (kg)", "Preço" becomes "Preço por kg".
  - **States:**
    - empty: the defaults;
    - filled;
    - validation errors inline with `FormMessage`: integer for UN, at most 3 decimals, PLU not numeric;
    - server 409 on a duplicate PLU, shown on the PLU field;
    - saving: the button is disabled.
  - **Quantity input:** a text input that accepts a comma. The current `parseInt` is replaced by a
    3-decimal parse.
- **Product list:**
  - The stock column uses `formatQuantity`.
  - The price shows "/kg" for non-UN products.
  - A small "Balança 0012" badge appears when a PLU is set.
  - The low-stock badge logic does not change.
- **Stock table and movement dialog:**
  - The quantity is shown with its unit, replacing the fixed "un.".
  - The input accepts 3 decimals for non-UN products and keeps the integer ≥ 1 rule for UN.
  - The error text uses the unit.
  - "Saída" is disabled at 0, as today.
- **PDV weight dialog** (new, `components/pos/weight-dialog.tsx`):
  - **Contents:**
    - the product name and "R$ 39,90/kg";
    - an input "Peso (kg)" or "Quantidade (L/m)", focused on open;
    - a live line total;
    - Confirm (Enter) and Cancel (Esc).
  - **States:**
    - empty: confirm disabled;
    - valid: the total is shown;
    - invalid (0, negative, more than 3 decimals): inline error, confirm disabled;
    - over stock: "Disponível: 0,200 kg", confirm disabled.
  - **Focus:** on close, focus returns to the search bar.
- **PDV cart line** (`cart-item.tsx`):
  - UN lines stay unchanged.
  - Non-UN lines show "0,350 kg × R$ 39,90/kg" and the subtotal, with no +/−. A click on the quantity
    reopens the weight dialog, prefilled. The trash icon stays.
  - The cart header count follows AC 28.
- **PDV search bar:**
  - On Enter with a 13-digit value that starts with `2`, while the config is enabled, it calls the
    label lookup.
  - **States:** success (line added, input cleared); invalid DV, unknown PLU or zero value (error
    toast, input cleared, focus kept); network error (toast "Não foi possível ler a etiqueta").
  - Any other input keeps today's debounced search.
- **Scale-label settings** ("Etiqueta de balança" dialog, opened from a button in the Produtos page
  header; admin and manager only):
  - **Fields:**
    - "Ler etiquetas de balança" (on/off);
    - "Dígitos do código" (4/5/6);
    - "Valor na etiqueta" (Preço total / Peso);
    - a read-only preview of the layout, e.g. `2 CCCC 00 VVVVV D`;
    - a "Testar código" input that shows the parsed result or the error.
  - **States:** disabled (the default), enabled, saving, saved toast, and a load error with retry.

## Success signal
- A padaria/açougue pilot sells weighed items by label and by manual weight for a week.
- The stock in kg reconciles with a physical count.
- The NFC-e for those sales is authorized in homologação with no rejeição 629.
- The existing UN-only tenants see no change.

## Open questions (with recommendation)
1. **Units:** UN/KG/L/M, or also G, CX, PC?
   **Recommendation:** UN/KG/L/M only. G adds nothing because prices are per kg. CX and PC are UN for
   our purposes.
2. **Price label vs current price:** when they disagree, charge the label price or recompute?
   **Recommendation:** charge the printed price, which is what the customer sees, and derive the
   quantity from it. Weight labels always use the system price.
3. **Where does the scale-label config live?**
   **Recommendation:** a `scaleLabelConfig jsonb null` column on `tenants`, exposed by
   `GET/PUT /pos/scale-label-config` (admin and manager). A new settings table would be YAGNI.
4. **Parse labels on the client or the server?**
   **Recommendation:** the server only (`GET /products/scale-label/:code` plus a re-check at checkout).
   One parser, and the client cannot spoof prices.
5. **Same weighted product scanned twice:** merge the lines or keep them separate?
   **Recommendation:** keep them separate, one line per weighing.
6. **Defaults:** which config should a new tenant start with?
   **Recommendation:** disabled, with `codeLength` 4 and `valueType` price when switched on. Confirm
   against one real label from the pilot store before release.
7. **OS parts in KG/M:** allow fractions in this etapa?
   **Recommendation:** yes. The column is already numeric(12,3), so it is a one-rule change in
   `assertItems`.
8. **New ModuleKey?**
   **Recommendation:** no. Gate the feature with the existing `estoque`, `pdv` and `nfce` keys.

## Gate decision (2026-12-23, orchestrator acting as Stakeholder by delegation)
APPROVED. All 8 open-question recommendations accepted as written: units UN/KG/L/M; price label charges printed
price and derives quantity from current price; config in `tenants.scaleLabelConfig` via `GET/PUT /pos/scale-label-config`
(admin/manager), dialog from Produtos header; server-only parsing; one line per weighing; default off, when enabled
4-digit code + price value; OS parts accept decimals; no new ModuleKey. The SQL-interpolated stock arithmetic must be
parameterized as part of this work.

## Amendment (2026-12-23, orchestrator, after code review)
Non-UN (KG/L/M) products never block a PDV sale on insufficient stock (scale/label/manual weight): stock may go
negative and is shown as low stock. UN products keep today's insufficient-stock block. Manual weight dialog shows an
over-stock warning (not a disabled confirm) for non-UN. Stock-out (manual) and OS parts keep the block.
Scale labels: any filler digit ≠ 0 → "Etiqueta inválida" (prevents silent undercharge on mis-configured labels).
PLU must fit the configured codeLength (≤ 10^codeLength − 1) when a label config exists.

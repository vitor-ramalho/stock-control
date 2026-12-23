# Tech plan: Produtos fracionados / por peso, etapa 1   (← PRD: ./PRD.md)
Status: draft · 2026-12-23

## Approach
- **One migration, no data rewrite.** `ALTER COLUMN quantity TYPE numeric(12,3) USING quantity::numeric` on
  `products`, `sale_items`, `stock_movements` (products keeps `DEFAULT 0`). Add `products.unit varchar(2) NOT
  NULL DEFAULT 'UN' CHECK (unit IN ('UN','KG','L','M'))`, `products."scaleCode" integer NULL`, `sale_items.unit`
  and `fiscal_document_items.unit` `varchar(2) NOT NULL DEFAULT 'UN'` (the snapshot; AC27 falls out of the
  default), `tenants."scaleLabelConfig" jsonb NULL`, and a partial unique index
  `(tenantId, scaleCode) WHERE scaleCode IS NOT NULL AND isActive` as the backstop for AC6. `down()` first runs
  `SELECT 1 FROM <t> WHERE quantity <> trunc(quantity) LIMIT 1` on the 3 tables and throws if any row comes back.
- **Numbers, never strings.** The `numeric` transformer exists twice, as a copy-paste in
  `service-order-item.entity.ts` and `establishment-nfse-config.entity.ts`. Move it to
  `src/common/numeric.transformer.ts`, import it in those two, and use it on the 3 new numeric quantity
  columns. Without it, `product.quantity += q` turns into string concatenation.
- **Exact arithmetic in SQL, parameterized.** Every stock change becomes
  `UPDATE … SET quantity = quantity ∓ :qty … AND quantity >= :qty`, the pattern `service-orders.moveStock`
  already uses. This replaces the interpolated `` `quantity - ${q}` `` in `pos.service.checkout`,
  `stock.stockOut` and `stock.automaticOutput`, and the read-modify-write `product.quantity += quantity` in
  `stock.stockIn`. The gate decision requires it.
- **One shared quantity module, `src/common/quantity.ts` (pure, unit-tested):**
  - `ProductUnit` enum;
  - `round2` / `round3`;
  - `lineSubtotal(q, price)`: integer math, `Math.round(round(q·1000) · round(price·100) / 1000) / 100`, so
    13.965 rounds half-up to 13.97 with no float error;
  - `assertQuantity(unit, q)`, which throws 400 "Quantidade deve ser inteira para produtos em UN";
  - `formatQty(q, unit)` in pt-BR ("0,200 kg", "3"), for error messages;
  - `itemCount(items)` for AC28: UN adds its quantity, any other unit adds 1.

  The POS checkout, the NFC-e builder, reports and `pos.getStats` all use these. The frontend mirrors
  `lineSubtotal` and `formatQuantity` in `lib/stock.ts`: two repos, no shared package, and the server stays
  authoritative.
- **One label parser, server only:** `src/modules/products/scale-label.ts`, pure, holding two functions:
  - `parseScaleLabel(code, cfg)` returns `{scaleCode, value}` or throws `BadRequestException`. It checks 13
    digits, the leading `2`, the EAN-13 DV ("Etiqueta inválida (dígito verificador)") and a zero value
    ("Etiqueta com peso/valor zero"). The code is digits 2..1+N and the value is digits 8–12.
  - `resolveScaleLabel(parsed, product, cfg)` returns `{quantity, subtotal}`. A weight label gives q = v/1000
    and subtotal = `lineSubtotal`. A price label gives subtotal = v/100 and q = round3(subtotal / price);
    when that rounds to 0 it throws "Etiqueta com peso/valor zero".

  The lookup endpoint and the checkout re-check (AC23) both call it. The value decimals are derived from
  `valueType` (3 or 2) rather than stored. `shortcut:` drop the PRD's `valueDecimals` field, and add it if
  a pilot scale differs.
- **NFC-e det tolerance:** the builder computes the line with `uCom`/`uTrib` from `item.unit` and `qCom`/`qTrib`
  as `toFixed(4)`. When `lineSubtotal(q, unitPrice) !== grossTotal` (price labels), it emits `vUnCom`/`vUnTrib`
  as `grossTotal / q` to 10 decimals, trailing zeros trimmed. Otherwise it keeps `toFixed(4)`. Rule 629 then
  holds by construction (AC26).
- **Config:** `tenants.scaleLabelConfig = {codeLength: 4|5|6, valueType: 'price'|'weight'} | null`.
  `PosService` (PUT) and `ProductService` (lookup) each read it through `Repository<Tenant>`. There is no new
  module or table.
  - **PRD clarification:** `GET` is open to cashier too, because the PDV search bar needs to know whether
    labels are on. The config is not sensitive. Only `PUT` is admin/manager.
- **Cart lines get an id.** Today `store/pos-cart.ts` keys every line by `productId`. AC15 needs one line per
  weighing, so lines get `lineId` (`crypto.randomUUID()`). UN products keep merging into their existing line.
  The persisted store gets `version: 1` plus a `migrate` that fills `lineId = productId` and `unit = 'UN'`.
- **Rejected:**
  - Float columns.
  - Storing the scale code as a string: a numeric compare on an int column handles leading zeros for free.
  - A client-side parser: the client could spoof prices.
  - A settings table: YAGNI.

## API contract (both tracks build against this; backend owns it)
```ts
type ProductUnit = 'UN' | 'KG' | 'L' | 'M';
// Product (all product endpoints, sale/stock relations): quantity is a JSON number, ≤3 decimals; UN ⇒ integer
Product { …existing; quantity: number; unit: ProductUnit; scaleCode: number | null }
// POST /products, PATCH /products/:id   (admin/manager)
{ …existing; quantity?: number /*≥0, ≤3 dp*/; unit?: ProductUnit /*default UN*/; scaleCode?: number | null /*int 1..999999*/ }
//  400 "Quantidade deve ser inteira para produtos em UN" | ">3 decimais" (class-validator)
//  400 "Código de balança exige unidade KG, L ou M"
//  400 "Zere ou ajuste o estoque para um valor inteiro antes de mudar para UN"
//  409 "Código de balança já usado por <nome>"
// POST /stock/in, POST /stock/out   (admin/manager)
{ productId: string; quantity: number /*>0, ≤3 dp; UN ⇒ integer*/; origin?: string; reason?: string }
//  400 "Estoque insuficiente. Disponível: 0,200 kg, solicitado: 0,350 kg"
// GET /products/scale-label/:code   (any tenant user; estoque gate like /products/search; route before :id)
200 { product: Product; quantity: number; subtotal: number; valueType: 'price' | 'weight' }
//  400 "Leitura de etiqueta de balança desativada" | "Etiqueta inválida (dígito verificador)" | "Etiqueta com peso/valor zero"
//  404 "Produto de balança 0012 não encontrado"   (code left-padded to codeLength)
// GET /pos/scale-label-config   (admin/manager/cashier)  → 200 ScaleLabelConfig | null
// PUT /pos/scale-label-config   (admin/manager)  body ScaleLabelConfig | { disabled: true } → 200 ScaleLabelConfig | null
type ScaleLabelConfig = { codeLength: 4 | 5 | 6; valueType: 'price' | 'weight' };
// POST /pos/checkout   items[]:
{ productId: string; quantity: number /*>0, ≤3 dp*/; unitPrice: number; scaleLabel?: string /*13 digits*/ }
//  server: subtotal = label ? resolveScaleLabel(...).subtotal : lineSubtotal(q, product.price);
//  with scaleLabel the label's quantity is used (client quantity must match ±0.0005, else 400).
// Sale items (GET /pos/sales, /sales/:id, receipt): { …existing; quantity: number; unit: ProductUnit }
// StockMovement: quantity: number; product.unit present via the existing relation.
```

## Impact map
**Backend (`erp-backend/src`)**
- **New:** `common/numeric.transformer.ts`; `common/quantity.ts` + spec; `products/scale-label.ts` + spec;
  `migrations/1768650000000-WeighedProducts.ts`; `pos/dto/scale-label-config.dto.ts`.
- **Entities:** `product.entity.ts` (quantity numeric + transformer, `unit`, `scaleCode`); `sale-item.entity.ts`
  (quantity numeric + transformer, `unit`); `stock-movement.entity.ts` (quantity numeric + transformer);
  `fiscal-document-item.entity.ts` (`unit`); `tenant.entity.ts` (`scaleLabelConfig`);
  `service-order-item.entity.ts` + `establishment-nfse-config.entity.ts` import the shared transformer.
- **DTOs:** `create-product.dto.ts` (`@IsNumber({maxDecimalPlaces:3})`, `@IsEnum(ProductUnit)`, `scaleCode`
  `@IsInt @Min(1) @Max(999999)` nullable); `create-stock-in/out.dto.ts` (`@IsInt @Min(1)` →
  `@IsNumber({maxDecimalPlaces:3}) @IsPositive()`); `checkout.dto.ts` (`@Min(1)` → `@IsPositive` + 3 dp,
  `scaleLabel?` `@Matches(/^\d{13}$/)`); `add-sale-item.dto.ts` (same, no label).
- **`products/product.service.ts`:** unit/PLU rules in create/update (AC3, 5–7); `scaleLabelLookup`; delete the
  caller-less `updateQuantity`/`adjustQuantity`. Controller: `GET scale-label/:code` before `:id`. Module: add
  `Tenant` to forFeature.
- **`stock/stock.service.ts`:** parameterized SQL in `stockIn`/`stockOut`/`automaticOutput`, `assertQuantity`,
  `formatQty` in errors (AC8–10).
- **`pos/pos.service.ts`:** checkout gets the parameterized decrement, `lineSubtotal`, label re-check, `unit`
  snapshot, `round2` on runningSubtotal (AC16, 22, 23); `addItem` the same rules; `getStats` uses `itemCount`;
  config get/put. Controller: 2 config routes. Module: add `Tenant`.
- **`service-orders.service.ts`:** `assertItems` loads `{id, unit}` and calls `assertQuantity`, replacing
  `Number.isInteger` (AC11). `moveStock` is already parameterized; only its message uses `formatQty`.
- **Fiscal:** `fiscal-documents.service.ts` snapshots `unit: item.unit` (~l.302) and prints the DANFE line with
  3 decimals + unit (~l.637); `fiscal-xml-builder.service.ts` takes `uCom`/`uTrib` from the item + the vUnCom
  rule (AC25, 26).
- **`reports.service.ts`:** totalItems via `itemCount`; `round3` on totalIn/totalOut.
- **Specs to update:** stock, pos, product, fiscal-xml-builder and reports specs (mocks follow the
  queryBuilder path).

**Frontend (`erp-frontend`)**
- **`types/index.ts`:** `ProductUnit`, `Product.unit/scaleCode`, sale-item `unit`, `ProductFormData`,
  `ScaleLabelConfig`, `ScaleLabelLookup`.
- **`lib/stock.ts`:** `formatQuantity`, `parseQuantity(str, unit)` (comma or dot, ≤3 dp, integer for UN;
  number | error), `lineSubtotal`, `unitSuffix`. `isLowStock` unchanged (E9).
- **Hooks:** `use-products.ts` `useScaleLabelLookup`; `use-pos.ts` `scaleLabel?` on checkout items,
  `useScaleLabelConfig`, `useUpdateScaleLabelConfig`.
- **`app/(dashboard)/products/page.tsx`:** zod with unit/scaleCode/decimal quantity (replaces both `parseInt`,
  l.178 and l.333), unit-aware labels, 409 on the PLU field, list `formatQuantity` + "/kg" + "Balança 0012"
  badge, header button for the new `components/products/scale-label-settings-dialog.tsx` (toggle, digits,
  value type, layout preview, "Testar código" via the lookup).
- **Stock:** `stock-table.tsx` (fixed `un.`, l.74) and `stock-movement-dialog.tsx` (`un.` l.51/107/125/151,
  `parseInt` l.146) become unit-aware; `stock/page.tsx` only needs a check.
- **PDV:**
  - `store/pos-cart.ts`: `lineId`, `unit`, `scaleLabel?`, `addWeighedLine(product, q, subtotal, label?)`,
    actions keyed by `lineId`, `cartUnitCount` = AC28 rule, persist migrate.
  - New `components/pos/weight-dialog.tsx`. `cart-item.tsx`: a non-UN line reads "0,350 kg × R$ 39,90/kg" with
    no +/− and reopens the dialog on click; the UN `parseInt` (l.25) stays.
  - `cart-panel.tsx` + `product-grid.tsx`: in-cart quantity summed over lines; a click on non-UN opens the
    dialog.
  - `product-search-bar.tsx`: new `onSubmit(value)` on Enter. `pos/page.tsx`: a label (13 digits, leading `2`,
    config on) → lookup → toast, clear + focus; otherwise exactly one search result → add (non-UN opens the
    dialog).
  - `checkout-dialog.tsx` sends `scaleLabel`; `receipt-dialog.tsx` shows the unit.
- **Elsewhere:** `sale-items-list.tsx` and `reports/page.tsx` (l.258, `movement.product?.unit`) show the unit;
  `servicos/order-form.tsx` keeps the integer rule (l.85, 154) only for UN parts.
- **Data / contract:** see above; additive apart from the type widening. **Architecture:** `common/quantity.ts`
  is the single home for quantity and rounding rules; no new module.

## Test strategy
- **Unit (jest, `npm test`, rootDir `src`):**
  - `quantity.spec.ts`: `lineSubtotal(0.35, 39.90) = 13.97`, `(0.31, 45) = 13.95`, the .5 boundary;
    `assertQuantity` (UN 2.5 throws, KG 0.001 passes); `formatQty`; `itemCount`.
  - `scale-label.spec.ts`: `2001200013966` with 4/price → code 12, R$ 13,96, q 0.350; weight 00350; bad DV;
    00000; codeLength 5/6 offsets; not 13 digits / no leading 2; price change 13.96 / 45 → 0.310.
  - `fiscal-xml-builder.service.spec.ts`: KG det `<uCom>KG</uCom><qCom>0.3500</qCom>` with equal
    uTrib/qTrib; price-label line (13.96, 0.350, 39.90) → vUnCom 39.8857142857 and
    |round2(q·vUn) − vProd| ≤ 0.01; UN unchanged.
  - The existing stock, pos, product and reports specs are updated, never deleted.
- **E2E (`npm run test:e2e`, needs a migrated Postgres from `.env`, pattern of
  `test/service-orders.e2e-spec.ts`):** new `test/weighed-products.e2e-spec.ts` with its own tenants and
  cleanup. Covers product rules (AC2–7), stock in/out of 0.350 with exact DB values (AC8–10), checkout with a
  manual KG line, a price label, a weight label and a tampered label (AC16–18, 22–24), an OS part of 2.5 m
  through conclude and cancel (AC11), and config GET/PUT roles. AC1: `migration:run` → `revert` → `run` on a
  copy of dev data.
- **Frontend:** no test runner. `npx tsc --noEmit`, `npm run lint` and `npm run build` must be clean; QA drives
  AC12–15 and AC17–21 in a browser.

## Task breakdown
Contract above is frozen at T1 merge; T2–T4 (backend) ∥ T5–T8 (frontend), then T9.

| # | Task | Track | Size | Acceptance test |
|---|---|---|---|---|
| T1 | Migration + shared transformer + `common/quantity.ts` + entity columns (unit, scaleCode, snapshots, tenant config) | BE | sr | quantity.spec green; migrate/revert/run keeps values; down refuses on fractional (AC1, E7) |
| T2 | Product + stock + OS rules: DTOs, unit/PLU validation, parameterized stock SQL, `formatQty` errors, `assertItems` | BE | sr | e2e AC2–11 |
| T3 | Scale label: `scale-label.ts` + spec, `GET /products/scale-label/:code`, `GET/PUT /pos/scale-label-config`, checkout (`lineSubtotal`, unit snapshot, label re-check), addItem, `itemCount` in stats/reports | BE | sr | scale-label.spec; e2e AC16–18, 20, 22–24, 28 |
| T4 | NFC-e: snapshot unit, uCom/uTrib, vUnCom rule, DANFE 3 decimals + unit | BE | jr | builder spec AC25–27 |
| T5 | Types + `lib/stock.ts` helpers + products page (form, list, badge) + stock table/dialog + sale items/reports/OS form display | FE | jr | tsc/build; AC2–4, 6 (409 on field), E8 screens |
| T6 | Cart store `lineId`/unit/migrate + weight dialog + cart-item non-UN line + grid/Enter open dialog | FE | sr | AC12–15 in browser; UN flow unchanged |
| T7 | Label scan in search bar + checkout `scaleLabel` + receipt unit | FE | jr | AC17–21 in browser (against T3) |
| T8 | Scale-label settings dialog in Produtos header | FE | jr | dialog states; "Testar código" shows parse result/error |
| T9 | Verify: code review, QA against AC1–28, curate docs | — | orchestrator + qa | QA GO |

Order: T1 → (T2 ∥ T4) → T3. T5 ∥ T6 → T7 ∥ T8. Frontend builds against the contract and can mock until T3
lands. T9 runs last.

## Risks / rollout
- **Production data migration.** `ALTER TYPE` rewrites the 3 tables under an ACCESS EXCLUSIVE lock. This
  is fine at our size, but run it off-hours.
  - The `USING ::numeric` cast is lossless for int.
  - Take a backup (`pg_dump`) first.
  - The down migration is guarded.
- **Rounding drift** between client and server: the client mirrors `lineSubtotal` with the same integer
  formula. A mismatch shows up as the existing "total não confere" 400, never a silent wrong charge.
- **NFC-e rejeição 629:** vUnCom is derived from vProd/qCom, so 629 holds by construction. The remaining
  risk is the SEFAZ homologação run with a real certificate, which QA must report honestly if it cannot run.
- **Label layout varies by scale.** Validate against one real pilot label before enabling. The settings
  "Testar código" exists for that.
- **Integer math range:** `lineSubtotal` stays exact while q·1000 × price·100 < 2^53 (q < 1e6, price
  < R$ 90k). That is fine for retail.
- **Mixed-unit movement totals:** the report's `totalIn`/`totalOut` add kg and UN when no product filter is
  set. This is left as-is, rounded. `shortcut:` add per-unit totals if users ask.
- **Branching:** work goes on `feat/produtos-peso-etapa1`. Nothing is pushed to main; the stakeholder
  merges.

## Gate decision (2026-12-23, orchestrator)
APPROVED. `GET /pos/scale-label-config` open to cashier (non-sensitive, avoids a failed call per scan); PUT stays
admin/manager. Dropping `valueDecimals` (derived from valueType) and the movement-report mixed-unit total shortcut are
accepted. Execution: one `backend` agent runs T1→T2→T4→T3 sequentially; one `frontend` agent runs T5→T6→T7→T8 in
parallel against the contract above; T9 by orchestrator + qa.

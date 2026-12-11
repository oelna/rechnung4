# Invoice Studio

A desktop-first browser editor for invoices. The page is the layout; the invoice
data and tagged item-table columns are the source for amounts, XRechnung, and
signatures. Nothing is sent to a service by the app. No account, external font,
CDN, build step, or production npm install. The included sample data are fictional
and must not be used to send an invoice or payment.

## Run

From the repository folder:

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Open <http://localhost:4173/> in a recent desktop browser. Do not double-click
the HTML file: native modules need a web server. WebCrypto signing needs
localhost or HTTPS. Saved projects are local to the browser profile and URL
origin; use one consistent URL. This server is only for local use.

## Quick start

- New invoices use an hourly layout: edit the amount in the **Rates** table
  (initially €60/hour), then enter work descriptions and durations in **Items**.
  Both `2h 45m` and `2:45h` work, as do `45m` and decimal hours such as `2.75`.
  Net amounts, total time, VAT and the final total update automatically.
  In the Items inspector, **Billing** sets the shared rate or a formula such as
  `=Rates!C1`, and the VAT percentage (initially 19%). Select a row and choose
  **Row billing → Flat fee** to enter a fixed net amount instead of a duration.
  **+ Row** adds another hourly row before the automatic totals. Existing saved
  projects keep their layout; use **Projects → New invoice** for the new template.
- Select a page or layer in the left panels. Add a text, table, Girocode or
  signature frame from the tool strip. Drag the selected frame’s blue label to
  move it, or drag its bottom-right corner to resize it. The Properties panel
  accepts precise dimensions in mm. It also controls page formats and layer order.
  Millimeter steppers change values by 1 mm, or 10 mm while holding Shift.
  This also works with the input's up/down arrow keys; fractional values can
  still be entered directly.
  Frame coordinates are arranged as X/Y on the left and width/height on the
  right. Tab and Shift+Tab follow X → Y → width → height, skipping steppers.
  Drag a layer above or below another in **Layers** to change its stacking
  order. The top layer is in front; the bottom layer is behind.
- Set each frame's font in **Properties → Font**. Choose a web-safe preset or
  enter an installed font family, with optional fallbacks such as
  `"Avenir Next", sans-serif`. Fonts must be available on the viewing machine;
  native projects store the family name, not the font file.
- In a text frame, use the bold/italic controls on a selected section of text,
  or type `**bold**` and `*italic*`. Bind invoice fields with
  `{{number}}`, `{{seller.iban}}`, `{{buyer.name}}`, `{{net}}`,
  `{{vat}}` or `{{total}}`.
- Click a table cell and enter a value or a formula in Properties.
  Cell text also supports `{{number}}`, `{{buyer.name}}` and the other invoice
  shortcodes. Press **Shift+Enter** for a line break and **Enter** to save.
  Formula examples: `=SUM(B1:B3)`, `=B1*C1`, `=B1*(1-10%)`,
  `=Items!E1`, and `='Bank Details'!B2`. References track row and column IDs,
  not coordinates. Insertion moves their displayed addresses without changing
  the targets. Deleting a target yields `#REF!`. See [formulas](docs/formulas.md).
- Each frame's **Font** settings include **Size · pt** and **Line height**;
  line height accepts decimal multipliers such as `1.4` or `1.35`.
- Click a table header to edit **Column heading** in Properties, or focus the
  header and press Enter. Select a body cell to set that row's **Divider on top**,
  **Divider on bottom**, and **Line width · pt**. Adjacent row borders share an
  edge; the wider divider wins when both rows set one.
  **Space after · mm** adds bottom padding to every cell in the selected row,
  with or without a divider. Blank lines, including trailing empty lines, are
  preserved in table cells and text frames.
- To include a table in the actual invoice, select **Use rows as invoice items**,
  then choose its billing method. Hourly tables map Description, Duration and
  Net amount; quantity-based tables map Description, Quantity, Unit price and
  VAT % in the column inspector.
  Unit code defaults to C62 (one unit); optionally map a unit-code column.
  To reflect a discount in XML, calculate the effective unit price in the
  mapped column. Arbitrary layout text and other tables are not invoice lines.
- To reopen an exported project, choose **Projects → Import JSON** and select
  its `.invoice.json` file. PDF and XRechnung XML exports cannot be imported.
  **Projects** also creates, opens and deletes browser-saved invoices. Export
  native JSON backups regularly: clearing browser storage removes local projects. A duplicate
  import is opened as a new project rather than replacing the saved one.
- **Preview** in the top bar toggles a clean document view, hiding panels,
  frame outlines, selection handles, grid and margin guides. The highlighted
  button exits preview and restores the editor with its previous selection
  and grid setting. The top bar stays available for printing.
- **Print / PDF** hides editor chrome. The suggested PDF filename uses the
  invoice number and recipient name. Set browser print scale to 100%, disable
  headers and footers, and choose the matching paper size if required. The
  stylesheet requests per-page sizes. Browser/printer support for mixed media
  and borderless physical printing varies. Frames have fixed heights; a table
  does not automatically flow across pages. Always preview an invoice.
- For XRechnung, fill **Invoice data**, check the visual invoice against the
  structured data, and export XML separately from the visual PDF.
  See [XRechnung profile and validation](docs/xrechnung.md).
- For a Girocode, the default data are from the invoice. The inspector accepts
  literals or stable cross-table formulas. Verify the amount, recipient and
  IBAN in the payment app against the invoice before sending.
- Signing generates/imports Ed25519 keys and can export an encrypted backup.
  Private keys are only unlocked for the current tab and never included in
  project exports. Print the signature/public key by placing a signature
  frame. It authenticates a versioned subset of invoice data, not the PDF, XML,
  layout, or a signer’s identity. **This is not a certified TSE.**
  See [payment and signing](docs/payment-signing.md).

## Code map

- `index.html` / `studio.css`: semantic app shell and styles, including print.
- `src/ui.js`: controls and frame renderer registry.
- `src/model.js` / `src/storage.js`: versioned model, native import, local storage.
- `src/layout.js`: millimetres, moving, resizing, print page definitions.
- `src/formulas.js`: parser, stable references, evaluator (no JavaScript eval).
- `src/invoice.js` / `src/money.js`: convert mapped table rows into invoice data,
  decimal arithmetic shared by XML and the layout.
- `src/duration.js` / `src/billing.js`: duration parsing and the shared hourly,
  flat-fee and quantity-based line calculations.
- `src/xrechnung.js`, `src/girocode.js`, `src/signing.js`: export, payment QR,
  and cryptography, respectively. QR encoding is the single vendored runtime
  dependency, with its license intact.

Reference work: [rechnung3](https://github.com/oelna/rechnung3) for the table
editing approach; [XRechnung-Editor](https://github.com/oelna/XRechnung-Editor)
for exploring real UBL structure; [rechnung](https://github.com/oelna/rechnung)
for page grids, frame workflow, payment QR, and visible signature. This app is
a new repository, not a fork. Old project formats and XML import/editing are
not supported by this first build.

## Checks and boundaries

Run `npm test` (Node 22+). Optional Chromium smoke test: start the local server,
have Playwright installed where Node can resolve it, and run
`CHROMIUM=/path/to/chromium node tests/browser.cjs`. Add `STUDIO_NO_RANDOM_UUID=1`
to test startup and JSON importing without the secure-context UUID API.
Run `CHROMIUM=/path/to/chromium node tests/browser-hourly.cjs` for the hourly
template, rate and duration editing, flat fees, totals and saved projects.
For KoSIT use the steps in the XRechnung documentation. Do not assume tax/legal compliance beyond the
documented test profile: German domestic EUR invoices, 7/19% VAT and bank
transfer. No credit notes, reverse charge, VAT exemptions or foreign invoices
in this release.

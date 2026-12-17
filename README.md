# Invoice Studio

A desktop-first browser editor for invoices. Tables work like spreadsheets.
Enter values or formulas directly in any cell, including the totals.
Nothing is sent to a service by the app. No account, external font,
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

## GitHub Pages

Pushes to `main` run the [Pages workflow](.github/workflows/pages.yml).
You can also run it manually from Actions. In **Settings → Pages**, select
**GitHub Actions** as the publishing source.

The workflow stages the app, verifier and documentation in `_site` and
replaces `<!-- VERSION_PLACEHOLDER -->` in the staged `index.html`. The
seven-character version beside Settings links to the exact commit used
for that deployment. Local copies show `local` and need no build step.

## Quick start

- In the starter spreadsheet, edit the rate in **Rates** (initially €60/hour)
  and enter work descriptions and durations in **Items**. Both `2h 45m` and
  `2:45h` work, as do `45m` and decimal hours such as `2.75`.
  Click any amount to see and edit its formula. For a fixed price, leave
  the duration empty and replace the amount formula with a number. The
  subtotal, VAT and total are ordinary rows. To change VAT, edit both
  the label and the percentage in its formula.
- Select a work row and click **+ Row** to insert a row below it. The editor
  copies formulas that use the selected row, adjusts those references, and
  expands ranges ending immediately above a subtotal. Check the formulas
  after changing the table structure.
- Hover over or select a table to see the six-dot handles beside its rows.
  Drag a handle to the blue insertion line, or focus it and press **Alt+↑**
  or **Alt+↓**. Press **Esc** during a drag to cancel. Row styles and cell
  references move with the row. If a move separates cells in a formula
  range, the formula uses multiple ranges to keep the same inputs.
  XRechnung fields require continuous ranges, so the editor cancels moves
  that would split one.
- Drag a dialog by its header. Click the chevron or double-click the title
  to collapse it to a small bar and inspect the invoice. Scroll the canvas
  with the mouse wheel, trackpad or arrow keys. Expand the dialog to resume
  with the same draft and scroll position. With a header button focused,
  use Alt + arrow keys to move the dialog.
- Select a page or frame in the left panels. Add a text, table, Girocode or
  signature frame from the tool strip. Drag the selected frame’s blue label to
  move it, or drag its bottom-right corner to resize it. Hold **Shift** while
  moving or resizing a frame to lock the drag to the axis of the first
  movement. Release **Shift** to adjust both axes. **⌘Z** (or **Ctrl+Z**)
  undoes moves and resizes, including arrow-key and dimension edits. The last
  100 changes are available until you open a project or reload. The Properties panel
  accepts precise dimensions in mm. It also controls page formats and layer order.
  Frame coordinates are arranged as X/Y on the left and width/height on the
  right. Tab and Shift+Tab follow X → Y → width → height, skipping steppers.
  Drag a frame above or below another in **Page Items** to change its
  stacking order. The top item is in front.
- In **Properties** and **Settings**, click the arrows to the left of a
  number or press **↑** or **↓**. Each step moves to the next multiple
  in that direction. Hold **Shift** for ten times the step size. For
  example, **Shift+↑** changes line height from 1.19 to 1.2, then 1.3.
  You can type fractions directly in every field except the column count.

  | Field | Step | With Shift |
  | --- | ---: | ---: |
  | Measurements in millimeters | 1 mm | 10 mm |
  | Font size | 0.5 pt | 5 pt |
  | Line height | 0.01 | 0.1 |
  | Row divider width | 0.05 pt | 0.5 pt |
  | Column width weight and number of columns | 1 | 10 |

- **Shift-click** frames on one page or their names in **Page Items** to add
  or remove them from the selection. Drag any selected blue label or use
  the arrow keys to move them together. Click blank paper to clear the
  selection.
- Click **Pages**, **Page Items**, **Properties** or any section title
  within Properties to collapse or reopen it. The browser remembers
  these choices across projects. Row divider sections share one setting.
- Drag a numbered icon in **Pages** to reorder the document. The insertion
  line shows where the page will go. Page numbers update automatically.
  Press **⌘Z** or **Ctrl+Z** to undo. The icons wrap and scroll within
  a third of the window height.
- To move a frame or selection to another page, drag a page item or a blue
  frame label onto the destination icon in **Pages**. The frames keep
  their positions unless they need to shift to fit. For precise placement,
  drag a blue label directly onto another visible page and use the dashed
  outlines to position the frames. **Esc** cancels a drag. **⌘Z** or
  **Ctrl+Z** restores the original page, positions and layer order.
  A selection too large for the destination stays on its original page.
- Select a page icon and choose **Delete page** in Properties. Empty
  pages disappear immediately. Pages with frames require confirmation,
  and every document keeps at least one page.
- In **Properties**, align the selected frames to the edges or center of
  their combined bounds. With at least three frames, use **Distribute
  centers** to space their centers evenly along either axis. The first
  and last centers stay fixed. If a frame would fall outside the page,
  the editor leaves the layout unchanged. **⌘Z** or **Ctrl+Z** undoes
  the entire operation.
- The editor follows the system light or dark appearance. Edit the
  palettes, `--radius` and `--corner-shape` at the top of `studio.css`.
  The invoice keeps its own colors in both modes.
- Select a text frame and open **Properties → Appearance**. Use the color
  pickers or enter `#RRGGBB` values for the text and background. Clear the
  text to make a solid color block, or check **Transparent background** to
  remove the fill. **Padding · mm** adds equal space inside all four edges
  without resizing the frame. Frames start transparent with zero padding.
- Set the font for text, table and signature frames in **Properties → Font**. Choose a web-safe preset or
  enter an installed font family, with optional fallbacks such as
  `"Avenir Next", sans-serif`. Fonts must be available on the viewing machine;
  native projects store the family name, not the font file.
- In a text frame, use the bold/italic controls on a selected section of text,
  or type `**bold**` and `*italic*`. Bind invoice fields with
  `{{number}}`, `{{seller.iban}}` or `{{buyer.name}}`. Put `=Items!C9` in a
  text frame to show a cell, or use `Total {{=Items!C9}} EUR` within text.
  Format invoice dates with `=DATEFORMAT({{issueDate}}, "DD.MM.YYYY")`
  or use `DAY`, `MONTH` and `YEAR` to get individual numbers.
- Use `Page {{pages.current}} of {{pages.total}}` in a text frame or table
  cell. Page numbers start at 1 and follow the page containing the frame.
- Click a text frame or table cell to focus its editor in Properties. Press
  **Esc** to leave the editor and use the arrow keys to move the frame.
  While typing, **⌘Z** or **Ctrl+Z** undoes text edits.
- Hover over a cell to see its address and value. Clicking a cell selects
  its contents in Properties so you can type a replacement. **Tab** saves
  and advances across each row. **Shift+Tab** goes back. At the ends of the
  table, Tab navigation continues through the other controls.
  Cell text also supports `{{number}}`, `{{buyer.name}}` and the other invoice
  shortcodes. Press **Shift+Enter** for a line break and **Enter** to save.
  Formula examples: `=SUM(B1:B3)`, `=B1*C1`, `=B1*(1-10%)`,
  `=Items!E1`, and `='Bank Details'!B2`. References track row and column IDs,
  not coordinates. Insertion moves their displayed addresses without changing
  the targets. Deleting a target yields `#REF!`. See [formulas](docs/formulas.md).
- The **Font** settings include **Size · pt** and **Line height**.
  Line height accepts decimal multipliers such as `1.4` or `1.35`.
- Click a table header to edit **Column heading** in Properties, or focus the
  header and press Enter. Select a body cell to set that row's **Divider on top**,
  **Divider on bottom**, and **Line width · pt**. Adjacent row borders share an
  edge; the wider divider wins when both rows set one.
  **Space after · mm** adds bottom padding to every cell in the selected row,
  with or without a divider. Blank lines, including trailing empty lines, are
  preserved in table cells and text frames.
- In **Projects**, click a project name to open it. **Created** and **Last
  modified** show local dates and times. A dash means the date is unknown.
- Click **Duplicate** on any row to open an independent, unsigned copy with
  the same layout, fonts, formulas, mappings and invoice data. The name
  ends in “copy” or “copy 2” for a second copy. Review the invoice number,
  dates and recipient before sending the new invoice.
- Export project JSON regularly to back up your work. The filename uses
  the project name. Clearing browser storage removes local projects.
  To reopen a backup, choose **Projects → Import JSON** and select its
  `.invoice.json` file. Importing an existing project opens a separate copy.
  PDF and XRechnung XML exports cannot be imported.
- **Export → InDesign IDML** downloads an editable document with one
  spread per page. Page sizes, frame positions and dimensions use the
  document measurements, independent of zoom. Text frames and native
  table cells contain the values shown in print, including any visible
  formula errors. Formulas and shortcodes become static text. Keep the
  project JSON for later calculations or changes in Invoice Studio.
  - The exporter maps fonts to Arial, Courier New or Times New Roman.
    It preserves text frame colors and padding, basic emphasis, alignment,
    column widths and row rules.
    Review line wrapping, table spacing and overset text in InDesign.
    The grid and margin guides are editor-only.
  - Girocodes become empty graphic frames at the original size and position.
    Replace the artwork before sending. Verified signatures become static
    text for the original data. Unavailable signatures leave empty frames.
    The export report identifies affected frames by page and name.
- Open **Settings** with the gear in the bottom-left corner. Grid spacing
  defaults to 5 mm and snapping for moves and resizes defaults to 1 mm.
  Both accept fractional millimeters and apply to all projects in this
  browser. Use **Grid** and **Snap** to toggle them independently.
- Set **Page margins** in **Settings** for all projects in this browser.
  The magenta guides default to 45 mm from the top and 25 mm from the
  bottom. Purple guides default to 20 mm from each side. **Grid** toggles
  the guides. They leave frame positions unchanged and appear only when
  the margins fit on the page.
- In **Settings → Columns**, set the number of equal-width columns and
  the gap between them in millimeters. The default is one column with
  a 5 mm gap for additional columns. Use zero for adjoining columns.
  Settings shows the calculated width on the current page. Each page
  uses its own width inside the margins. If the gaps take up all that
  space, only the outer margins appear. **Grid** toggles the guides.
- Scroll past either side of the page or below the last page to position
  the document in the canvas. Select a page in **Pages** to center it
  horizontally. The extra space only appears on screen.
- Press **W** outside a form field or click **Preview** in the top bar to
  enter or exit the clean document view. Preview hides the panels,
  frame outlines, selection handles, grid and margin guides. The highlighted
  button exits preview and restores the editor with its previous selection
  and grid setting. The top bar stays available for printing.
- **Export → Print** opens the browser print dialog directly. **Print / PDF**
  checks for clipped frames and missing verification blocks first.
  Both hide the editor controls. The tab title supplies the suggested PDF
  filename using the invoice number (or project name) and recipient.
  The browser controls the final name. Set browser print scale to 100%, disable
  headers and footers, and choose the matching paper size for accurate
  dimensions. Safari scales a page down if the printable area is smaller,
  keeping the footer on the same sheet. Browser/printer support for mixed media
  and borderless physical printing varies. Frames have fixed heights; a table
  does not automatically flow across pages. Always preview an invoice.
- **Invoice Data** marks XRechnung fields with a red dot when empty and a
  green dot when filled. Export validates the values. Use the address
  scheme dropdown to choose the electronic address type.
- Open **XRechnung** in the top bar to connect invoice items and totals
  to cells in any table. XML and signing share these references. Each
  group shows its item count, net amount and live field previews. Linked totals
  must agree with the calculated amounts. Use `{{vatRate}}%` to display a
  manually entered rate or `{{vatRate1}}%` for item group 1.
  See the [mapping guide](docs/xrechnung.md).
- In a Girocode, enter a literal amount or link the total with a formula
  such as `=Items!C9` in the sample or `=Items!C4` in a fresh invoice.
  Each field previews its resolved value beside the label. Focus a formula
  to highlight its cells and use Tab or Shift+Tab to move between fields.
  The code starts at the frame's top-left corner with a transparent background
  and no padding. Enable **White background and safe zone** in **Bank transfer QR**
  to include a white margin of four QR modules on each side inside the frame.
  Other blank fields use invoice data. Use shortcodes like `{{seller.iban}}`
  and `Invoice {{number}}`. The editor requires an IBAN and requires a BIC
  only for non-EEA IBANs. Verify the amount, recipient and IBAN in the
  payment app against the invoice before sending.
- Open **Signing** and expand **Load a saved key** or **Import or generate a key**.
  The unlocked key stays in this tab until you lock it or reload. Projects
  exclude private keys.
- **Signing → Payload template** shows the exact text to sign. Edits save
  automatically with the project. The compact default includes the invoice
  number, issue date, seller, buyer and `{{total}} {{currency}}`. The total
  follows all mapped XRechnung items including VAT. Use `{{invoicePayload}}`
  for the detailed format with line items and the seller’s IBAN.
- To keep an unlocked key across visits, expand **Save current key in this browser**
  and enter a note and password. **Export current key** lets you download an
  encrypted file or reveal the private PEM. See [key storage and recovery](docs/payment-signing.md).
- Click **Sign invoice** in that dialog or use a signature frame. Place
  `{{signature.proof}}` in a text frame to let recipients copy a complete
  verification block from the PDF into the [offline verifier](verify.html).
  New signature frames include the block by default. For older frames,
  enable **Include signed data for verification**. Resize to fit long payloads.
  The block contains readable invoice data. Share your public key separately.
  You can also use
  `{{signature.algo}}`, `{{signature.publicKey}}` and `{{signature.value}}`
  in your own layout. They appear only for a verified signature and remain
  available after locking the key. The signature covers only the previewed
  text. It does not certify the PDF, XML, layout or signer’s identity.
  **This is not a certified TSE.**
  See [payment and signing](docs/payment-signing.md).

## Code map

- `index.html` / `studio.css`: semantic app shell and styles, including print.
- `src/ui.js`: controls and frame renderer registry.
- `src/model.js` / `src/storage.js`: versioned model, native import, local storage.
- `src/layout.js`: millimetres, moving, resizing, print page definitions.
- `src/formulas.js`: parser, stable references, evaluator (no JavaScript eval).
- `src/spreadsheet.js`: starter formulas, row insertion, text references
  and conversion of older projects to editable spreadsheets.
- `src/duration.js`: duration parsing and display.
- `src/invoice.js` / `src/money.js`: structured export and decimal arithmetic.
- `src/idml.js` builds the IDML package on demand from project geometry
  and rendered print content. It runs locally with no additional dependencies.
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
Run `CHROMIUM=/path/to/chromium node tests/browser-signing.cjs` for key
transfer and signature shortcodes with disposable keys and a mock clipboard.
Run `CHROMIUM=/path/to/chromium node tests/browser-proof.cjs` with Poppler's
`pdftotext` on your PATH to check offline verification from an actual PDF.
Run `CHROMIUM=/path/to/chromium node tests/browser-mapping.cjs` to verify custom mappings across XML export and signing.
Run the browser checks in `tests/browser-invoice.cjs` and `tests/browser-keys.cjs`
for seller details, page fields and password-protected key storage and recovery.
Run `tests/browser-settings.cjs` to check canvas preferences and snapping.
Run `tests/browser-steppers.cjs` to check fractional input, step sizes,
keyboard navigation and the position of the controls.
Run `tests/browser-editing.cjs` to check editor focus, undo, cell navigation
and coordinate tooltips.
Run `tests/browser-rows.cjs` to check the preview shortcut, row handles,
dragging, keyboard moves and print visibility.
Run `tests/browser-selection.cjs` to check multi-selection, alignment,
distribution, group movement, undo and both editor themes.
Run `tests/browser-pages.cjs` to check panel preferences, page sorting, moving
frames across pages, preserved formulas, undo and page deletion.
Run `tests/browser-text-style.cjs` to check text colors, padding and empty
color blocks across reload, preview and print.
Run `tests/browser-payload.cjs` to check live previews, mapped totals,
project persistence, reset and signing.
Run `tests/browser-guides.cjs` to check grid, margin and frame alignment
in screenshots at every zoom level.
Run `tests/browser-projects.cjs` to check duplication, dates and project management.
Run `tests/browser-idml.cjs` with `unzip` and Poppler's `pdftotext` on your
PATH to compare line amounts and totals in downloaded IDML, PDF and XML.
Set `IDML_SAMPLE_DIR` to an existing directory to keep the test exports.
For a native check, open `mixed-pages.idml` in InDesign. Confirm A4 and A5
pages, edit the title and an Items cell, and check for overset text.
On page two, the empty graphic frame should measure 38 × 38 mm at
X 40 mm and Y 120 mm from the top left of the page.
Run `tests/browser-viewport.cjs` for canvas scrolling, zoom and print layout.
Run `tests/browser-print.cjs` with Poppler’s `pdftotext` to check PDF page
counts, paper dimensions and canvas position after printing or canceling.
In Safari, add seven blank pages to the A4 sample and preview it on both
A4 and US Letter paper. Expect eight sheets on each, with the invoice
footer on the first sheet. Cancel and check that the canvas stays in place.
Run `tests/browser-dialogs.cjs` with the same setup to check dragging,
collapsing and retaining drafts in nested dialogs.
For KoSIT use the steps in the XRechnung documentation. Do not assume tax/legal compliance beyond the
documented test profile: German domestic EUR invoices, 7/19% VAT and bank
transfer. No credit notes, reverse charge, VAT exemptions or foreign invoices
in this release.

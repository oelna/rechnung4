# Changelog

## 2026-12-17

- The browser tab now shows the invoice number and recipient so Save as
  PDF can suggest that name throughout printing. If the invoice number
  is blank, the project name takes its place.
- Safari now scales each invoice page down to fit a smaller printable
  area, keeping the footer on the same sheet and preserving intentional
  blank pages.
- Printing or saving a PDF in Safari now keeps the canvas at its previous
  position. A fractional page height no longer adds a blank sheet after
  each invoice page.
- Numeric fields in Properties and Settings now have matching arrows on
  the left and show units beside the value. Click an arrow or press ↑ or ↓
  to reach the next step. Shift uses a tenfold step and Tab skips the
  buttons. Typed fractions are preserved, including precise page sizes.
  The number of columns still requires a whole number.
- **Settings → Columns** divides the area inside the margins into equal
  columns with an adjustable gap in millimeters. The magenta and purple
  guides follow each page’s size and stay out of preview and print.
- Drag numbered icons in Pages to reorder pages. Page numbers update
  automatically, and Undo restores the previous order.
- Layers is now called Page Items. Click a panel or Properties section
  title to collapse or reopen it. Your browser remembers each choice.
- Tab titles highlight on hover and no longer show chevrons. Canvas page
  labels are dimmer and start at PAGE 1.

## 2026-12-16

- Click Pages, Layers or Properties to collapse or reopen its content.
  Numbered page icons wrap and scroll within a third of the window height.
- Drag a layer or a frame’s blue label onto a page icon to move it there.
  Drag a blue label directly onto another visible page to choose where it
  lands. Group moves preserve spacing and can be undone in one step.
- Empty pages now delete without confirmation. Pages with frames still
  ask first.
- Shift-click frames on the same page or in Layers to move them together
  and align their edges or centers in Properties. Select three or more to
  distribute their centers evenly. Undo restores the whole selection.
- Pages, Layers and Properties now have shorter, tab-style headers. The
  editor follows system light and dark mode, with shared palette and
  corner settings in `studio.css`. Invoice colors stay the same.
- Press **W** outside a text field to enter or exit preview.
- Drag the six dots beside a table row to reorder it. Formulas, formatting
  and references follow the row. The editor cancels moves that would
  split an XRechnung range.

## 2026-12-15

- GitHub Pages now builds with Actions. The status bar beside Settings
  links to the deployed commit. Local copies show `local`.
- **Signing → Payload template** now saves an editable template with each
  project. Preview the exact signed text or reset to the compact five-line
  default. New signature frames are 8 mm high. Previously signed projects
  keep their detailed payloads.
- Use `{{total}}` for the VAT-inclusive amount due across all XRechnung
  item groups in templates, text frames, cells and Girocode fields.
- Open **XRechnung Settings** from the new **XRechnung** button between
  **Invoice Data** and **Signing**. **Export → Print** opens the browser
  print dialog directly. You can scroll the invoice behind the collapsed
  settings panel.
- Use `{{vatRate}}%` to display a shared manual VAT rate in text frames
  and cells, or `{{vatRate1}}`, `{{vatRate2}}` and so on for individual
  item groups. Formulas can use the same shortcodes.
- Hold **Shift** while resizing to change only width or height. **⌘Z** or
  **Ctrl+Z** undoes frame moves and resizes.
- Clicking a text frame or cell now focuses its editor. **Tab** and
  **Shift+Tab** save and move between cells. Hover over a cell to see
  its address and value.
- Added text and background colors and millimeter padding in **Properties →
  Appearance** for text frames. Pick a color or paste a hex value. Empty
  frames keep their fill in preview, print/PDF and InDesign IDML.
- Aligned the grid, page margins and frame outlines at every canvas zoom
  level. Matching millimeter positions now share the same guide line.
- Adjusted multi-page IDML exports to prevent a blank page before the
  first invoice page when opening the document in InDesign.
- Fixed the IDML export naming conflict that caused InDesign to reject
  `Spread_u1`. Re-export older files to get the corrected component names.
- Hold **Shift** while dragging a frame to lock movement to its initial
  horizontal or vertical direction. Release **Shift** to move freely.
- Added **Export → InDesign IDML** with editable text, native tables and
  resolved cell values. The export report flags empty Girocode frames
  and explains font and signature handling. Clicking outside **Export**
  now closes the menu.
- **Projects** now lists creation and last modification dates. **Duplicate**
  opens an unsigned copy with the original layout, fonts, formulas and invoice
  data. The project name gains a “copy” suffix, which also appears in the
  exported JSON filename. **Delete** is now red and still asks for confirmation.
- Added four page margins to **Settings**. The defaults are 45 mm at the top,
  25 mm at the bottom and 20 mm on each side. The **Grid** toggle shows
  magenta horizontal guides and purple vertical guides on the canvas.
  Preview and printed PDFs stay free of guides.

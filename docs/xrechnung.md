# XRechnung export (first supported profile)

The exporter creates UBL 2.1 using the standard XRechnung 3.0 profile. It is
separate from page layout. Click **XRechnung** in the top bar to open
**XRechnung Settings**. Signing uses the same mapping as **Export → XRechnung XML**.

### Seller identification and electronic addresses

If you have no VAT ID or legal registration ID, enter the seller's tax
number and a seller identifier that the buyer recognizes, such as a
supplier number agreed with them. The exporter uses separate XML fields
for [tax registration](https://docs.peppol.eu/poacc/billing/3.0/rules/ubl-tc434/BR-S-02/)
and [supplier identification](https://docs.peppol.eu/poacc/billing/3.0/rules/ubl-tc434/BR-CO-26/).
The identifier is available in the layout as `{{seller.identifier}}`.

Both parties can use email (EM) or a 13-digit Global Location Number
(0088). The exporter checks the [GLN check digit](https://docs.peppol.eu/poacc/billing/3.0/rules/ubl-peppol/PEPPOL-COMMON-R040/).
The buyer can also use a Leitweg-ID (0204). Only email addresses fall
back to the contact email. Ask the buyer for their routing details.

### Mapping invoice data

1. Start with the existing links or select **Clear references**. Enter a
   table name and address, with or without a leading `=`. Put table names
   containing spaces in single quotes, as in `'Design work'!A2:A5`.
2. Map descriptions and net amounts to equal-length ranges. They may
   come from different tables. Each range covers one column or one row.
   Cells pair in order from top to bottom or left to right. A single cell
   maps one item. Put calculations in cells and link the results.
3. For hourly work, map durations and optionally a shared hourly rate or
   a range of rates. Blank durations allow flat fees. Without a rate link
   the exporter recognizes the multiplication in the starter formula.
   For quantity-based items, expand **Quantity, price and unit references**.
   Unit prices and codes can each be a shared cell or a range.
4. Set VAT to 7 or 19, reference a shared rate cell, or supply a rate per
   item. Leave it blank to read the multiplier in the linked VAT formula
   when it multiplies the linked subtotal. The fallback is 19%.
   A manually entered rate is available as `{{vatRate}}` in text frames,
   table cells and formulas. Use `VAT {{vatRate}}%` for a label and
   `=ROUND(C7 * {{vatRate}}%, 2)` for the VAT amount on a subtotal in C7.
   The shared shortcode is blank unless every group has the same manual
   rate. Use `{{vatRate1}}`, `{{vatRate2}}` and so on for specific groups
   in the order shown. Automatic and cell-linked rates leave these fields blank.
5. Optionally reference one cell each for subtotal, VAT and total due,
   for example `Summary!B1`, `Summary!B2` and `Summary!B3`. Each must agree
   with the calculated amount. Empty fields use the calculated totals.
6. Use **Add item group** for additional tables or disconnected ranges.
   By default each group's totals check just that group. Select **These
   totals cover all item groups** for a combined invoice summary. Check
   count and net amount in the group heading and the values beside the
   hourly rate and totals. Choose **Apply mapping**. Changes to the signed values
   require a new signature.

The project stores links in `exportSources` using table, row and column IDs.
They follow renames and include cells inserted between range endpoints.
After adding work outside a custom range, extend the range in the panel.
If you delete an endpoint, repair the reference before signing or exporting.
Unedited starter mappings continue to include all rows above the subtotal.

### Which amounts go into the XML?

The sample uses these addresses.

| Sample cells | Role in export | XML output |
| --- | --- | --- |
| `Items!A1:A6` and `Items!C1:C6` | Description and net amount per item | Line name and line `LineExtensionAmount` |
| `Items!C7` | Check the sum of the line amounts | `LineExtensionAmount` and `TaxExclusiveAmount` of 420.00 |
| `Items!C8` | Check VAT calculated per rate | Invoice `TaxAmount` of 79.80 |
| `Items!C9` | Check net plus VAT | `TaxInclusiveAmount` and `PayableAmount` of 499.80 |

Unlinked totals in other tables or text frames are outside these checks.
Compare the visible document with the preview before sending.

### Supported invoice data

Supported: standard invoices (code 380) from a German seller to a German
buyer, EUR, ordinary positive VAT rates of 7% and 19%, and SEPA credit
transfer to a German IBAN. Both parties need a structured address. Provide
invoice, actual delivery/service and due dates; buyer reference; seller
contact information; seller VAT ID, or seller tax ID together with a real
seller identifier or legal registration ID. Email is the default endpoint
scheme. The buyer can alternatively have a Leitweg-ID endpoint (0204).
Supported unit codes: C62 (unit, the default), HUR, DAY, XPP, KGM, MTR, LTR,
E48, MON and MIN. Use dot decimals with up to four decimal places for
quantities and net unit prices. Net line amounts are rounded to cents;
then VAT is calculated and rounded for each rate group. No billing credits,
zero-rate or exempt VAT, reverse charge, cross-border invoices, structured
discounts or allowances, mixed currencies, attachments or additional payment
methods are represented. Do not model those cases as standard-rate invoices
to make the application export them.

The exporter reads the evaluated net cells. For the starter formula
`=ROUND(B1 * Rates!C1, 2)`, it preserves the duration in minutes (`MIN`)
and the hourly rate with `BaseQuantity` 60 when they reproduce the line
amount. Other amounts export as one unit (`C62`) at the evaluated price.
Existing quantity projects retain matching quantity and unit-price details.
The starter VAT formula `=ROUND(C7 * 19%, 2)` supplies the tax percentage.
A mismatch between the spreadsheet totals and the structured amounts
blocks XML and signing. Deleting the linked table, columns or summary
cells can prevent structured export. PDF and JSON remain independent.

The hourly representation uses the [UBL price base quantity](https://docs.peppol.eu/poacc/billing/3.0/syntax/ubl-invoice/cac-InvoiceLine/cac-Price/cbc-BaseQuantity/)
and the [line amount calculation](https://docs.peppol.eu/poacc/billing/3.0/rules/ubl-peppol/PEPPOL-EN16931-R120/).
The hourly path has unit and browser coverage; the KoSIT results below refer
to the existing fixtures, not a fresh validation of the hourly template.

`validateInvoice(invoice)` returns field-level diagnostics.
`buildXRechnung(invoice)` rejects inputs that fail those checks. Local
checks are not a replacement for the official validator, your client's
delivery rules, or reviewing whether an invoice contains the actual
required legal details. An exported XML is not digitally signed and does
not embed the PDF.

## Reproduce validation

The sample with two VAT rate groups and fractional amounts passed the
KoSIT Validator **1.6.3**, [XRechnung 3.0.2 configuration release
2026-08-31](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/v2026-08-31).
A variant using seller tax ID with a seller identifier and a buyer
Leitweg-ID endpoint also passed. Both reports returned schema Y,
Schematron Y, and ACCEPTABLE without warnings.

1. Run `node --test tests/xrechnung.test.js`.
2. From the repository directory, generate the sample:

   ```sh
   node --input-type=module -e '
     import fs from "node:fs";
     import { buildXRechnung } from "./src/xrechnung.js";
     const fixture = JSON.parse(fs.readFileSync("tests/fixtures/xrechnung-input.json"));
     process.stdout.write(buildXRechnung(fixture));
   ' > /tmp/invoice-studio-xrechnung.xml
   ```

3. Download the [validator](https://github.com/itplr-kosit/validator/releases/tag/v1.6.3)
   and the configuration above, unpack the configuration, then run:

   ```sh
   java -jar /absolute/path/to/validator-1.6.3-standalone.jar \
     -s /absolute/path/to/config/scenarios.xml \
     -r /absolute/path/to/config -o /tmp /tmp/invoice-studio-xrechnung.xml
   ```

Official references: [XRechnung](https://xeinkauf.de/xrechnung/),
[Peppol BIS Billing](https://docs.peppol.eu/poacc/billing/3.0/).

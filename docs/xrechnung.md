# XRechnung export (first supported profile)

The exporter creates UBL 2.1 using the standard XRechnung 3.0 profile. It is
separate from page layout. XML and signing use the template's original
description and net columns above the subtotal. These links follow the
table and column IDs through renames and insertions. New tables are free
to supply inputs through cell references. Reconcile the visible document
with the structured lines before sending. Keep the buyer reference and the
electronic routing address separate; obtain both from your buyer.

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

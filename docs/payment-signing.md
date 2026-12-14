# Payment QR and invoice signatures

## Girocode

`makeGirocode({ recipient, iban, amount, reference, bic, quietZone })` returns the EPC payload and a standalone SVG. Pass the resolved values and a EUR amount rounded to cents. Amount strings accept a decimal point or comma without thousands separators. Print the recipient, IBAN and payment reference in ordinary text as well.

The SVG defaults to black modules on a transparent background with no margin.
The code stays square and aligns with the frame's top-left corner. Leave clear
space around it in the layout, or select **Bank transfer QR → White background
and safe zone** (`quietZone: true`) to include a white background and a
four-module margin inside the frame. The setting is saved per frame and
applies in the editor, preview and print. Check the finished layout with your scanner.

- Uses EPC069-12 v3.1, payload version `002`, UTF-8, line feed, error correction M and maximum QR version 13. `reference` is the unstructured remittance text, not an ISO 11649 structured creditor reference.
- Checks IBAN length and checksum for supported SEPA IBAN countries and territories, and requires a BIC for non-EEA IBANs. It does not check the account, ownership or whether the bank supports the transfer or QR feature. There is no IBAN lookup and no data is sent to a service.
- QR encoding uses [Project Nayuki's MIT-licensed implementation](https://github.com/nayuki/QR-Code-generator/tree/9a217d443937f60cc56c1458c39a211d7f2d3af5/typescript-javascript), transpiled from TypeScript with Node's `module.stripTypeScriptTypes(source, { mode: 'transform' })` and an ES module export added. The license is in `vendor/qrcodegen.js`.
- [European Payments Council reference](https://www.europeanpaymentscouncil.eu/document-library/guidance-documents/quick-response-code-guidelines-enable-data-capture-initiation). An EPC-like sample with Unicode characters was rasterized with a four-module quiet zone and independently decoded with ZXing-C++; the bytes matched the generated UTF-8 payload. No banking app was tested.

## Ed25519 integrity stamp

The original invoice editor signed a string with ECDSA/SHA-384 and stored the user's private PEM unencrypted in localStorage. This version uses Web Crypto Ed25519 (not X25519, which is for key agreement). The regular unpadded base64url signature is 86 characters; the public key is 43. The stamp is **not a certified German fiscal TSE, KassenSichV compliance feature, qualified electronic signature, timestamp or certification**, and does not sign the rendered PDF, XML, or arbitrary page frames.

- Serve the app from HTTPS or localhost in a modern browser with Web Crypto Ed25519 support.
- Generate a key with `generateSigningKey()`, or import a compatible unencrypted Ed25519 PKCS#8 private PEM via `importSigningKey(pem)`. The old ECDSA key material is not compatible. Keep the unlocked CryptoKey pair in memory only; never put the PEM, live pair, or passphrase into the invoice model, console or project JSON.
- `encryptSigningKey(pair, passphrase)` encrypts the PKCS#8 private key with AES-256-GCM and a fresh random IV, deriving the wrapping key from a strong passphrase with PBKDF2-SHA-256 (600,000 iterations) and a fresh random salt. The envelope includes the public key as authenticated metadata. Store the encrypted backup separate from invoice JSON, and unlock it using `unlockSigningKey(backup, passphrase)`. Losing the passphrase means losing access to the backup. Encryption at rest does not protect an unlocked key against compromised scripts on the same origin.
- `signInvoice(invoice, pair)` creates a public versioned record. `verifyInvoice(invoice, record)` checks both the signature and the current invoice data. Re-sign if any signed input changes. The canonical payload is an ordered, versioned JSON array encoded in UTF-8; it binds invoice number, dates, currency, selected party/payment data, ordered item inputs, and any supplied line amounts and totals. It intentionally excludes layout and arbitrary cell content. For printed verification, preserve the signed payload with the record and display the full signature and public key without truncating them.
- Signature verification shows that the payload was signed by the key shown. The signed invoice does not independently establish who owns that key; a verifier needs a separately trusted public key.
- Hourly invoices use canonical payload v2, which also signs each line's price
  base quantity (60 minutes per hourly price). Invoices without a price base
  retain the original v1 payload, so existing quantity-based signatures remain
  compatible. The signature record and encrypted-key formats are unchanged.

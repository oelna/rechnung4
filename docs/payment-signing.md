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

### Saving and recovering keys

Keys stay in memory until you lock the key or reload the page. Saving
is optional and independent of invoice projects.

Open **Signing**. The panel expands **Load a saved key** if a saved
key is available. Otherwise it opens **Import or generate a key**.
With a key already unlocked, you can sign immediately.

- **Load a saved key** lets you choose by note and public key prefix.
  Enter the key's password and select **Unlock saved key**. Check the
  full public key before signing. **Download saved copy** downloads
  the selected key with its existing password, even while locked.
- **Import or generate a key** lets you generate an Ed25519 key, paste
  or import a private PEM, or restore an encrypted JSON file. To restore
  one, enter its password and choose **Import encrypted file**.
- **Save current key in this browser** appears when a key is unlocked.
  Enter a recognizable note and a unique password of at least 12
  characters. Confirm the password and choose **Save in browser**.
- **Export current key** creates a portable file from the unlocked key,
  including one you have never saved. Set a new file password and select
  **Export encrypted file**. This leaves any browser password unchanged.

Keep a backup separate from the browser and the password somewhere safe.
The note stays in the browser. **Lock key** removes the unlocked key from
this tab and leaves saved copies and existing signatures intact.

The browser stores the encrypted private key, the public key and a readable
note in local storage for this site and browser profile. Keep secrets out
of notes. Clearing site data or deleting a saved key removes that copy.
The app cannot recover a lost password. Only unlock keys in a trusted
copy of the editor. Scripts running on the site could access a key while
it is unlocked.

### Moving a key

Open **Signing** next to **XRechnung**. The unlocked key's public string uses
unpadded base64url. Under **Export current key**, select **Show private key** to reveal the unencrypted
Ed25519 PKCS#8 PEM. **Copy** includes both PEM headers. Paste it into the
**Import or generate a key** section of the other tab and select **Use pasted key**.
Compare the public keys to confirm that they match.

Anyone with the private PEM can sign with that key. Use **Export encrypted
file** for storage. Hiding the key, collapsing its section or closing the dialog removes the
revealed PEM from the panel. It does not clear a copy on your clipboard.
Replacing the active key requires confirmation
when a key is already unlocked. Canceling or importing an invalid key
leaves the existing pair in place.

### Choosing the signed text

Open **Signing → Payload template**. You can edit and preview the text
before unlocking a key. Each edit saves to this project. **Reset to default**
restores the compact template.

```text
{{number}}
{{issueDate}}
{{seller.name}}
{{buyer.name}}
{{total}} {{currency}}
```

`{{total}}` uses the same item groups, rounding, VAT and total checks as
XRechnung. For example, the sample ends with `499.80 EUR`. A fixed cell
address is unnecessary. To add other values, insert invoice shortcodes
such as `{{seller.iban}}`, use `Rate {{=Rates!C1}}` in a line, or put a
formula such as `=SUM(Items!C1:C6)` on its own line. References follow
rows and table names. Unknown fields, broken references and empty payloads
prevent signing. Signature output cannot be part of its own input.

**Only the previewed text is signed.** With the compact default, changing
line descriptions or the seller’s IBAN leaves the signature valid if the
five lines stay the same. Add any details that recipients should verify.
Use `{{invoicePayload}}` for the detailed JSON format with line items,
tax rates, totals and payment data. Previously signed projects open with
that template. Changing the resolved text requires a new signature.
Previously printed verification blocks remain independently verifiable.

### Using the signature in a layout

Choose **Sign invoice** in the dialog or in a signature frame. Text frames,
table cells and Girocode fields can display these public values.

| Shortcode | Value |
| --- | --- |
| `{{signature.algo}}` | `Ed25519` |
| `{{signature.publicKey}}` | Public key that verified this invoice |
| `{{signature.value}}` | Signature in unpadded base64url |
| `{{signature.payload}}` | Exact text signed by the invoice key |
| `{{signature.payloadCompressed}}` | Gzip-compressed signed bytes in unpadded base64url |
| `{{signature.proof}}` | Complete copyable block including the key, signature and compressed data |

These fields are blank until verification succeeds. Changes to signed
data hide them until the invoice matches again or is signed again. Locking
or replacing the active key leaves the existing invoice signature intact.
Use these fields for display outside the data being signed. There is no
private key shortcode.

### Preparing a PDF for verification

1. Sign the invoice. Under **Signing**, check **Signed payload**
   for any details you want to keep private. Compression provides no secrecy.
2. Add a signature frame or place `{{signature.proof}}` in a text frame.
   Existing signature frames keep their previous output until you enable
   **Include signed data for verification**. Resize the frame to fit the
   entire block, including the final period. Longer invoices can need more space.
3. Print to a PDF with selectable text. Open the saved file and test copying
   the block into [verify.html](../verify.html). You can download this
   standalone file from **Signing**. It works offline in a current
   browser with Web Crypto Ed25519 and gzip support.
4. Give recipients the verifier or a trusted location to obtain it. Publish
   the signing public key through an independent, trusted channel. Keep old
   public keys available when rotating keys.

Recipients paste one complete block into the verifier, enter the trusted
public key and select **Verify signature**. Without the independently known
key, a replacement key and signature could pass the mathematical check.
Compare the signed values with the visible invoice. Verify omitted payment
details separately, especially the IBAN. A valid block can be copied into
another PDF. The verifier never checks the PDF file itself.

Old PDFs containing only the key and signature still require the original
signed bytes. A saved project with a signature contains these in
`signature.payload`. Keep that project or the complete verification block.

### Reproducing the verification

IS1 is Invoice Studio's versioned text format. Its version is independent
of the template used to construct the signed text.

```text
IS1.Ed25519.<public key>.<signature>.<compressed payload>.
```

Remove whitespace introduced by copying from a PDF. Decode the three fields
as unpadded [base64url (RFC 4648 §5)](https://www.rfc-editor.org/rfc/rfc4648.html#section-5).
The key is 32 raw bytes and the signature is 64 bytes. Decompress the last
field using [gzip (RFC 1952)](https://www.rfc-editor.org/rfc/rfc1952.html).
Verify [Ed25519 (RFC 8032)](https://www.rfc-editor.org/rfc/rfc8032.html#section-5.1.7)
over the decompressed bytes exactly as recovered. No JSON parsing, trimming,
normalization or template expansion is needed. Gzip encoders can produce
different compressed bytes for the same text. Recompression is unnecessary.
Base64url lets binary data survive copying as text and adds about a third
to its size. For short messages the combination can increase the overall size.

For example, save only the copied block in `proof.txt` and run the following
as a Node.js 22+ module with the trusted public key in `TRUSTED_PUBLIC_KEY`.

```js
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {webcrypto} from 'node:crypto';

const block = readFileSync('proof.txt', 'utf8').replace(/[\s\u00ad\u200b]/g, '');
const match = /^IS1\.Ed25519\.([\w-]{43})\.([\w-]{86})\.([\w-]+)\.$/.exec(block);
if (!match || match[1] !== process.env.TRUSTED_PUBLIC_KEY) throw Error('Bad block or untrusted key');
const decode = s => Buffer.from(s, 'base64url');
const key = await webcrypto.subtle.importKey('raw', decode(match[1]), 'Ed25519', false, ['verify']);
const bytes = gunzipSync(decode(match[3]), {maxOutputLength: 8_000_000});
if (!await webcrypto.subtle.verify('Ed25519', key, decode(match[2]), bytes)) throw Error('Invalid signature');
console.log(bytes.toString('utf8'));
```

### Implementation

The original invoice editor signed a string with ECDSA/SHA-384 and stored the user's private PEM unencrypted in localStorage. This version uses Web Crypto Ed25519 (not X25519, which is for key agreement). The regular unpadded base64url signature is 86 characters; the public key is 43. The stamp is **not a certified German fiscal TSE, KassenSichV compliance feature, qualified electronic signature, timestamp or certification**, and does not sign the rendered PDF, XML, or arbitrary page frames.

- Serve the app from HTTPS or localhost in a modern browser with Web Crypto Ed25519 support.
- Generate a key with `generateSigningKey()`, or import a compatible unencrypted Ed25519 PKCS#8 private PEM via `importSigningKey(pem)`. The old ECDSA key material is not compatible. Keep the unlocked CryptoKey pair in memory only; never put the PEM, live pair, or passphrase into the invoice model, console or project JSON.
- `encryptSigningKey(pair, passphrase)` encrypts the PKCS#8 private key with AES-256-GCM and a fresh random IV, deriving the wrapping key from a strong passphrase with PBKDF2-SHA-256 (600,000 iterations) and a fresh random salt. The envelope includes the public key as authenticated metadata. Store the encrypted backup separate from invoice JSON, and unlock it using `unlockSigningKey(backup, passphrase)`. Losing the passphrase means losing access to the backup. Encryption at rest does not protect an unlocked key against compromised scripts on the same origin.
- `resolvePayload(project)` expands the project template. `signPayload(text, pair)`
  signs those UTF-8 bytes. The editor compares the current text with the stored
  payload and verifies the record using `verifySignatureRecord(record)`.
  The offline verifier checks the original bytes embedded in the PDF.
- `signInvoice(invoice, pair)` and `verifyInvoice(invoice, record)` retain
  the detailed, versioned JSON format used by `{{invoicePayload}}`.
- Signature verification shows that the payload was signed by the key shown. The signed invoice does not independently establish who owns that key; a verifier needs a separately trusted public key.
- Detailed hourly invoices use canonical payload v2, which also signs each line's price
  base quantity (60 minutes per hourly price). Invoices without a price base
  retain the original v1 payload, so existing quantity-based signatures remain
  compatible. The signature record and encrypted-key formats are unchanged.

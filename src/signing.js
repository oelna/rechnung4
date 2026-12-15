// An application-level integrity stamp. Not a German fiscal TSE or a qualified e-signature.
const algorithm = 'Ed25519';
const encoder = new TextEncoder();
const iterations = 600_000;

function subtle() {
  if (!globalThis.crypto?.subtle) throw new Error('Signing requires an HTTPS or localhost browser with Web Crypto.');
  return globalThis.crypto.subtle;
}

function encode(bytes) {
  const data = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < data.length; i += 32768)
    binary += String.fromCharCode(...data.subarray(i, i + 32768));
  return globalThis.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Transport the original signed bytes. Never rebuild them from the current template.
export async function printableSignature(record) {
  const stream = new Blob([encoder.encode(record.payload)]).stream().pipeThrough(new CompressionStream('gzip'));
  const payloadCompressed = encode(await new Response(stream).arrayBuffer());
  const proof = ['IS1', record.algorithm, record.publicKey, record.signature, payloadCompressed, ''].join('.');
  return { payloadCompressed, proof };
}

function decode(value, length) {
  if (typeof value !== 'string' || value.length > 2000 || !/^[A-Za-z0-9_-]+$/.test(value))
    throw new Error('Invalid base64url value.');
  const bytes = Uint8Array.from(globalThis.atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  if ((length !== undefined && bytes.length !== length) || encode(bytes) !== value) throw new Error('Invalid base64url value.');
  return bytes;
}

function text(value) {
  return String(value ?? '').normalize('NFC').trim();
}

function decimal(value, maxDecimals, label, optional = false) {
  if (optional && (value === undefined || value === null || value === '')) return null;
  let str;
  if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e12) {
    str = value.toFixed(maxDecimals);
    if (Math.abs(Number(str) - value) > 2 * Number.EPSILON * Math.max(1, Math.abs(value)))
      throw new Error(label + ' has too many decimal places.');
  } else {
    str = text(value).replace(',', '.');
  }
  if (!/^-?\d{1,12}(?:\.\d+)?$/.test(str)) throw new Error(label + ' must be a decimal number.');
  const [whole, fraction = ''] = str.replace(/^-/, '').split('.');
  const left = whole.replace(/^0+(?=\d)/, '');
  const right = fraction.replace(/0+$/, '');
  if (right.length > maxDecimals) throw new Error(label + ' has too many decimal places.');
  return (str.startsWith('-') && (left !== '0' || right) ? '-' : '') + left + (right ? '.' + right : '');
}

export function canonicalInvoicePayload(invoice) {
  if (!invoice || typeof invoice !== 'object') throw new Error('No invoice to sign.');
  const number = text(invoice.number);
  const issueDate = text(invoice.issueDate);
  const currency = text(invoice.currency ?? 'EUR').toUpperCase();
  const date = new Date(issueDate + 'T00:00:00.000Z');
  if (!number || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate) ||
    !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== issueDate || !/^[A-Z]{3}$/.test(currency))
    throw new Error('Signing needs an invoice number, an ISO issue date and a currency.');
  if (!Array.isArray(invoice.lines) || !invoice.lines.length) throw new Error('Signing needs at least one invoice line.');
  // Ordered arrays, decimal strings, and explicit format version make the signed UTF-8 bytes stable.
  const hasPriceBase=invoice.lines.some(line=>line.priceBaseQuantity!==undefined);
  const lines = invoice.lines.map((line, i) => [
    text(line.description),
    decimal(line.quantity, 8, 'Quantity on line ' + (i + 1)),
    text(line.unitCode),
    decimal(line.unitPrice, 8, 'Unit price on line ' + (i + 1)),
    decimal(line.taxRate, 4, 'Tax rate on line ' + (i + 1)),
    decimal(line.netAmount, 2, 'Net amount on line ' + (i + 1), true),
    decimal(line.taxAmount, 2, 'Tax amount on line ' + (i + 1), true),
    decimal(line.grossAmount, 2, 'Gross amount on line ' + (i + 1), true),
    ...(hasPriceBase?[decimal(line.priceBaseQuantity??1,8,'Price base quantity on line '+(i+1))]:[]),
  ]);
  const totals = ['net', 'tax', 'gross', 'due'].map(key => decimal(invoice.totals?.[key], 2, key + ' total', true));
  return JSON.stringify([
    hasPriceBase?'invoice-studio-signature-v2':'invoice-studio-signature-v1',
    number, issueDate, text(invoice.dueDate), currency,
    [text(invoice.seller?.name), text(invoice.seller?.vatId), text(invoice.seller?.taxId), text(invoice.seller?.iban).replace(/ /g, '').toUpperCase()],
    [text(invoice.buyer?.name), text(invoice.buyerReference)],
    lines, totals,
  ]);
}

export async function generateSigningKey() {
  const api = subtle();
  try {
    return await api.generateKey(algorithm, true, ['sign', 'verify']);
  } catch (error) {
    if (error?.name === 'NotSupportedError')
      throw new Error('This browser does not support Ed25519 signing. Try an up-to-date browser.', { cause: error });
    throw error;
  }
}

async function pairFromPrivate(privateKey) {
  const api = subtle();
  const { x } = await api.exportKey('jwk', privateKey);
  const publicKey = await api.importKey('raw', decode(x, 32), algorithm, true, ['verify']);
  return { privateKey, publicKey };
}

export async function importSigningKey(pem) {
  // Browsers remove line breaks when pasting PEM into a password input.
  const match = /^-----BEGIN PRIVATE KEY-----([A-Za-z0-9+/=\s]+)-----END PRIVATE KEY-----$/.exec(text(pem));
  if (!match) throw new Error('Import an Ed25519 private key in unencrypted PKCS#8 PEM format.');
  const bytes = Uint8Array.from(globalThis.atob(match[1].replace(/\s/g, '')), c => c.charCodeAt(0));
  try {
    const privateKey = await subtle().importKey('pkcs8', bytes, algorithm, true, ['sign']);
    return await pairFromPrivate(privateKey);
  } finally { bytes.fill(0); }
}

export async function privateSigningKey(pair) {
  const bytes = new Uint8Array(await subtle().exportKey('pkcs8', pair.privateKey));
  try {
    const body = globalThis.btoa(String.fromCharCode(...bytes)).match(/.{1,64}/g).join('\n');
    return '-----BEGIN PRIVATE KEY-----\n' + body + '\n-----END PRIVATE KEY-----';
  } finally { bytes.fill(0); }
}

export async function publicSigningKey(pair) {
  return encode(await subtle().exportKey('raw', pair.publicKey));
}

async function backupKey(passphrase, salt, usage) {
  if (typeof passphrase !== 'string' || passphrase.length < 12)
    throw new Error('Use an encryption passphrase of at least 12 characters.');
  const api = subtle();
  const material = await api.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return api.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material,
    { name: 'AES-GCM', length: 256 }, false, [usage]);
}

function additionalData(publicKey) {
  return encoder.encode('invoice-studio-key-backup-v1:' + publicKey);
}

export async function encryptSigningKey(pair, passphrase) {
  const api = subtle();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const publicKey = await publicSigningKey(pair);
  const key = await backupKey(passphrase, salt, 'encrypt');
  const bytes = new Uint8Array(await api.exportKey('pkcs8', pair.privateKey));
  try {
    const ciphertext = await api.encrypt({ name: 'AES-GCM', iv, additionalData: additionalData(publicKey) }, key, bytes);
    return { version: 1, algorithm, kdf: 'PBKDF2-SHA-256', iterations, cipher: 'AES-256-GCM', salt: encode(salt),
      iv: encode(iv), publicKey, ciphertext: encode(ciphertext) };
  } finally { bytes.fill(0); }
}

export async function unlockSigningKey(backup, passphrase) {
  if (!backup || backup.version !== 1 || backup.algorithm !== algorithm || backup.kdf !== 'PBKDF2-SHA-256' ||
    backup.iterations !== iterations || backup.cipher !== 'AES-256-GCM') throw new Error('Invalid or unsupported signing-key backup.');
  decode(backup.publicKey, 32);
  const api = subtle();
  const iv = decode(backup.iv, 12);
  const key = await backupKey(passphrase, decode(backup.salt, 16), 'decrypt');
  let bytes;
  try {
    bytes = new Uint8Array(await api.decrypt({ name: 'AES-GCM', iv, additionalData: additionalData(backup.publicKey) },
      key, decode(backup.ciphertext)));
    const privateKey = await api.importKey('pkcs8', bytes, algorithm, true, ['sign']);
    const pair = await pairFromPrivate(privateKey);
    if (await publicSigningKey(pair) !== backup.publicKey) throw new Error('Backup key did not match.');
    return pair;
  } catch (error) {
    throw new Error('Could not unlock signing key. Check your passphrase and backup.', { cause: error });
  } finally { bytes?.fill(0); }
}

export async function signPayload(payload, pair) {
	if (typeof payload !== 'string' || !payload.trim()) throw Error('The signing payload is empty.');
	const api = subtle();
	const bytes = encoder.encode(payload);
	const signature = await api.sign(algorithm, pair.privateKey, bytes);
	if (!await api.verify(algorithm, pair.publicKey, signature, bytes)) {
		throw new Error('Public and private signing keys do not match.');
	}
	return { version: 1, algorithm, payload, signature: encode(signature), publicKey: await publicSigningKey(pair) };
}

export async function signInvoice(invoice, pair) {
	return signPayload(canonicalInvoicePayload(invoice), pair);
}

export async function verifyInvoice(invoice, record) {
  try {
    return record?.payload === canonicalInvoicePayload(invoice) && await verifySignatureRecord(record);
  } catch { return false; }
}

export async function verifySignatureRecord(record) {
  try {
    if (record?.version !== 1 || record.algorithm !== algorithm || typeof record.payload !== 'string') return false;
    const api = subtle();
    const publicKey = await api.importKey('raw', decode(record.publicKey, 32), algorithm, false, ['verify']);
    return await api.verify(algorithm, publicKey, decode(record.signature, 64), encoder.encode(record.payload));
  } catch { return false; }
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { canonicalInvoicePayload, generateSigningKey, publicSigningKey, privateSigningKey, encryptSigningKey, unlockSigningKey,
  importSigningKey, signInvoice, verifyInvoice, verifySignatureRecord, printableSignature } from '../src/signing.js';

const invoice = { number: 'RE-2026-001', issueDate: '2026-12-06', currency: 'EUR',
  seller: { name: 'Beispiel GmbH', iban: 'DE71 1102 2033 0123 4567 89' },
  buyer: { name: 'Test Kunde' },
  lines: [{ description: 'Konzept', quantity: '2.0', unitCode: 'HUR', unitPrice: '50.00', taxRate: 19 }],
  totals: { net: 100, tax: 19, gross: 119, due: 119 } };

test('printable proof preserves signed bytes without the invoice template or private key', async () => {
  const record = await signInvoice({...invoice, buyer: {name: 'Müller & 李'}}, await generateSigningKey());
  const {proof, payloadCompressed} = await printableSignature(JSON.parse(JSON.stringify(record)));
  const [version, algorithm, publicKey, signature, encoded, end] = proof.split('.');
  assert.equal(version, 'IS1');
  assert.equal(end, '');
  assert.equal(encoded, payloadCompressed);
  const payload = gunzipSync(Buffer.from(encoded, 'base64url')).toString('utf8');
  assert.equal(payload, record.payload);
  assert.ok(await verifySignatureRecord({version:1, algorithm, publicKey, signature, payload}));
});

test('Ed25519 sign/verify detects amount changes and has compact public fields', async () => {
  const pair = await generateSigningKey();
  const record = await signInvoice(invoice, pair);
  assert.match(record.signature, /^[A-Za-z0-9_-]{86}$/);
  assert.match(record.publicKey, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await verifySignatureRecord(record), true);
  assert.equal(await verifyInvoice(invoice, record), true);
  const changed = structuredClone(invoice);
  changed.lines[0].unitPrice = 51;
  assert.equal(await verifyInvoice(changed, record), false);
  assert.equal(await verifyInvoice({ ...invoice, totals: { ...invoice.totals, due: 118 } }, record), false);
  assert.equal(await verifySignatureRecord({ ...record, payload: record.payload + ' ' }), false);
  assert.equal(await verifySignatureRecord({ ...record, publicKey: await publicSigningKey(await generateSigningKey()) }), false);
});

test('canonical invoice serialization is independent of decimal formatting', () => {
  const variant = structuredClone(invoice);
  variant.seller.iban = 'de71110220330123456789';
  variant.lines[0].quantity = 2;
  variant.lines[0].unitPrice = '050,0';
  assert.equal(canonicalInvoicePayload(invoice), canonicalInvoicePayload(variant));
  assert.throws(() => canonicalInvoicePayload({ ...invoice, issueDate: '2026-02-31' }), /issue date/);
  assert.throws(() => canonicalInvoicePayload({ ...invoice, totals: { due: 1.234 } }), /decimal/);
});

test('encrypted backup imports, rejects a bad passphrase or tampered metadata', async () => {
  const pair = await generateSigningKey();
  const password = 'a randomly generated test passphrase';
  const backup = await encryptSigningKey(pair, password);
  assert.notEqual((await encryptSigningKey(pair, password)).salt, backup.salt);
  assert.equal(backup.privateKey, undefined);
  const imported = await unlockSigningKey(JSON.parse(JSON.stringify(backup)), password);
  assert.equal(await publicSigningKey(imported), await publicSigningKey(pair));
  assert.equal(await verifyInvoice(invoice, await signInvoice(invoice, imported)), true);
  await assert.rejects(() => unlockSigningKey(backup, 'the wrong secret passphrase'), /Could not unlock/);
  const publicKey = await publicSigningKey(await generateSigningKey());
  await assert.rejects(() => unlockSigningKey({ ...backup, publicKey }, password), /Could not unlock/);
});

test('can import a compatible Ed25519 PKCS#8 PEM key', async () => {
  const pair = await generateSigningKey();
  const bytes = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const pem = '-----BEGIN PRIVATE KEY-----\n' + btoa(String.fromCharCode(...bytes)) + '\n-----END PRIVATE KEY-----\n';
  const imported = await importSigningKey(pem);
  assert.equal(await publicSigningKey(imported), await publicSigningKey(pair));
});

test('portable private PEM round-trips through multiline and single-line paste', async () => {
  const pair = await generateSigningKey();
  const original = await signInvoice(invoice, pair);
  const pem = await privateSigningKey(pair);
  assert.ok(pem.startsWith('-----BEGIN PRIVATE KEY-----\n'));
  for (const text of [pem, pem.replaceAll('\n', ''), pem.replaceAll('\n', '\r\n')]) {
    const restored = await importSigningKey(text);
    assert.equal(await publicSigningKey(restored), original.publicKey);
    assert.deepEqual(await signInvoice(invoice, restored), original);
  }
  await assert.rejects(() => importSigningKey(original.publicKey), /PKCS#8/);
  await assert.rejects(() => importSigningKey('-----BEGIN PRIVATE KEY-----AAAA-----END PRIVATE KEY-----'));
});

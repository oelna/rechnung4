import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalInvoicePayload, generateSigningKey, publicSigningKey, encryptSigningKey, unlockSigningKey,
  importSigningKey, signInvoice, verifyInvoice, verifySignatureRecord } from '../src/signing.js';

const invoice = { number: 'RE-2026-001', issueDate: '2026-12-06', currency: 'EUR',
  seller: { name: 'Beispiel GmbH', iban: 'DE71 1102 2033 0123 4567 89' },
  buyer: { name: 'Test Kunde' },
  lines: [{ description: 'Konzept', quantity: '2.0', unitCode: 'HUR', unitPrice: '50.00', taxRate: 19 }],
  totals: { net: 100, tax: 19, gross: 119, due: 119 } };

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

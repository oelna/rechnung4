import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildXRechnung, validateInvoice } from '../src/xrechnung.js';

const fresh = () => JSON.parse(readFileSync(new URL('./fixtures/xrechnung-input.json', import.meta.url), 'utf8'));

test('escapes XML, retains amounts to cents and groups VAT by rate', () => {
  const invo = fresh();
  assert.deepEqual(validateInvoice(invo), []);
  const xml = buildXRechnung(invo);
  assert.match(xml, /Satz &amp; Layout/);
  assert.match(xml, /Beispiel &amp; Design GmbH/);
  assert.match(xml, /<cbc:LineExtensionAmount currencyID="EUR">149\.99</);
  assert.match(xml, /<cbc:LineExtensionAmount currencyID="EUR">37\.04</);
  assert.match(xml, /<cbc:TaxAmount currencyID="EUR">31\.09</);
  assert.match(xml, /<cbc:PayableAmount currencyID="EUR">218\.12</);
  assert.equal((xml.match(/<cac:TaxSubtotal>/g) || []).length, 2);
});

test('rejects invalid IBAN, incomplete reference, bad date and unsupported tax', () => {
  const invo = fresh();
  invo.lines[0].taxRate = 0;
  invo.seller.iban = 'DE75512108001245126198';
  invo.buyerReference = '';
  invo.issueDate = '2026-02-29';
  const diagnostics = validateInvoice(invo).join('\n');
  for (const msg of ['tax rate','IBAN','Buyer reference','Issue date']) assert.match(diagnostics, new RegExp(msg));
  assert.throws(() => buildXRechnung(invo), /tax rate/);
});

test('rounds line values and VAT groups without binary decimal drift', () => {
  const invo = fresh();
  invo.lines = [
    {description:'A', quantity:1, unitPrice:'0.005', taxRate:19},
    {description:'B', quantity:1, unitPrice:'0.005', taxRate:19},
    {description:'C', quantity:1, unitPrice:'0.025', taxRate:19}
  ];
  const xml = buildXRechnung(invo);
  assert.match(xml, /<cbc:TaxExclusiveAmount currencyID="EUR">0\.05</);
  assert.match(xml, /<cbc:TaxAmount currencyID="EUR">0\.01</);
});

test('supports the separate buyer Leitweg-ID endpoint and seller tax ID', () => {
  const invo = fresh();
  invo.buyer.endpointScheme = '0204';
  invo.buyer.endpoint = invo.buyerReference;
  invo.seller.taxId = '123/456/78901';
  delete invo.seller.vatId;
  assert.match(validateInvoice(invo).join(' '), /seller legal registration ID/);
  invo.seller.identifier = 'SELLER-001';
  assert.match(buildXRechnung(invo), /<cbc:EndpointID schemeID="0204">04011000-12350-85</);
  assert.match(buildXRechnung(invo), /<cac:TaxScheme><cbc:ID>FC</);
});

test('rejects unsupported country, quantity, unit, missing delivery date and forbidden XML characters', () => {
  const invo = fresh();
  invo.currency = 'USD';
  invo.buyer.country = 'FR';
  invo.deliveryDate = '';
  invo.lines[0].quantity = '-2';
  invo.lines[0].unitCode = 'ZZZ';
  invo.lines[1].description = 'bad\u0001text';
  assert.equal(validateInvoice(invo).length, 6);
});

test('GLN endpoint check digits and scheme-specific email fallback', () => {
  const invo=fresh();
  invo.seller.endpointScheme='0088';
  invo.seller.endpoint='4000001000005';
  assert.match(buildXRechnung(invo),/schemeID="0088">4000001000005</);
  invo.seller.endpoint='4000001000006';
  assert.match(validateInvoice(invo).join(' '),/Global Location Number/);
  invo.seller.endpoint='';
  assert.match(validateInvoice(invo).join(' '),/Global Location Number/);
  invo.seller.endpointScheme='EM';
  assert.deepEqual(validateInvoice(invo),[]);
});

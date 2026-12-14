import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGirocode } from '../src/girocode.js';

const sample = { recipient: 'Franz Mustermänn', iban: 'DE71 1102 2033 0123 4567 89', amount: '12,30', reference: 'RE-001' };

test('Girocode uses EPC v2 UTF-8 field order and a transparent, unpadded SVG by default', () => {
  const { payload, svg } = makeGirocode(sample);
  assert.equal(payload, 'BCD\n002\n1\nSCT\n\nFranz Mustermänn\nDE71110220330123456789\nEUR12.30\n\n\nRE-001');
  const width = Number(/viewBox="0 0 (\d+)/.exec(svg)[1]);
  assert.ok(width >= 21 && width <= 69);
  assert.match(svg, /M0,0h1v1h-1z/);
  assert.ok(svg.includes('M' + (width-1) + ',0h1v1h-1z'));
  assert.ok(svg.includes('M0,' + (width-1) + 'h1v1h-1z'));
  assert.doesNotMatch(svg, /<rect|white/);
  assert.doesNotMatch(svg, /Franz/);
});

test('the optional white background adds four modules per side without changing payment data', () => {
  const plain = makeGirocode(sample);
  const padded = makeGirocode({...sample,quietZone:true});
  const width = svg => Number(/viewBox="0 0 (\d+)/.exec(svg)[1]);
  assert.equal(padded.payload,plain.payload);
  assert.equal(width(padded.svg),width(plain.svg)+8);
  assert.match(padded.svg, /<rect width="100%" height="100%" fill="white"\/>/);
  assert.match(padded.svg, /d="M4,4h1v1h-1z/);
});

test('Girocode rejects invalid checksums, unsupported amounts, and field injection', () => {
  assert.throws(() => makeGirocode({ ...sample, iban: 'DE72110220330123456789' }), /digits/);
  assert.throws(() => makeGirocode({ ...sample, amount: 0 }), /between/);
  assert.throws(() => makeGirocode({ ...sample, amount: 1.234 }), /rounded/);
  assert.throws(() => makeGirocode({ ...sample, amount: '12,3,4' }), /decimals/);
  assert.throws(() => makeGirocode({ ...sample, recipient: 'a\nb' }), /single line/);
  assert.throws(() => makeGirocode({ ...sample, reference: '💌'.repeat(100) }), /331/);
  assert.throws(() => makeGirocode({ ...sample, bic: '12345678' }), /BIC/);
});

test('non-EEA SEPA IBAN needs BIC and omits trailing separators', () => {
  const swiss = { ...sample, iban: 'CH9300762011623852957', reference: '', amount: 0.1 + 0.2 };
  assert.throws(() => makeGirocode(swiss), /BIC/);
  assert.equal(makeGirocode({ ...swiss, bic: 'POFICHBEXXX' }).payload,
    'BCD\n002\n1\nSCT\nPOFICHBEXXX\nFranz Mustermänn\nCH9300762011623852957\nEUR0.30');
});

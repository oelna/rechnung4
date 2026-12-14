import { qrcodegen } from '../vendor/qrcodegen.js';

// See EPC069-12 v3.1. BIC is required for non-EEA participants.
const eea = new Set('AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK'.split(' '));
const sepaIbanLengths = {
  AD:24, AL:28, AT:20, BE:16, BG:22, CH:21, CY:28, CZ:24, DE:22, DK:18,
  EE:20, ES:24, FI:18, FR:27, GB:22, GI:23, GR:27, HR:21, HU:28, IE:22,
  IS:26, IT:27, LI:21, LT:20, LU:20, LV:21, MC:27, MD:24, ME:22, MK:19,
  MT:31, NL:18, NO:15, PL:28, PT:25, RO:24, RS:22, SE:24, SI:19, SK:24,
  SM:27, VA:22,
};
const textEncoder = new TextEncoder();

function cleanField(value, label, maximum, mandatory = false) {
  const raw = String(value ?? '').normalize('NFC');
  if (/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(raw)) throw new Error(label + ' must be a single line of text.');
  const cleaned = raw.trim();
  if (mandatory && !cleaned || [...cleaned].length > maximum)
    throw new Error(label + ' must be ' + (mandatory ? '1–' : 'at most ') + maximum + ' characters.');
  return cleaned;
}

function checkIBAN(value) {
  const iban = String(value ?? '').replace(/ +/g, '').toUpperCase();
  const country = iban.slice(0, 2);
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(iban) || iban.length !== sepaIbanLengths[country])
    throw new Error('Enter a valid SEPA IBAN.');
  let rest = 0;
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    const code = char.charCodeAt(0);
    rest = code >= 65 ? (rest * 100 + code - 55) % 97 : (rest * 10 + code - 48) % 97;
  }
  if (rest !== 1) throw new Error('The IBAN check digits do not match.');
  return iban;
}

function normalizeAmount(input) {
  let parsed;
  if (typeof input === 'number') {
    parsed = input;
  } else {
    const value = String(input ?? '').trim();
    if (!/^\d{1,9}([.,]\d{1,2})?$/.test(value)) throw new Error('Enter a EUR amount with at most two decimals.');
    parsed = Number(value.replace(',', '.'));
  }
  const cents = Math.round(parsed * 100);
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 99999999999)
    throw new Error('EUR amount must be between 0.01 and 999999999.99.');
  if (Math.abs(parsed * 100 - cents) > Math.max(1e-8, Math.abs(cents) * 2 * Number.EPSILON))
    throw new Error('EUR amount must be rounded to cents.');
  return (cents / 100).toFixed(2);
}

export function makeGirocode({ recipient, iban: input, amount, reference = '', bic = '', quietZone = false }) {
  const owner = cleanField(recipient, 'Recipient', 70, true);
  const iban = checkIBAN(input);
  const bank = cleanField(bic, 'BIC', 11).toUpperCase();
  if (bank && !/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(bank))
    throw new Error('Enter an 8- or 11-character BIC.');
  if (!bank && !eea.has(iban.slice(0, 2))) throw new Error('A BIC is required for a non-EEA IBAN.');
  const memo = cleanField(reference, 'Payment reference', 140);
  // Positions for purpose, structured reference and unstructured reference are distinct.
  const fields = ['BCD', '002', '1', 'SCT', bank, owner, iban, 'EUR' + normalizeAmount(amount)];
  if (memo) fields.push('', '', memo);
  const payload = fields.join('\n');
  const bytes = textEncoder.encode(payload);
  if (bytes.length > 331) throw new Error('Payment data exceeds 331 UTF-8 bytes. Shorten the reference or recipient.');

  const { QrCode, QrSegment } = qrcodegen;
  const qr = QrCode.encodeSegments([QrSegment.makeBytes([...bytes])], QrCode.Ecc.MEDIUM, 1, 13, -1, false);
  const border = quietZone ? 4 : 0;
  const size = qr.size + border * 2;
  const path = [];
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) path.push('M' + (x + border) + ',' + (y + border) + 'h1v1h-1z');
    }
  }
  // SVG contains only constants and coordinates, never raw input.
  const background = quietZone ? '<rect width="100%" height="100%" fill="white"/>' : '';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size +
    '" shape-rendering="crispEdges">' + background + '<path fill="black" d="' + path.join('') + '"/></svg>';
  return { payload, svg };
}

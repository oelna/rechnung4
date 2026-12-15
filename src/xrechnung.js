import {calculateAmounts,centsString,fourDecimal} from './money.js';
// Intentionally constrained UBL 2.1 / XRechnung 3.0 profile. No DOM needed.
const CUSTOMIZATION = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
const PROFILE = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';
const clean = v => String(v ?? '').trim();
const xml = v => clean(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
const field = (tag, value, attr = '') => '<cbc:' + tag + attr + '>' + xml(value) + '</cbc:' + tag + '>';
const block = (tag, ...parts) => '<cac:' + tag + '>' + parts.join('') + '</cac:' + tag + '>';
const optional = (tag, value) => clean(value) ? field(tag, value) : '';
const UNIT_CODES = new Set(['C62','HUR','DAY','XPP','KGM','MTR','LTR','E48','MON','MIN']);
const decimal = fourDecimal;
const emailOK = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(v));
const ibanText = v => clean(v).replace(/\s/g, '').toUpperCase();
function ibanOK(value) {
  const iban = ibanText(value);
  if (!/^DE\d{20}$/.test(iban)) return false;
  const rearranged = (iban.slice(4) + iban.slice(0,4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
  return BigInt(rearranged) % 97n === 1n;
}
function dateOK(value) {
  const str = clean(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str) || str.startsWith('0000-')) return false;
  const date = new Date(str + 'T00:00:00Z');
  return !Number.isNaN(+date) && date.toISOString().slice(0,10) === str;
}
function endpoint(p) {
  const scheme = clean(p.endpointScheme) || 'EM';
  return [scheme, clean(p.endpoint) || (scheme === 'EM' ? clean(p.email) : '')];
}
function badXML(v) {
  return /[^\u0009\u000a\u000d\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(clean(v));
}

export function validateInvoice(invoice) {
  const i = invoice || {}, errors = [], req = (x, label) => {
    if (!clean(x)) errors.push(label + ' is required.');
    else if (badXML(x)) errors.push(label + ' contains characters not allowed in XML.');
  };
  if (clean(i.currency || 'EUR') !== 'EUR') errors.push('This exporter supports EUR only.');
  req(i.number, 'Invoice number');
  req(i.buyerReference, 'Buyer reference (Leitweg-ID if the recipient requires it)');
  if (!dateOK(i.issueDate)) errors.push('Issue date must be a valid YYYY-MM-DD date.');
  if (!dateOK(i.deliveryDate)) errors.push('Delivery or service date must be a valid YYYY-MM-DD date.');
  if (!dateOK(i.dueDate)) errors.push('Due date must be a valid YYYY-MM-DD date.');
  else if (dateOK(i.issueDate) && clean(i.dueDate) < clean(i.issueDate)) errors.push('Due date cannot precede issue date.');
  for (const [label, p] of [['Seller',i.seller || {}],['Buyer',i.buyer || {}]]) {
    for (const [key, name] of [['name','name'],['street','street'],['city','city'],['postcode','postal code'],['country','country']]) req(p[key], label + ' ' + name);
    if (clean(p.country) !== 'DE') errors.push(label + ' country must be DE in this export profile.');
    if (clean(p.postcode) && !/^\d{5}$/.test(clean(p.postcode))) errors.push(label + ' postal code must be five digits.');
    const [scheme, address] = endpoint(p);
    if (scheme === 'EM') {
      if (!emailOK(address)) errors.push(label + ' electronic address must be a valid email address (EM).');
    } else if (scheme === '0088') {
      if (!/^\d{13}$/.test(address) || [...address].reduce((sum,digit,i)=>sum+Number(digit)*(i%2?3:1),0)%10)
        errors.push(label + ' electronic address must be a valid 13-digit Global Location Number (0088).');
    } else if (scheme === '0204' && label === 'Buyer') {
      if (!/^[\dA-Z-]+-[0-9]{2}$/.test(address)) errors.push('Buyer electronic address must be a Leitweg-ID for scheme 0204.');
    } else errors.push(label + ' electronic address scheme is not supported by this export profile.');
    if (address && badXML(address)) errors.push(label + ' electronic address contains characters not allowed in XML.');
    if (clean(p.vatId) && !/^DE\d{9}$/.test(clean(p.vatId))) errors.push(label + ' VAT ID must be in DE123456789 format.');
  }
  const s = i.seller || {};
  if (!clean(s.vatId) && !clean(s.taxId)) errors.push('Seller VAT ID or tax registration number is required.');
	if (!clean(s.vatId) && !clean(s.registrationId) && !clean(s.identifier)) {
		errors.push('Without a VAT ID, enter a seller identifier (such as your supplier number with the buyer) or a seller legal registration ID in Invoice Data.');
	}
  if ([s.taxId,s.registrationId,s.identifier].some(badXML)) errors.push('Seller identifier contains characters not allowed in XML.');
  req(s.contactName, 'Seller contact name');
  if (clean(s.phone).replace(/\D/g,'').length < 3 || badXML(s.phone)) errors.push('Seller contact phone is required.');
  if (!emailOK(s.email) || badXML(s.email)) errors.push('Seller contact email must be valid.');
  if (!ibanOK(s.iban)) errors.push('Seller IBAN must be a valid German IBAN.');
  if (clean(s.bic) && !/^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(clean(s.bic).toUpperCase())) errors.push('Seller BIC must have 8 or 11 characters.');
  if (!Array.isArray(i.lines) || !i.lines.length) errors.push('At least one invoice line is required.');
  else i.lines.forEach((value, k) => {
    const l = value || {}, label = 'Line ' + (k+1);
    req(l.description, label + ' description');
    if (!decimal(l.quantity) || +l.quantity <= 0) errors.push(label + ' quantity must be positive with up to four decimal places.');
    if (!decimal(l.unitPrice) || +l.unitPrice < 0) errors.push(label + ' unit price must be non-negative with up to four decimal places.');
    if(l.priceBaseQuantity!==undefined&&(!decimal(l.priceBaseQuantity)||+l.priceBaseQuantity<=0))errors.push(label+' price base quantity must be positive with up to four decimal places.');
    if (![7,19].includes(Number(l.taxRate))) errors.push(label + ' tax rate must be 7% or 19% in this export profile.');
    if (l.unitCode && !UNIT_CODES.has(clean(l.unitCode))) errors.push(label + ' unit code is unsupported. Use one of ' + [...UNIT_CODES].join(', ') + '.');
  });
  return errors;
}

const amount = (tag, v) => field(tag,centsString(v),' currencyID="EUR"');

function party(p, seller) {
  const [scheme, address] = endpoint(p);
  const vat = p.vatId ? block('PartyTaxScheme',field('CompanyID',p.vatId),block('TaxScheme',field('ID','VAT'))) : '';
  const tax = seller && p.taxId ? block('PartyTaxScheme',field('CompanyID',p.taxId),block('TaxScheme',field('ID','FC'))) : '';
  const contact = seller ? block('Contact',field('Name',p.contactName),field('Telephone',p.phone),field('ElectronicMail',p.email)) : '';
  return block('Party',field('EndpointID',address,' schemeID="' + xml(scheme) + '"'),
    seller && clean(p.identifier) ? block('PartyIdentification',field('ID',p.identifier)) : '',
    block('PostalAddress',field('StreetName',p.street),field('CityName',p.city),field('PostalZone',p.postcode),
      block('Country',field('IdentificationCode',p.country))),
    vat,tax,block('PartyLegalEntity',field('RegistrationName',p.name),seller ? optional('CompanyID',p.registrationId) : ''),contact);
}

export function buildXRechnung(invoice) {
  const errors = validateInvoice(invoice);
  if (errors.length) throw new Error(errors.join('\n'));
  const {seller, buyer} = invoice;
  const amounts = calculateAmounts(invoice.lines);
  const {net,tax,gross} = amounts;
  const lines = invoice.lines.map((l,i) => {
    const rate = Number(l.taxRate);
    return block('InvoiceLine',field('ID',i+1),field('InvoicedQuantity',l.quantity,' unitCode="' + xml(l.unitCode || 'C62') + '"'),
      amount('LineExtensionAmount',amounts.lineAmounts[i]),block('Item',field('Name',l.description),
        block('ClassifiedTaxCategory',field('ID','S'),field('Percent',rate),block('TaxScheme',field('ID','VAT')))),
      block('Price',field('PriceAmount',l.unitPrice,' currencyID="EUR"'),
        l.priceBaseQuantity!==undefined?field('BaseQuantity',l.priceBaseQuantity,' unitCode="'+xml(l.unitCode||'C62')+'"'):''));
  });
  const groups = amounts.groups.map(({rate,taxable,tax:groupTax}) =>
    block('TaxSubtotal',amount('TaxableAmount',taxable),amount('TaxAmount',groupTax),
      block('TaxCategory',field('ID','S'),field('Percent',rate),block('TaxScheme',field('ID','VAT')))));
  const parts = [field('CustomizationID',CUSTOMIZATION),field('ProfileID',PROFILE),field('ID',invoice.number),
    field('IssueDate',invoice.issueDate),field('DueDate',invoice.dueDate),field('InvoiceTypeCode','380'),
    field('DocumentCurrencyCode','EUR'),field('BuyerReference',invoice.buyerReference),
    block('AccountingSupplierParty',party(seller,true)),block('AccountingCustomerParty',party(buyer,false)),
    block('Delivery',field('ActualDeliveryDate',invoice.deliveryDate)),
    block('PaymentMeans',field('PaymentMeansCode','58'),field('PaymentID',invoice.number),
      block('PayeeFinancialAccount',field('ID',ibanText(seller.iban)),
        clean(seller.bic) ? block('FinancialInstitutionBranch',optional('ID',clean(seller.bic).toUpperCase())) : '')),
    block('TaxTotal',amount('TaxAmount',tax),...groups),
    block('LegalMonetaryTotal',amount('LineExtensionAmount',net),amount('TaxExclusiveAmount',net),
      amount('TaxInclusiveAmount',gross),amount('PayableAmount',gross)),...lines];
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"' +
    ' xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"' +
    ' xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">\n  ' +
    parts.join('\n  ') + '\n</Invoice>\n';
}

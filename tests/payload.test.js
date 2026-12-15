import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, duplicateProject, makeTable, readProject, tableFrames, id } from '../src/model.js';
import { insertRow } from '../src/spreadsheet.js';
import { compileMapping } from '../src/mapping.js';
import { invoiceFromProject, invoiceTotals, mappedTotal } from '../src/invoice.js';
import { defaultTemplate, resolvePayload, setTemplate, templateText } from '../src/payload.js';
import { generateSigningKey, signInvoice, signPayload, verifySignatureRecord, printableSignature } from '../src/signing.js';
import { buildXRechnung } from '../src/xrechnung.js';

test('compact total follows inserted rows and additional mapped groups with different VAT rates', () => {
	const project = createProject(true);
	assert.equal(templateText(project), defaultTemplate);
	assert.equal(resolvePayload(project), 'INV-2026-001\n2026-12-06\nStudio Linden\nNordlicht Design\n499.80 EUR');
	const items = tableFrames(project)[1];
	const row = insertRow(items, 0, false, id());
	row.cells[items.columns[0].id].value = 'New work';
	row.cells[items.columns[1].id].value = '0h 30m';
	assert.equal(mappedTotal(project), '535.50');
	project.pages[0].frames.push(makeTable('Extra', 20, 20, 50, 20, ['Work', 'Net'], [['Book', 100]]));
	project.exportSources.push(compileMapping({
		description: 'Extra!A1',
		amount: 'Extra!B1',
		taxColumn: '7'
	}, tableFrames(project)));
	assert.equal(mappedTotal(project), '642.50');
	assert.equal(resolvePayload(project).split('\n').at(-1), '642.50 EUR');
	assert.match(buildXRechnung(invoiceFromProject(project)), /<cbc:PayableAmount currencyID="EUR">642.50</);
});

test('template cells follow row insertions, renaming, native JSON and duplication', () => {
	const project = createProject(true);
	setTemplate(project, '{{number}} | {{=Items!A1}}\n=Rates!C1\n{{=ROUND({{total}} * 2, 2)}}');
	const [rates, items] = tableFrames(project);
	rates.name = 'My hourly rate';
	insertRow(items, 0, true, id());
	const restored = readProject(JSON.stringify(project));
	assert.match(templateText(restored), /Items!A2/);
	assert.match(templateText(restored), /'My hourly rate'!C1/);
	const copy = duplicateProject(restored, [restored]);
	assert.equal(resolvePayload(copy), 'INV-2026-001 | Konzept Saison 2022/23\n60\n999.6');
	assert.equal(resolvePayload(restored), resolvePayload(copy));
});

test('invalid input cannot silently produce a signed payload', () => {
	const project = createProject(true);
	for (const text of ['  ', 'Value {{unknown}}', '{{signature.value}}', '{{=Items!Z100}}', '{{number']) {
		setTemplate(project, text);
		assert.throws(() => resolvePayload(project));
	}
	setTemplate(project, defaultTemplate);
	const items = tableFrames(project)[1];
	items.rows.at(-1).cells[items.columns[2].id] = { value: '100.00' };
	assert.throws(() => resolvePayload(project), /Check the total/);
});

test('old signed projects retain the detailed payload and proof while new signatures use fewer bytes', async () => {
	const project = createProject(true);
	const pair = await generateSigningKey();
	const invoice = invoiceFromProject(project);
	const { net, vat, total } = invoiceTotals(invoice);
	invoice.totals = { net, tax: vat, gross: total, due: total };
	project.signature = await signInvoice(invoice, pair);
	const legacy = readProject(JSON.stringify(project));
	assert.equal(templateText(legacy), '{{invoicePayload}}');
	assert.equal(resolvePayload(legacy), project.signature.payload);
	assert.ok(await verifySignatureRecord(legacy.signature));
	setTemplate(legacy, defaultTemplate);
	const compact = await signPayload(resolvePayload(legacy), pair);
	assert.ok(await verifySignatureRecord(compact));
	assert.ok((await printableSignature(compact)).proof.length < (await printableSignature(legacy.signature)).proof.length);
	assert.ok(await verifySignatureRecord(legacy.signature));
});

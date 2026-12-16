import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, makeTable, makeFrame, makeText, readProject, tableFrames } from '../src/model.js';
import { compileFormula, evaluateFormula, formatFormula } from '../src/formulas.js';
import { bindText, editableText } from '../src/spreadsheet.js';
import { compileMapping, mappingValues } from '../src/mapping.js';
import { invoiceFromProject, mappedTotal } from '../src/invoice.js';
import { setTemplate, resolvePayload, templateText } from '../src/payload.js';
import { moveRow } from '../src/rows.js';

test('moving an endpoint keeps subtotal ranges, line formulas, row styles and mapped amounts intact', () => {
	const project = createProject(true);
	const tables = tableFrames(project);
	const items = tables[1];
	const original = invoiceFromProject(project);
	const first = items.rows[0];
	first.spaceAfter = 2.5;
	const amount = items.columns[2].id;
	const formula = index => formatFormula(items.rows[index].cells[amount].formula, tables, items.id);
	moveRow(project, items, 0, 5);
	assert.equal(items.rows[5], first);
	assert.equal(items.rows[5].spaceAfter, 2.5);
	assert.equal(formula(5), '=ROUND(B6 * Rates!C1, 2)');
	assert.equal(formula(6), '=SUM(C1:C6)');
	assert.equal(mappedTotal(project), '499.80');
	assert.deepEqual(invoiceFromProject(project).lines, [...original.lines.slice(1), original.lines[0]]);
	moveRow(project, items, 5, 0);
	assert.deepEqual(invoiceFromProject(project), original);
});

test('ranges keep their original members across tables, text, inline cells, QR bindings and signing', () => {
	const project = createProject(true);
	const work = makeTable('Work', 20, 20, 100, 50, ['A', 'B'], [[1, 10], [2, 20], [3, 30], [4, 40]]);
	const summary = makeTable('Check', 20, 20, 100, 50, ['Total', 'Label'], [['', 'Value {{=SUM(Work!B1:B3)}}']]);
	const label = makeText('Text', '{{=Work!A1}} · {{=SUM(Work!B1:B3)}}');
	const qr = makeFrame('girocode', 'QR');
	project.pages[0].frames.push(work, summary, label, qr);
	const tables = tableFrames(project);
	const [total, inline] = Object.values(summary.rows[0].cells);
	total.formula = compileFormula('=ROUND(AVERAGE(Work!A1:B3), 2)', tables);
	bindText(inline, tables);
	bindText(label, tables);
	qr.bindings.amount = { ast: compileFormula('=SUM(Work!B3:B1)', tables) };
	setTemplate(project, '{{=Work!A1}} · {{=SUM(Work!B1:B3)}}');
	moveRow(project, work, 0, 3);
	assert.equal(evaluateFormula(total.formula, tables), 11);
	assert.equal(evaluateFormula(qr.bindings.amount.ast, tables), 60);
	assert.equal(editableText(label, tables), '{{=Work!A4}} · {{=SUM(Work!B1:B2, Work!B4:B4)}}');
	assert.equal(editableText(inline, tables), 'Value {{=SUM(Work!B1:B2, Work!B4:B4)}}');
	assert.equal(templateText(project), editableText(label, tables));
	assert.equal(resolvePayload(readProject(JSON.stringify(project))), '1 · 60');
});

test('explicit XRechnung ranges track moved rows and a split is rejected before any edits', () => {
	const project = createProject(true);
	const tables = tableFrames(project);
	const items = tables[1];
	const values = mappingValues(project.exportSources[0], tables);
	project.exportSources = [compileMapping(values, tables)];
	moveRow(project, items, 5, 0);
	assert.deepEqual(mappingValues(project.exportSources[0], tables), values);
	assert.equal(mappedTotal(project), '499.80');
	const snapshot = structuredClone(project);
	assert.throws(() => moveRow(project, items, 6, 2), /XRechnung/);
	assert.deepEqual(project, snapshot);
});

test('moving an automatic subtotal keeps its original items and leaves a reloadable project', () => {
	const project = createProject(true);
	const items = tableFrames(project)[1];
	moveRow(project, items, 6, 7);
	const reloaded = readProject(JSON.stringify(project));
	const mapping = mappingValues(reloaded.exportSources[0], tableFrames(reloaded));
	assert.equal(mapping.amount, 'Items!C1:C6');
	assert.equal(mapping.subtotal, 'Items!C8');
	assert.equal(mappedTotal(reloaded), '499.80');

	// Older automatic mappings can store VAT rates outside the current list.
	const legacy = createProject(true);
	legacy.exportSources[0].taxRate = 16;
	const snapshot = structuredClone(legacy);
	assert.throws(() => moveRow(legacy, tableFrames(legacy)[1], 6, 7), /VAT rate/);
	assert.deepEqual(legacy, snapshot);
});

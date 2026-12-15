import { compileFormula, evaluateFormula, invoiceField } from './formulas.js';
import { resolveInvoice } from './invoice.js';
import { tableFrames } from './model.js';
import { canonicalInvoicePayload } from './signing.js';
import { bindText, editableText } from './spreadsheet.js';

export const defaultTemplate = [
	'{{number}}',
	'{{issueDate}}',
	'{{seller.name}}',
	'{{buyer.name}}',
	'{{total}} {{currency}}'
].join('\n');

export function templateText(project) {
	const template = project.signingTemplate;
	if (!template) {
		// Previously signed projects used the detailed, versioned JSON format.
		return project.signature ? '{{invoicePayload}}' : defaultTemplate;
	}
	const tables = tableFrames(project);
	return template.text.split('\n').map(text =>
		editableText({ text, expressions: template.expressions }, tables)
	).join('\n');
}

export function setTemplate(project, text) {
	const tables = tableFrames(project);
	const template = { text };
	// Bind each line like a text frame so formulas follow rows and table renames.
	for (const line of text.split('\n')) {
		const binding = { text: line };
		bindText(binding, tables);
		if (binding.expressions) {
			template.expressions ??= {};
			Object.assign(template.expressions, binding.expressions);
		}
	}
	project.signingTemplate = template;
}

export function resolvePayload(project, { preview = false } = {}) {
	const { invoice, totals, fields } = resolveInvoice(project);
	const text = templateText(project);
	// Preserve the original invoice checks when signing. A draft can still
	// show a preview before the invoice number and line items are ready.
	let detailed;
	if (!preview || /\{\{\s*invoicePayload\s*\}\}/.test(text)) {
		detailed = canonicalInvoicePayload({
			...invoice,
			totals: { net: totals.net, tax: totals.vat, gross: totals.total, due: totals.total }
		});
	}
	fields.pages = { total: String(project.pages.length) };
	const tables = tableFrames(project);
	function formula(source) {
		const ast = compileFormula(source, tables);
		return String(evaluateFormula(ast, tables, fields));
	}
	function expand(line) {
		if (line.startsWith('=')) return formula(line);
		// Validate the template itself, never reinterpret text supplied by an invoice field.
		const tokens = /\{\{\s*([\w.]+|=(?:[^{}]|\{\{[^{}]+\}\})+)\s*\}\}|\{\{|\}\}/g;
		return line.replace(tokens, (token, key) => {
			if (!key) throw Error('Check the braces in the payload template.');
			if (key.startsWith('=')) return formula(key);
			if (key === 'invoicePayload') return detailed;
			const value = invoiceField(fields, key);
			if (value === undefined) throw Error('Unknown or unavailable signing field ' + token);
			return value;
		});
	}
	const payload = text.split('\n').map(expand).join('\n');
	if (!payload.trim()) throw Error('The signing payload is empty.');
	return payload;
}

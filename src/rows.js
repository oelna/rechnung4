import { sourceRefs, validSource } from './mapping.js';

// A single cell already follows its row ID. A range stores just its endpoints,
// so recover the original set of rows before changing the table order.
function rangeParts(range, table, oldIndex, ordered) {
	if (range.from.tableId !== table.id) return [range];
	const start = oldIndex.get(range.from.rowId);
	const end = oldIndex.get(range.to.rowId);
	if (start === undefined || end === undefined || start === end) return [range];

	const parts = [];
	let part;
	for (const row of ordered) {
		const index = oldIndex.get(row.id);
		if (index < Math.min(start, end) || index > Math.max(start, end)) {
			part = null;
			continue;
		}
		if (!part) {
			part = {
				type: 'range',
				from: { ...range.from, rowId: row.id },
				to: { ...range.to, rowId: row.id }
			};
			parts.push(part);
		}
		if (start < end) part.to.rowId = row.id;
		else part.from.rowId = row.id;
	}
	return parts;
}

function updateFormulas(project, parts) {
	const visited = new Set();
	function update(node) {
		if (!node || visited.has(node)) return;
		visited.add(node);
		if (node.type === 'binary') {
			update(node.left);
			update(node.right);
		} else if (node.type === 'unary') {
			update(node.operand);
		} else if (node.type === 'sum' || node.type === 'call') {
			// A move can split an aggregate range into separate arguments.
			node.args = node.args.flatMap(arg => {
				if (arg.type === 'range') return parts(arg);
				update(arg);
				return [arg];
			});
		}
	}

	function updateEntry(entry) {
		update(entry?.formula);
		update(entry?.ast);
		for (const expression of Object.values(entry?.expressions ?? {})) update(expression);
	}

	update(project.legacyAmount);
	updateEntry(project.signingTemplate);
	for (const page of project.pages) {
		for (const frame of page.frames) {
			updateEntry(frame);
			for (const binding of Object.values(frame.bindings ?? {})) updateEntry(binding);
			for (const row of frame.rows ?? []) {
				for (const cell of Object.values(row.cells)) updateEntry(cell);
			}
		}
	}
}

export function moveRow(project, table, from, to) {
	if (from === to || !table.rows[from] || !table.rows[to]) return;
	const oldIndex = new Map(table.rows.map((row, i) => [row.id, i]));
	const ordered = table.rows.slice();
	ordered.splice(to, 0, ...ordered.splice(from, 1));
	const parts = range => rangeParts(range, table, oldIndex, ordered);

	// Validate all mappings before touching the document. Each mapped field
	// must remain one continuous range so descriptions and amounts stay paired.
	const sources = (project.exportSources ?? []).map(source => {
		if (!source.refs) {
			// Starter mappings follow all rows before the subtotal automatically.
			const subtotal = oldIndex.get(source.subtotal);
			if (source.tableId !== table.id || subtotal === undefined || ordered[subtotal].id === source.subtotal) {
				return source;
			}
		}
		const refs = { ...sourceRefs(source, [table]) };
		for (const [key, ref] of Object.entries(refs)) {
			if (ref.type !== 'range') continue;
			const ranges = parts(ref);
			if (ranges.length > 1) {
				throw Error('Move cancelled. Keep rows in each XRechnung range together.');
			}
			refs[key] = ranges[0];
		}
		const mapped = { ...source, refs, fixedTax: source.fixedTax ?? false };
		if (!validSource(mapped)) {
			throw Error('Move cancelled. Check the item ranges and VAT rate in XRechnung Settings first.');
		}
		return mapped;
	});

	updateFormulas(project, parts);
	if (project.exportSources) project.exportSources = sources;
	table.rows = ordered;
}

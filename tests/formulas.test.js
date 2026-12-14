import test from 'node:test';
import assert from 'node:assert/strict';
import {compileFormula, formatFormula, evaluateCell, cellReferences} from '../src/formulas.js';

const makeTable = (id, name, grid) => ({
  id, type: 'table', name, columns: grid[0].map((_, i) => ({id: id + 'c' + i})),
  rows: grid.map((row, i) => ({id: id + 'r' + i, cells: Object.fromEntries(
    row.map((value, j) => [id + 'c' + j, {value}]),
  )})),
});
const setup = () => {
  const items = makeTable('i', "John's Items", [['3', '4.50', ''], ['2', '8,50', ''], ['', 'note', '']]);
  const totals = makeTable('t', 'Totals', [['10', ''], ['', '']]);
  return {items, totals, tables: [items, totals]};
};
const putFormula = (tables, table, x, y, input) => {
  const cell = {value: '', formula: compileFormula(input, tables, table.id)};
  table.rows[y].cells[table.columns[x].id] = cell;
  return cell.formula;
};

test('highlights follow distinct references in written order across edits and ranges', () => {
  const {items, totals, tables} = setup();
  putFormula(tables, totals, 1, 0, "=-A2% + SUM('John''s Items'!B2:A1, A1, A2) * A1");
  const refs = () => cellReferences(tables, totals, totals.rows[0], totals.columns[1]);
  assert.deepEqual(refs().map(r => r.label), ['A2', "'John''s Items'!B2:A1", 'A1']);
  items.name = 'Fees';
  items.rows.splice(1, 0, {id:'new', cells:{}});
  assert.deepEqual(refs()[1], {table:items, label:'Fees!B3:A1', left:0, right:1, top:0, bottom:2});
  items.rows.shift();
  assert.deepEqual(refs().map(r => r.label), ['A2', 'A1']);
});

test('sums ranges, cross-frame references, unary arithmetic and discounts', () => {
  const {items, totals, tables} = setup();
  putFormula(tables, items, 2, 0, '=A1*B1');
  putFormula(tables, items, 2, 1, '=A2*B2');
  putFormula(tables, totals, 1, 0, "=SUM('John''s Items'!C1:C3, A1) * (1 - 20%)");
  assert.equal(evaluateCell(tables, 't', 'tr0', 'tc1'), 32.4);
  putFormula(tables, totals, 1, 1, "=SUM('John''s Items'!B3:B1) + -(2 + 3)");
  assert.equal(evaluateCell(tables, 't', 'tr1', 'tc1'), 8);
});

test('direct references survive column and row insertion and table renames', () => {
  const {items, totals, tables} = setup();
  const formula = putFormula(tables, totals, 1, 0, "='John''s Items'!B2");
  items.name = 'Fees 2026';
  items.columns.unshift({id: 'insert-c'});
  items.rows.unshift({id: 'insert-r', cells: {}});
  assert.equal(formatFormula(formula, tables, 't'), "='Fees 2026'!C3");
  assert.equal(evaluateCell(tables, 't', 'tr0', 'tc1'), '8,50');
  items.columns.splice(2, 1);
  assert.throws(() => evaluateCell(tables, 't', 'tr0', 'tc1'), /^FormulaError: #REF!/);
  assert.equal(formatFormula(formula, tables, 't'), '=#REF!');
});

test('ranges have stable endpoints, expand on insertion inside, and error if an endpoint is removed', () => {
  const {items, totals, tables} = setup();
  putFormula(tables, totals, 1, 0, "=SUM('John''s Items'!B1:B2)");
  items.rows.splice(1, 0, {id: 'added', cells: {ic1: {value: 2}}});
  assert.equal(evaluateCell(tables, 't', 'tr0', 'tc1'), 15);
  items.rows.pop();
  assert.equal(evaluateCell(tables, 't', 'tr0', 'tc1'), 15);
  items.rows.shift();
  assert.throws(() => evaluateCell(tables, 't', 'tr0', 'tc1'), /#REF!/);
});

test('detects cycles across frames, division by zero and invalid text', () => {
  const {items, totals, tables} = setup();
  putFormula(tables, totals, 1, 0, "='John''s Items'!C1");
  putFormula(tables, items, 2, 0, '=Totals!B1');
  assert.throws(() => evaluateCell(tables, 't', 'tr0', 'tc1'), /#CYCLE!/);
  putFormula(tables, items, 2, 0, '=1/0');
  assert.throws(() => evaluateCell(tables, 't', 'tr0', 'tc1'), /#DIV\/0!/);
  putFormula(tables, items, 2, 0, '=B3*2');
  assert.throws(() => evaluateCell(tables, 't', 'tr0', 'tc1'), /#VALUE!/);
});

test('formatting preserves grouping and formulas cannot invoke arbitrary expressions', () => {
  const {totals, tables} = setup();
  for (const [original, result] of [
    ['=(10-4)/2', 3], ['=10-(4-2)', 8], ['=3 * (-2)%', -.06],
    ['=1e1 / 10 + .5', 1.5], ['=SUM($A$1, 2*3)', 16],
  ]) {
    const ast = compileFormula(original, tables, 't');
    const printed = formatFormula(ast, tables, 't');
    putFormula(tables, totals, 1, 0, printed);
    assert.equal(evaluateCell(tables, 't', 'tr0', 'tc1'), result, printed);
  }
  assert.throws(() => compileFormula('=alert(1)', tables, 't'), /#FORMULA!/);
  assert.throws(() => compileFormula('=A9999', tables, 't'), /#REF!/);
  assert.throws(() => compileFormula('=SUM(Totals!A1:\'John\'\'s Items\'!A1)', tables, 't'), /#REF!/);
});

test('supports columns past Z and empty cell data', () => {
  const table = makeTable('t', 'Tables', [[...Array.from({length: 29}, (_, i) => String(i))]]);
  delete table.rows[0].cells.tc26;
  putFormula([table], table, 0, 0, '=Z1 + AA1 + AB1');
  assert.equal(evaluateCell([table], 't', 'tr0', 'tc0'), 52);
});

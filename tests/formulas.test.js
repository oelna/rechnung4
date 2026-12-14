import test from 'node:test';
import assert from 'node:assert/strict';
import {compileFormula, formatFormula, evaluateCell, evaluateFormula, cellReferences} from '../src/formulas.js';
import {bindText, editableText} from '../src/spreadsheet.js';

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

function calculate(input) {
  const {items, tables} = setup();
  const formula = putFormula(tables, items, 2, 0, input);
  const formatted = formatFormula(formula, tables, items.id);
  assert.deepEqual(compileFormula(formatted, tables, items.id), formula, formatted);
  return evaluateCell(tables, items.id, 'ir0', 'ic2');
}

test('calendar formulas read live invoice fields and support arithmetic and formatting', () => {
  const {items, tables} = setup();
  const invoice = {issueDate:'2024-02-29', dueDate:'2026-03-08', deliveryDate:'2026-12-01'};
  const formula = putFormula(tables,items,2,0,'=day({{issueDate}}) + MONTH({{issueDate}})');
  assert.equal(formatFormula(formula,tables,items.id),'=DAY({{issueDate}}) + MONTH({{issueDate}})');
  assert.equal(evaluateCell(tables,'i','ir0','ic2',invoice),31);
  invoice.issueDate='2026-12-14';
  assert.equal(evaluateCell(tables,'i','ir0','ic2',invoice),26);
  items.rows[0].cells.ic0.value='{{dueDate}}';
  for (const [source, expected] of [
    ['=YEAR({{deliveryDate}})',2026],
    ['=DATEFORMAT({{dueDate}}, "DD.MM.YYYY")','08.03.2026'],
    ['=DATEFORMAT({{deliveryDate}}, "d/m/yy")','1/12/26'],
    ['=DATEFORMAT(A1, "YYYYMMDD")','20260308'],
    ['=MONTH("2026-03-08") + MINUTE(TIME(1, 15))',18],
  ]) {
    const ast=compileFormula(source,tables,'i');
    assert.deepEqual(compileFormula(formatFormula(ast,tables,'i'),tables,'i'),ast);
    assert.equal(evaluateFormula(ast,tables,invoice),expected);
  }
  const frame={text:'Due {{=DATEFORMAT({{dueDate}}, "DD.MM.YYYY")}} for {{number}}'};
  bindText(frame,tables);
  assert.equal(editableText(frame,tables),frame.text);
  assert.equal(evaluateFormula(Object.values(frame.expressions)[0],tables,invoice),'08.03.2026');
});

test('calendar formulas reject missing fields and impossible dates without executing input', () => {
  const ast=compileFormula('=DAY({{issueDate}})',[]);
  assert.throws(()=>evaluateFormula(ast,[],{}),/#REF!/);
  for (const issueDate of ['', '2023-02-29', '2026-04-31', '1+2', '2h 45m']) {
    assert.throws(()=>evaluateFormula(ast,[],{issueDate}),/#VALUE!/);
  }
  assert.throws(()=>compileFormula('=DATEFORMAT({{issueDate}})',[]),/#FORMULA!/);
  assert.throws(()=>compileFormula('=DAY({{issueDate}} + 2, 1)',[]),/#FORMULA!/);
});

test('summary functions ignore blanks and labels, include zero and accept nested expressions', () => {
  for (const [input, expected] of [
    ['=average(A1:B3, 0)', 3.6], ['=COUNT(B3:A1, 0)', 5],
    ['=MIN(A1:B3)', 2], ['=MAX(A1:B3, Totals!A1)', 10],
    ['=PRODUCT(A1:A3, MAX(B1:B3))', 51], ['=SUM(A3:B3)', 0],
    ['=MIN(A3:B3)', 0], ['=MAX(A3:B3)', 0], ['=PRODUCT(A3:B3)', 0],
  ]) assert.equal(calculate(input), expected, input);
});

test('math functions round decimal ties, signed values, digits and multiples', () => {
  for (const [input, expected] of [
    ['=ABS(-2)', 2], ['=INT(-1.2)', -2], ['=SQRT(POWER(3, 4))', 9],
    ['=MOD(-7, 3)', 2], ['=ROUND(1.005, 2)', 1.01], ['=ROUND(-2.5)', -3],
    ['=ROUND(125, -1)', 130], ['=ROUNDUP(-1.23, 1)', -1.3],
    ['=ROUNDDOWN(-1.29, 1)', -1.2], ['=ROUNDUP(1.1 + 0.1, 1)', 1.2],
    ['=FLOOR(-1.1, 0.25)', -1.25], ['=CEILING(-1.1)', -1],
    ['=CEILING("2h 5m", 0.25)', 2.25], ['=ROUND(2.75 * 61.5, 2)', 169.13],
  ]) assert.equal(calculate(input), expected, input);
});

test('duration functions use decimal hours, including elapsed times over a day', () => {
  for (const [input, expected] of [
    ['=dur2hours("2h 45m")', 2.75], ['=DUR2MINUTES("2:45h")', 165],
    ['=DUR2MINUTES(2.75)', 165], ['=DUR2SECONDS("45m")', 2700],
    ['=DUR2DAYS("36h")', 1.5], ['=MINUTES2DUR(165)', 2.75],
    ['=HOUR(TIME(25, 45))', 25], ['=MINUTE(TIME(25, 45))', 45],
    ['=DUR2MINUTES(TIME(9, 1) - TIME(9, 0))', 1],
    ['=DUR2MINUTES(SUM("2:05", "1:45", "0:45", "0:20", "1:45"))', 400],
  ]) assert.equal(calculate(input), expected, input);
});

test('nested calls preserve reference order, stable targets and old SUM projects', () => {
  const {items, totals, tables} = setup();
  items.rows[0].cells.ic0.value = '2h 45m';
  const ast = putFormula(tables, totals, 1, 0, "=round(dur2minutes('John''s Items'!A1) / max(A1:A2), 1)");
  items.columns.unshift({id:'extra'});
  items.name = 'Work';
  assert.equal(formatFormula(ast, tables, 't'), '=ROUND(DUR2MINUTES(Work!B1) / MAX(A1:A2), 1)');
  assert.deepEqual(cellReferences(tables, totals, totals.rows[0], totals.columns[1]).map(ref => ref.label), ['Work!B1','A1:A2']);
  assert.equal(evaluateCell(JSON.parse(JSON.stringify(tables)), 't', 'tr0', 'tc1'), 16.5);
  totals.rows[0].cells.tc1.formula = {type:'sum', args:[{type:'number', value:7}]};
  assert.equal(evaluateCell(tables, 't', 'tr0', 'tc1'), 7);
});

test('function calls check names and argument counts and propagate errors', () => {
  for (const input of ['=SUM()', '=AVERAGE()', '=ABS(1,2)', '=POWER(2)', '=ROUND(1,2,3)',
    '=Math.sqrt(4)', '=constructor(1)', '=DUR2MINUTES("2h 75m")']) {
    assert.throws(() => calculate(input), /#FORMULA!/, input);
  }
  for (const input of ['=SQRT(-1)', '=POWER(10,400)', '=ROUND(2,1.5)', '=CEILING(5,0)', '=TIME(-1,30)']) {
    assert.throws(() => calculate(input), /#NUM!/, input);
  }
  for (const input of ['=MOD(2,0)', '=AVERAGE(A3:B3)', '=COUNT(1/0)']) {
    assert.throws(() => calculate(input), /#DIV\/0!/, input);
  }
  assert.throws(() => calculate('=DUR2HOURS(B3)'), /#VALUE!/);
  assert.throws(() => calculate('=ABS(A1:A3)'), /#VALUE!/);
  assert.throws(() => calculate('=COUNT(A1:C1)'), /#CYCLE!/);
  const {items, tables} = setup();
  items.rows[0].cells.ic2.formula = {type:'call', name:'constructor', args:[]};
  assert.throws(() => evaluateCell(tables, 'i', 'ir0', 'ic2'), /#FORMULA!/);
});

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

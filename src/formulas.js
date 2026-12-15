import {parseDuration} from './duration.js';
/** A small, deliberately non-executable spreadsheet language. */
class FormulaError extends Error {
  constructor(code, detail) {
    super(code + (detail ? ' ' + detail : ''));
    this.name = 'FormulaError';
    this.code = code;
  }
}
const fail = (code, detail) => { throw new FormulaError(code, detail); };
const syntax = detail => fail('#FORMULA!', detail);
const cellPattern = /^\$?([a-z]+)\$?([1-9][0-9]*)$/i;
const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const bareName = /^[a-z_][a-z0-9_.]*$/i;

function lex(source) {
	const pattern = /\s+|\{\{\s*(?:vatRate\d+|(?:(?:seller|buyer|signature|pages)\.)?[a-z]+)\s*\}\}|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|"[^"]*"|'(?:[^']|'')*'|\$?[a-z_][a-z0-9_.]*(?:\$\d+)?|[-+*/%(),:!]/iy;
  const tokens = [];
  let pos = 0;
  while (pos < source.length) {
    pattern.lastIndex = pos;
    const match = pattern.exec(source);
    if (!match) syntax('Unexpected character at position ' + (pos + 1));
    if (!/^\s/.test(match[0])) tokens.push(match[0]);
    pos = pattern.lastIndex;
  }
  return tokens;
}

const findTable = (tables, id) => tables.find(table => table.id === id);
const addressToIndex = address => Array.from(address.toUpperCase()).reduce(
  (column, ch) => column * 26 + ch.charCodeAt(0) - 64, 0,
) - 1;
export function indexToAddress(index) {
	let label = '';
	for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
		label = String.fromCharCode(65 + (n - 1) % 26) + label;
	}
	return label;
}
function nameToTable(tables, name) {
  const results = tables.filter(table => String(table.name).toLowerCase() === name.toLowerCase());
  if (results.length !== 1) fail('#REF!', results.length ? 'Ambiguous table “' + name + '”' : 'Unknown table “' + name + '”');
  return results[0];
}

/** Parse human-readable addresses into an AST containing persistent IDs rather than coordinates. */
export function compileFormula(input, tables, currentTableId) {
  if (typeof input !== 'string') syntax('Formula must be text');
  const source = input.trim().replace(/^=/, '');
  if (!source.trim()) syntax('The formula is empty');
  if (source.length > 2000) syntax('Formula is too long');
  const tokens = lex(source);
  let i = 0;
  const take = token => tokens[i] === token ? (++i, true) : false;

  function reference(defaultTable) {
    let table = defaultTable;
    let address = tokens[i++];
    if (take('!')) {
      if (!address || !(bareName.test(address) || address.startsWith("'"))) syntax('Invalid table name');
      table = nameToTable(tables, address.startsWith("'") ? address.slice(1, -1).replaceAll("''", "'") : address);
      address = tokens[i++];
    }
    const match = cellPattern.exec(address ?? '');
    if (!match) syntax('Expected a cell address, e.g. A1');
    const column = table?.columns[addressToIndex(match[1])];
    const row = table?.rows[Number(match[2]) - 1];
    if (!column || !row) fail('#REF!', 'No such cell ' + address);
    return { type: 'ref', tableId: table.id, rowId: row.id, colId: column.id };
  }

  function primary() {
    if (take('(')) {
      const ast = expression();
      if (!take(')')) syntax('Expected a closing parenthesis');
      return ast;
    }
    const token = tokens[i];
    if (token && /^\d|^\.\d/.test(token) && numberPattern.test(token)) {
      i++;
      const value = Number(token);
      if (!Number.isFinite(value)) fail('#NUM!', 'Number is too large');
      return { type: 'number', value };
    }
    if (token?.startsWith('{{')) {
      i++;
      return {type:'field', key:token.slice(2,-2).trim()};
    }
    if (token?.startsWith('"')) {
      i++;
      const value = token.slice(1, -1);
      if (isoDate.test(value) || isDateMask(value)) return {type:'text', value};
      if (parseDuration(value) === null) syntax('Expected a duration, an ISO date or a format such as "DD.MM.YYYY"');
      return {type: 'duration', value};
    }
    if (token && bareName.test(token) && tokens[i + 1] === '(') {
      const name = token.toUpperCase();
      i += 2;
      const args = [];
      if (!take(')')) {
        do { args.push(expression()); } while (take(','));
        if (!take(')')) syntax('Expected a comma or closing parenthesis');
      }
      functionSpec(name, args);
      // Keep SUM compatible with projects saved by earlier versions.
      return name === 'SUM' ? {type: 'sum', args} : {type: 'call', name, args};
    }
    if (token && (cellPattern.test(token) || tokens[i + 1] === '!')) {
      const from = reference(findTable(tables, currentTableId));
      if (!take(':')) return from;
      const to = reference(findTable(tables, from.tableId));
      if (from.tableId !== to.tableId) fail('#REF!', 'A range must be in one table');
      return { type: 'range', from, to };
    }
    syntax('Expected a number, duration, cell, function, or parenthesis' + (token ? ' near “' + token + '”' : ''));
  }

  function unary() {
    if (tokens[i] === '+' || tokens[i] === '-') {
      return { type: 'unary', op: tokens[i++], operand: unary() };
    }
    let ast = primary();
    while (take('%')) ast = { type: 'unary', op: '%', operand: ast };
    return ast;
  }
  function binary(next, operators) {
    let ast = next();
    while (operators.includes(tokens[i])) {
      const op = tokens[i++];
      ast = { type: 'binary', op, left: ast, right: next() };
    }
    return ast;
  }
  const product = () => binary(unary, ['*', '/']);
  const expression = () => binary(product, ['+', '-']);
  const ast = expression();
  if (i !== tokens.length) syntax('Unexpected token “' + tokens[i] + '”');
  return ast;
}

function resolve(tables, ref) {
  const table = findTable(tables, ref.tableId);
  const x = table?.columns.findIndex(column => column.id === ref.colId) ?? -1;
  const y = table?.rows.findIndex(row => row.id === ref.rowId) ?? -1;
  if (x < 0 || y < 0) fail('#REF!', 'The referenced cell or table was deleted');
  return { table, x, y };
}

export function referenceBounds(tables, node) {
  const from = resolve(tables, node.type === 'range' ? node.from : node);
  const to = node.type === 'range' ? resolve(tables, node.to) : from;
  if (from.table.id !== to.table.id) fail('#REF!', 'A range must be in one table');
  return {
    table: from.table,
    left: Math.min(from.x, to.x), right: Math.max(from.x, to.x),
    top: Math.min(from.y, to.y), bottom: Math.max(from.y, to.y),
  };
}

function showReference(ref, tables, localId) {
  try {
    const { table, x, y } = resolve(tables, ref);
    const name = String(table.name);
    const qualifier = table.id === localId ? '' : (bareName.test(name) ? name : "'" + name.replaceAll("'", "''") + "'") + '!';
    return qualifier + indexToAddress(x) + (y + 1);
  } catch (error) {
    if (error.code !== '#REF!') throw error;
    return '#REF!';
  }
}

/** Show current A1-style addresses, reflecting insertions and name changes. */
export function formatFormula(ast, tables, currentTableId) {
  function show(node, minimum = 0) {
    switch (node?.type) {
      case 'number': return String(node.value);
      case 'field': return '{{' + node.key + '}}';
      case 'text':
      case 'duration': return '"' + node.value + '"';
      case 'ref': return showReference(node, tables, currentTableId);
      case 'range': return showReference(node.from, tables, currentTableId) + ':' + showReference(node.to, tables, node.from.tableId);
      case 'sum':
      case 'call': return (node.type === 'sum' ? 'SUM' : node.name) + '(' + node.args.map(arg => show(arg)).join(', ') + ')';
      case 'unary': {
        const postfix = node.op === '%';
        const precedence = postfix ? 4 : 3;
        const operand = show(node.operand, precedence);
        const shown = postfix ? operand + '%' : node.op + operand;
        return precedence < minimum ? '(' + shown + ')' : shown;
      }
      case 'binary': {
        const precedence = node.op === '+' || node.op === '-' ? 1 : 2;
        const shown = show(node.left, precedence) + ' ' + node.op + ' ' + show(node.right, precedence + 1);
        return precedence < minimum ? '(' + shown + ')' : shown;
      }
      default: return '#FORMULA!';
    }
  }
  return '=' + show(ast);
}

export function visitInputs(node, visit) {
  switch (node?.type) {
    case 'ref':
    case 'range': visit(node); break;
    case 'binary': visitInputs(node.left,visit); visitInputs(node.right,visit); break;
    case 'unary': visitInputs(node.operand,visit); break;
    case 'call':
    case 'sum': node.args.forEach(arg => visitInputs(arg,visit)); break;
  }
}

/** Direct inputs in formula order. A rectangular range is one reference. */
export function cellReferences(tables, table, row, column, entry = row.cells[column.id]) {
  return formulaReferences(tables, [entry?.formula], table.id);
}
export function formulaReferences(tables, expressions, localId) {
  const references = new Map();
  for (const expression of expressions) visitInputs(expression, node => {
    let area;
    try { area = referenceBounds(tables, node); }
    catch (error) {
      if (error.code !== '#REF!') throw error;
      return; // A deleted target must not hide the remaining references.
    }
    const key = [area.table.id, area.left, area.top, area.right, area.bottom].join(':');
    if (!references.has(key)) {
      references.set(key, {...area, label: formatFormula(node, tables, localId).slice(1)});
    }
  });
  return [...references.values()];
}

function scalarNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    const minutes=parseDuration(trimmed);
    if(minutes!==null&&Number.isFinite(minutes))return minutes/60;
    const normalized = /^[-+]?\d+,\d+$/.test(trimmed) ? trimmed.replace(',', '.') : trimmed;
    if (numberPattern.test(normalized) && Number.isFinite(Number(normalized))) return Number(normalized);
  }
  fail('#VALUE!', 'Expected a number');
}
const checked = result => Number.isFinite(result) ? result : fail('#NUM!', 'Result is not a finite number');

// Allow for floating-point noise near an integer, including when subtracting clock times.
function snapInteger(value, absoluteTolerance = 0) {
  const nearest = Math.round(value);
  const tolerance = Math.max(absoluteTolerance, Math.min(1e-8, 8 * Number.EPSILON * Math.abs(value)));
  return Math.abs(value - nearest) <= tolerance ? nearest : value;
}

function roundDigits(value, digits, round) {
  if (!Number.isInteger(digits) || Math.abs(digits) > 15) fail('#NUM!', 'Use −15 to 15 whole decimal places');
  const scale = 10 ** Math.abs(digits);
  const scaled = digits < 0 ? Math.abs(value) / scale : Math.abs(value) * scale;
  // Snap half cents before rounding, e.g. 1.005 * 100 evaluates to 100.49999999999999.
  const magnitude = round === Math.round ? snapInteger(scaled * 2) / 2 : snapInteger(scaled);
  const rounded = Math.sign(value) * round(magnitude);
  return digits < 0 ? rounded * scale : rounded / scale;
}

function roundMultiple(value, step, round) {
  if (step <= 0) fail('#NUM!', 'Use a positive multiple');
  return round(snapInteger(value / step)) * step;
}

function aggregate(initial, combine, finish = value => value) {
  return {
    min: 1, max: Infinity, ranges: true,
    run(values) {
      let result = initial, count = 0;
      for (const value of values) {
        result = combine(result, value);
        count++;
      }
      return finish(result, count);
    },
  };
}
const scalar = (min, max, run) => ({min, max, run});
const add = (a, b) => a + b;
const zeroIfEmpty = (result, count) => count ? result : 0;
const minutes = hours => snapInteger(hours * 60, 1e-9);

export function invoiceField(invoice, key) {
	const allowed = /^(?:((seller|buyer)\.)?[a-zA-Z]+|vatRate\d+|pages\.(current|total)|signature\.(algo|publicKey|value|payload|payloadCompressed|proof))$/;
	if (typeof key !== 'string' || !allowed.test(key)) return undefined;
  let value = invoice;
  for (const part of key.split('.')) {
    if (!value || !Object.hasOwn(value, part)) return undefined;
    value = value[part];
  }
  return typeof value === 'string' ? value : undefined;
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const dateToken = /Y+|M+|D+/gi;
function isDateMask(mask) {
  if (typeof mask !== 'string' || !/^[dmy. /,-]+$/i.test(mask)) return false;
  const tokens = mask.match(dateToken);
  return tokens?.every(token => /^(YYYY|YY|MM?|DD?)$/i.test(token));
}
function dateParts(value) {
  const text = String(value).trim();
  const date = new Date(text + 'T00:00:00Z');
  if (!isoDate.test(text) || !Number.isFinite(+date) || date.toISOString().slice(0,10) !== text)
    fail('#VALUE!', 'Expected a calendar date in YYYY-MM-DD format');
  const [year, month, day] = text.split('-');
  return {YYYY:year, YY:year.slice(-2), MM:month, M:Number(month), DD:day, D:Number(day)};
}
const dateFunction = (args, run) => ({min:args, max:args, date:true, run});
// Only these named operations can be called, including from imported projects.
const functions = {
  DAY: dateFunction(1, parts => parts.D),
  MONTH: dateFunction(1, parts => parts.M),
  YEAR: dateFunction(1, parts => Number(parts.YYYY)),
  DATEFORMAT: dateFunction(2, (parts, mask) => {
    if (!isDateMask(mask)) fail('#VALUE!', 'Use a date format such as "DD.MM.YYYY"');
    return mask.replace(dateToken, token => parts[token.toUpperCase()]);
  }),
  SUM: aggregate(0, add),
  AVERAGE: aggregate(0, add, (sum, count) => count ? sum / count : fail('#DIV/0!', 'No numeric values to average')),
  MIN: aggregate(Infinity, Math.min, zeroIfEmpty),
  MAX: aggregate(-Infinity, Math.max, zeroIfEmpty),
  COUNT: aggregate(0, count => count + 1),
  PRODUCT: aggregate(1, (a, b) => a * b, zeroIfEmpty),
  ABS: scalar(1, 1, Math.abs),
  INT: scalar(1, 1, Math.floor),
  SQRT: scalar(1, 1, Math.sqrt),
  POWER: scalar(2, 2, Math.pow),
  MOD: scalar(2, 2, (value, divisor) => {
    if (!divisor) fail('#DIV/0!', 'Division by zero');
    const remainder = value % divisor;
    return remainder && Math.sign(remainder) !== Math.sign(divisor) ? remainder + divisor : remainder;
  }),
  ROUND: scalar(1, 2, (x, digits = 0) => roundDigits(x, digits, Math.round)),
  ROUNDUP: scalar(1, 2, (x, digits = 0) => roundDigits(x, digits, Math.ceil)),
  ROUNDDOWN: scalar(1, 2, (x, digits = 0) => roundDigits(x, digits, Math.floor)),
  CEILING: scalar(1, 2, (x, step = 1) => roundMultiple(x, step, Math.ceil)),
  FLOOR: scalar(1, 2, (x, step = 1) => roundMultiple(x, step, Math.floor)),
  DUR2HOURS: scalar(1, 1, hours => snapInteger(hours, 1e-12)),
  DUR2MINUTES: scalar(1, 1, minutes),
  DUR2SECONDS: scalar(1, 1, hours => snapInteger(hours * 3600, 1e-9)),
  DUR2DAYS: scalar(1, 1, hours => hours / 24),
  MINUTES2DUR: scalar(1, 1, value => value / 60),
  TIME: scalar(2, 2, (hours, mins) => {
    if (![hours, mins].every(n => Number.isInteger(n) && n >= 0)) fail('#NUM!', 'Use whole nonnegative hours and minutes');
    return (hours * 60 + mins) / 60;
  }),
  HOUR: scalar(1, 1, hours => Math.trunc(snapInteger(hours, 1e-12))),
  MINUTE: scalar(1, 1, hours => Math.trunc(minutes(hours)) % 60),
};

function functionSpec(name, args) {
  if (typeof name !== 'string' || !Object.hasOwn(functions, name)) syntax('Unknown function ' + name);
  const spec = functions[name];
  if (!Array.isArray(args) || args.length < spec.min || args.length > spec.max) {
    const expected = spec.ranges ? 'at least one argument' : spec.min === spec.max
      ? (spec.min === 1 ? 'one argument' : 'two arguments') : 'one or two arguments';
    syntax(name + ' needs ' + expected);
  }
  return spec;
}

/** Compute a cell from live model state; memoization lives only for this call. */
export function evaluateCell(tables, tableId, rowId, colId, invoice) {
  const active = new Set();
  const memo = new Map();
  function cell(id, row, col) {
    const key = JSON.stringify([id, row, col]);
    if (active.has(key)) fail('#CYCLE!', 'Circular cell reference');
    if (memo.has(key)) return memo.get(key);
    const { table, x, y } = resolve(tables, { tableId: id, rowId: row, colId: col });
    const data = Object.hasOwn(table.rows[y].cells ?? {}, col) ? table.rows[y].cells[col] : undefined;
    active.add(key);
    try {
      let value = data?.formula ? compute(data.formula) : data?.value ?? '';
      if (invoice && !data?.formula && typeof value === 'string') {
        const field = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(value);
        if (field) value = invoiceField(invoice, field[1]) ?? '';
      }
      if (typeof value !== 'string' && typeof value !== 'number') fail('#VALUE!', 'Invalid cell value');
      memo.set(key, value);
      return value;
    } finally { active.delete(key); }
  }
  function* range(node) {
    const { table, left, right, top, bottom } = referenceBounds(tables, node);
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        yield cell(table.id, table.rows[y].id, table.columns[x].id);
      }
    }
  }
  function* numericInputs(args) {
    for (const arg of args) {
      const values = arg.type === 'range' ? range(arg) : [compute(arg)];
      for (const value of values) {
        if (typeof value === 'string' && !value.trim()) continue;
        // Ignore labels in ranges, but propagate errors from the cells themselves.
        try { yield scalarNumber(value); }
        catch (error) { if (error.code !== '#VALUE!') throw error; }
      }
    }
  }
  function compute(node) {
    switch (node?.type) {
      case 'number': if (typeof node.value === 'number') return checked(node.value); break;
      case 'field': return invoiceField(invoice, node.key) ?? fail('#REF!', 'Unknown invoice field');
      case 'text': return node.value;
      case 'duration': return scalarNumber(node.value);
      case 'ref': return cell(node.tableId, node.rowId, node.colId);
      case 'range': fail('#VALUE!', 'Use ranges inside a summary function such as SUM or AVERAGE');
      case 'sum':
      case 'call': {
        const spec = functionSpec(node.type === 'sum' ? 'SUM' : node.name, node.args);
        if (spec.ranges) return checked(spec.run(numericInputs(node.args)));
        if (spec.date) {
          const [date, mask] = node.args.map(compute);
          return spec.run(dateParts(date), mask);
        }
        const values = node.args.map(arg => scalarNumber(compute(arg)));
        return checked(spec.run(...values));
      }
      case 'unary': {
        const operand = scalarNumber(compute(node.operand));
        if (node.op === '%') return operand / 100;
        if (node.op === '+') return operand;
        if (node.op === '-') return -operand;
        break;
      }
      case 'binary': {
        const left = scalarNumber(compute(node.left));
        const right = scalarNumber(compute(node.right));
        switch (node.op) {
          case '+': return checked(left + right);
          case '-': return checked(left - right);
          case '*': return checked(left * right);
          case '/': return right === 0 ? fail('#DIV/0!', 'Division by zero') : checked(left / right);
        }
        break;
      }
    }
    syntax('Unknown expression');
  }
  return cell(tableId, rowId, colId);
}

/** Evaluate a formula outside a cell, e.g. a text frame or QR field. */
export function evaluateFormula(ast, tables, invoice) {
  const virtual = {id: '', columns: [{id: 'value'}], rows: [{id: 'row', cells: {value: {formula: ast}}}]};
  return evaluateCell([...tables, virtual], '', 'row', 'value', invoice);
}

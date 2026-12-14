import {parseDuration} from './duration.js';
import {rowLine} from './billing.js';
import {lineNetCents,centsNumber} from './money.js';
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
  const pattern = /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|'(?:[^']|'')*'|\$?[a-z_][a-z0-9_.]*(?:\$\d+)?|[-+*/%(),:!]/iy;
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
function indexToAddress(index) {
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
    if (token?.toUpperCase() === 'SUM' && tokens[i + 1] === '(') {
      i += 2;
      if (take(')')) syntax('SUM needs at least one argument');
      const args = [expression()];
      while (take(',')) args.push(expression());
      if (!take(')')) syntax('Expected a comma or closing parenthesis');
      return { type: 'sum', args };
    }
    if (token && (cellPattern.test(token) || tokens[i + 1] === '!')) {
      const from = reference(findTable(tables, currentTableId));
      if (!take(':')) return from;
      const to = reference(findTable(tables, from.tableId));
      if (from.tableId !== to.tableId) fail('#REF!', 'A range must be in one table');
      return { type: 'range', from, to };
    }
    syntax('Expected a number, cell, SUM, or parenthesis' + (token ? ' near “' + token + '”' : ''));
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

function bounds(tables, node) {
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
      case 'ref': return showReference(node, tables, currentTableId);
      case 'range': return showReference(node.from, tables, currentTableId) + ':' + showReference(node.to, tables, node.from.tableId);
      case 'sum': return 'SUM(' + node.args.map(arg => show(arg)).join(', ') + ')';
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

function automaticNet(table, row, column, entry) {
  return table.invoiceItems && column.role === 'displayNet' &&
    (table.billing === 'hourly' ? row.billing !== 'flat' : !entry?.formula && entry?.value === '');
}

/** Direct inputs in formula order. A rectangular range is one reference. */
export function cellReferences(tables, table, row, column, entry = row.cells[column.id]) {
  const references = new Map();
  function visit(node) {
    switch (node?.type) {
      case 'binary': visit(node.left); visit(node.right); break;
      case 'unary': visit(node.operand); break;
      case 'sum': node.args.forEach(visit); break;
      case 'ref':
      case 'range': {
        let area;
        try { area = bounds(tables, node); }
        catch (error) {
          if (error.code !== '#REF!') throw error;
          return; // A deleted target must not hide the remaining references.
        }
        const key = [area.table.id, area.left, area.top, area.right, area.bottom].join(':');
        if (!references.has(key)) {
          references.set(key, {...area, label: formatFormula(node, tables, table.id).slice(1)});
        }
      }
    }
  }
  if (automaticNet(table, row, column, entry)) {
    const hourly = table.billing === 'hourly';
    for (const role of hourly ? ['duration'] : ['quantity', 'unitPrice']) {
      const source = table.columns.find(c => c.role === role);
      if (source) visit({type: 'ref', tableId: table.id, rowId: row.id, colId: source.id});
    }
    if (hourly) visit(table.hourlyRate?.formula);
  } else visit(entry?.formula);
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

/** Compute a cell from live model state; memoization lives only for this call. */
export function evaluateCell(tables, tableId, rowId, colId) {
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
      let value;
      const hourly=table.billing==='hourly';
      if(automaticNet(table,table.rows[y],table.columns[x],data)){
        const read=role=>{const column=table.columns.find(c=>c.role===role);return column?cell(id,row,column.id):'';};
        const rate=hourly?(table.hourlyRate?.formula?compute(table.hourlyRate.formula):table.hourlyRate?.value??60):null;
        const line=rowLine(table,table.rows[y],read,rate);
        value=line?centsNumber(lineNetCents(line.quantity,line.unitPrice,line.priceBaseQuantity)):'';
      }else value=data?.formula?compute(data.formula):data?.value??'';
      if (typeof value !== 'string' && typeof value !== 'number') fail('#VALUE!', 'Invalid cell value');
      memo.set(key, value);
      return value;
    } finally { active.delete(key); }
  }
  function* range(node) {
    const { table, left, right, top, bottom } = bounds(tables, node);
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        yield cell(table.id, table.rows[y].id, table.columns[x].id);
      }
    }
  }
  function compute(node) {
    switch (node?.type) {
      case 'number': if (typeof node.value === 'number') return checked(node.value); break;
      case 'ref': return cell(node.tableId, node.rowId, node.colId);
      case 'range': fail('#VALUE!', 'Use ranges inside SUM');
      case 'sum': {
        let total = 0;
        for (const arg of node.args) {
          const values = arg.type === 'range' ? range(arg) : [compute(arg)];
          for (const value of values) {
            if (typeof value === 'number') total += checked(value);
            else {
              // Like a spreadsheet range, SUM ignores text; numeric strings are valid grid inputs.
              try { total += scalarNumber(value); } catch (error) { if (error.code !== '#VALUE!') throw error; }
            }
          }
        }
        return checked(total);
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

export function evaluateHourlyRate(tables,table){
  const rate={id:'__hourly_rate__',columns:[{id:'amount'}],rows:[{id:'rate',cells:{amount:table.hourlyRate||{value:60}}}]};
  return evaluateCell([...tables,rate],rate.id,'rate','amount');
}

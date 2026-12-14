import {compileFormula, formatFormula, visitInputs} from './formulas.js';

const ref = (table, row, colId) => ({type:'ref', tableId:table.id, rowId:row.id, colId});
const number = value => ({type:'number', value});
const binary = (left, op, right) => ({type:'binary', left, op, right});
const sum = (...args) => ({type:'sum', args});
const round = expression => ({type:'call', name:'ROUND', args:[expression, number(2)]});
const cell = formula => ({value:'', formula});
const tax = (base, percent) => round(binary(base, '*', {type:'unary', op:'%', operand:number(percent)}));

function blankRow(table, id) {
  return {id, cells:Object.fromEntries(table.columns.map(c => [c.id, {value:''}]))};
}

// The template and the legacy importer write ordinary cell expressions once.
// The editor never needs to know which rows contain amounts or totals.
export function addSummary(table, source, id) {
  const {description, duration, amount, taxRate} = source;
  const totalOf = col => sum({type:'range', from:ref(table,table.rows[0],col), to:ref(table,table.rows.at(-1),col)});
  const [subtotal, vat, total] = ['Summe', 'Mwst ' + taxRate + '%', 'Gesamt'].map((label, index) => {
    const row = blankRow(table, id());
    row.cells[description].value = label;
    row.bold = index !== 1;
    row.divider = {top:index !== 1, bottom:false, width:index === 2 ? 1.2 : .5};
    return row;
  });
  const net = ref(table, subtotal, amount);
  subtotal.cells[amount] = cell(totalOf(amount));
  if (duration) {
    subtotal.cells[duration] = cell(totalOf(duration));
    table.columns.find(c => c.id === duration).format = 'duration';
  }
  vat.cells[amount] = cell(tax(net, taxRate));
  total.cells[amount] = cell(round(binary(net, '+', ref(table, vat, amount))));
  table.rows.push(subtotal, vat, total);
  Object.assign(source, {subtotal:subtotal.id, vat:vat.id, total:total.id});
}

export function defaultAmount(project) {
  const sources = project.exportSources || [];
  if (!sources.length) return null;
  const total = s => s.refs ? s.refs.total : s.total && {type:'ref', tableId:s.tableId, rowId:s.total, colId:s.amount};
  const combined = sources.find(s=>s.invoiceWide && total(s));
  if (combined) return total(combined);
  const totals = sources.map(total);
  if (totals.every(Boolean)) return totals.length === 1 ? totals[0] : sum(...totals);
  return sources.some(s=>s.refs) ? null : project.legacyAmount ?? null;
}

// Keep references in text stable while retaining editable, human-readable source.
export const expressionPattern = /\{\{(=(?:[^{}]|\{\{[^{}]+\}\})+)\}\}|^(=[^\n]+)$/g;
export function bindText(frame, tables) {
  const expressions = {};
  for (const [, inline, standalone] of (frame.text ?? frame.value).matchAll(expressionPattern)) {
    const source = inline || standalone;
    try { expressions[source] = compileFormula(source, tables); }
    catch { /* The editor allows incomplete expressions while typing. */ }
  }
  if (Object.keys(expressions).length) frame.expressions = expressions;
  else delete frame.expressions;
}
export function editableText(frame, tables) {
  return (frame.text ?? frame.value).replace(expressionPattern, (match, inline, standalone) => {
    const ast = frame.expressions?.[inline || standalone];
    if (!ast) return match;
    const formatted = formatFormula(ast, tables);
    return inline ? '{{' + formatted + '}}' : formatted;
  });
}

export function migrateTables(project, id) {
  const frames = project.pages.flatMap(p => p.frames);
  const tables = frames.filter(f => f.type === 'table');
  const old = tables.filter(table => table.invoiceItems);
  for (const table of tables) {
    if (table.invoiceItems === false) clearLegacyFields(table);
  }
  if (!old.length) return;
  const nets = [], taxes = [];
  project.exportSources = [];
  for (const table of old) {
    const columns = Object.fromEntries(table.columns.filter(c => c.role).map(c => [c.role,c.id]));
    const {description, duration, quantity, unitPrice, displayNet:amount, unitCode} = columns;
    const hourly = table.billing === 'hourly';
    const rate = table.hourlyRate?.formula ?? number(Number(table.hourlyRate?.value ?? 60));
    const source = {tableId:table.id, description, amount, taxRate:table.taxRate ?? 19,
      ...(hourly ? {duration} : {quantity, unitPrice, unitCode, taxColumn:columns.taxRate})};
    project.exportSources.push(source);
    for (const row of table.rows) {
      const current = row.cells[amount];
      if (hourly && duration && row.billing !== 'flat' && current) {
        row.cells[amount] = cell(round(binary(ref(table,row,duration), '*', rate)));
      } else if (!hourly && quantity && unitPrice && current && !current.formula && current.value === '') {
        row.cells[amount] = cell(round(binary(ref(table,row,quantity), '*', ref(table,row,unitPrice))));
      }
    }
    if (hourly && table.showTotals && amount && description) {
      addSummary(table, source, id);
      nets.push(ref(table,table.rows.at(-3),amount));
      taxes.push(ref(table,table.rows.at(-2),amount));
    } else if (amount) {
      const net = sum({type:'range', from:ref(table,table.rows[0],amount), to:ref(table,table.rows.at(-1),amount)});
      nets.push(net);
      if (source.taxColumn) {
        for (const row of table.rows) taxes.push(binary(ref(table,row,amount),'*',{type:'unary',op:'%',operand:ref(table,row,source.taxColumn)}));
      } else taxes.push(tax(net, source.taxRate));
    }
    clearLegacyFields(table);
  }
  const net = sum(...nets), vat = round(sum(...taxes));
  if (!nets.length) return;
  const single = project.exportSources.length === 1 && project.exportSources[0].total;
  const formulas = single ? {net:nets[0], vat:taxes[0], total:defaultAmount(project)}
    : {net, vat, total:round(binary(net,'+',vat))};
  if (!single) project.legacyAmount = formulas.total;
  const replace = text => text.replace(/\{\{\s*(net|vat|total)\s*\}\}/g, (_, key) =>
    '{{' + formatFormula(formulas[key],tables) + '}}');
  for (const frame of frames) {
    if (frame.type === 'text') {
      const updated = replace(frame.text);
      if (updated !== frame.text) {
        frame.text = updated;
        bindText(frame,tables);
      }
    }
    if (frame.type === 'table') {
      for (const row of frame.rows) for (const entry of Object.values(row.cells)) {
        if (typeof entry?.value !== 'string') continue;
        const key = /^\{\{\s*(net|vat|total)\s*\}\}$/.exec(entry.value)?.[1];
        if (key) Object.assign(entry,cell(formulas[key]));
        else if (entry.value.includes('{{')) {
          entry.value = replace(entry.value);
          bindText(entry,tables);
        }
      }
    }
    if (frame.type !== 'girocode') continue;
    frame.bindings ??= {};
    const amount = defaultAmount(project);
    if (amount && !frame.bindings.amount) frame.bindings.amount = {ast:amount};
    for (const [field, binding] of Object.entries(frame.bindings)) {
      if (typeof binding !== 'string') continue;
      const key = /^\{\{\s*(net|vat|total)\s*\}\}$/.exec(binding)?.[1];
      frame.bindings[field] = key ? {ast:formulas[key]} : replace(binding);
    }
  }
}

function clearLegacyFields(table) {
  for (const row of table.rows) delete row.billing;
  for (const col of table.columns) delete col.role;
  for (const key of ['invoiceItems','billing','hourlyRate','showTotals','taxRate']) delete table[key];
}

// Fill formulas based on the selected row, leaving literals and summaries blank.
export function insertRow(table, index, before, id) {
  const anchor = table.rows[index];
  const row = blankRow(table,id);
  const position = anchor ? index + (before ? 0 : 1) : table.rows.length;
  if (anchor) {
    if (anchor.divider) row.divider = {...anchor.divider};
    for (const column of table.columns) {
      const formula = anchor.cells[column.id].formula;
      if (!formula) continue;
      const copy = structuredClone(formula);
      let relative = false, range = false;
      visitInputs(copy, node => {
        if (node.type === 'range') range = true;
        else if (node.tableId === table.id && node.rowId === anchor.id) {
          node.rowId = row.id;
          relative = true;
        }
      });
      if (relative && !range) row.cells[column.id] = cell(copy);
    }
    // Expand adjacent summaries at either boundary of the input range.
    // Interior insertions are already handled by stable range endpoints.
    for (let i = Math.max(position,1); i < table.rows.length; i++) {
      if (!before && i > position) break;
      const last = table.rows[i-1].id;
      for (const entry of Object.values(table.rows[i].cells)) {
        visitInputs(entry.formula, node => {
          if (node.type !== 'range' || node.from.tableId !== table.id) return;
          const [start,end] = node.to.rowId === last ? [node.from,node.to] : [node.to,node.from];
          if (end.rowId !== last) return;
          if (i === position) end.rowId = row.id;
          else if (start.rowId === anchor.id) start.rowId = row.id;
        });
      }
    }
  }
  table.rows.splice(position,0,row);
  return row;
}

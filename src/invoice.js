import {evaluateCell, evaluateFormula} from './formulas.js';
import {tableFrames} from './model.js';
import {calculateAmounts, centsNumber, lineNetCents} from './money.js';
import {durationMinutes} from './duration.js';

export const invoiceNumber=value=>{const n=Number(String(value).trim().replace(',','.'));const short=Number(n.toFixed(4));return Math.abs(short-n)<1e-10?short:n;};
export const currency=n=>new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(n);
const empty = value => String(value ?? '').trim() === '';

// Recognize the template's ROUND(cell * factor, 2) when unit details
// are available. Other expressions export their evaluated net as a single fee.
function factor(entry, table, rowId, colId) {
  const expression = entry?.formula;
  const product = expression?.name === 'ROUND' ? expression.args[0] : expression;
  if (product?.type !== 'binary' || product.op !== '*') return null;
  const {left, right} = product;
  const matches = node => node.type === 'ref' && node.tableId === table.id && node.rowId === rowId && node.colId === colId;
  return matches(left) ? right : matches(right) ? left : null;
}

// XML and signatures need structured lines. Only these exports consult the
// template's source IDs. The amount is always read from the spreadsheet.
function exportLines(source, tables, invoice) {
  const table = tables.find(t => t.id === source.tableId);
  const end = source.subtotal ? table?.rows.findIndex(r => r.id === source.subtotal) : table?.rows.length;
  if (!table || end < 0 || !source.description || !source.amount) throw Error('The export table or its columns or subtotal were removed.');
  const read = (row, column) => evaluateCell(tables, table.id, row.id, column, invoice);
  const vat = table.rows.find(row => row.id === source.vat);
  const percentage = factor(vat?.cells[source.amount],table,source.subtotal,source.amount);
  const defaultTax = percentage ? invoiceNumber(evaluateFormula(percentage,tables,invoice) * 100) : source.taxRate;
  const lines = [];
  for (const row of table.rows.slice(0, end)) {
    const description = String(read(row,source.description)).trim();
    const amount = read(row,source.amount);
    const multiplier = factor(row.cells[source.amount],table,row.id,source.duration);
    const duration = multiplier ? read(row,source.duration) : '';
    if (!description && empty(duration) && (empty(amount) || amount === 0)) continue;
    if (!description || empty(amount)) throw Error('Each exported row needs a description and a net amount.');
    const net = invoiceNumber(amount);
    const taxRate = source.taxColumn ? invoiceNumber(read(row,source.taxColumn)) : defaultTax;
    const line = {description, quantity:1, unitPrice:net, taxRate, unitCode:'C62'};
    // Preserve unit details when they describe the actual, possibly edited, net cell.
    if (multiplier) {
      if (empty(duration)) throw Error('Enter a duration for the exported row.');
      const rate = evaluateFormula(multiplier,tables,invoice);
      if (empty(rate)) throw Error('Enter an hourly rate for the exported duration.');
      const quantity = durationMinutes(duration), unitPrice = invoiceNumber(rate);
      if (quantity > 0 && centsNumber(lineNetCents(quantity,unitPrice,60)) === net) {
        Object.assign(line,{quantity,unitPrice,unitCode:'MIN',priceBaseQuantity:60});
      }
    } else if (source.quantity && source.unitPrice) {
      const quantity = invoiceNumber(read(row,source.quantity)), unitPrice = invoiceNumber(read(row,source.unitPrice));
      if (quantity > 0 && centsNumber(lineNetCents(quantity,unitPrice)) === net) {
        Object.assign(line,{quantity,unitPrice,unitCode:source.unitCode ? read(row,source.unitCode) || 'C62' : 'C62'});
      }
    }
    lines.push(line);
  }
  if (source.subtotal) {
    const expected = invoiceTotals({lines});
    for (const key of ['subtotal','vat','total']) {
      const value = evaluateCell(tables,table.id,source[key],source.amount,invoice);
      if (empty(value) || invoiceNumber(value) !== expected[key === 'subtotal' ? 'net' : key]) {
        throw Error('Check the '+key+' in '+table.name+'. It differs from the structured invoice lines.');
      }
    }
  }
  return lines;
}
export function invoiceFromProject(project){
  const tables=tableFrames(project);
  return {...project.invoice,lines:(project.exportSources || []).flatMap(source=>exportLines(source,tables,project.invoice))};
}
export function invoiceTotals(invoice){
  const {net,tax,gross}=calculateAmounts(invoice.lines);
  return {net:centsNumber(net),vat:centsNumber(tax),total:centsNumber(gross)};
}

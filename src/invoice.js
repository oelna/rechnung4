import { sourceRefs, mappingCells, vatFields } from './mapping.js';
import {evaluateCell, evaluateFormula} from './formulas.js';
import {tableFrames} from './model.js';
import {calculateAmounts, centsNumber, lineNetCents} from './money.js';
import {durationMinutes} from './duration.js';

export const invoiceNumber=value=>{const n=Number(String(value).trim().replace(',','.'));const short=Number(n.toFixed(4));return Math.abs(short-n)<1e-10?short:n;};
export const currency=n=>new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(n);
const empty = value => String(value ?? '').trim() === '';

// Recognize the template's ROUND(cell * factor, 2) when unit details
// are available. Other expressions export their evaluated net as a single fee.
function factor(entry, ref) {
  if (!ref) return null;
  const expression = entry?.formula;
  const product = expression?.name === 'ROUND' ? expression.args[0] : expression;
  if (product?.type !== 'binary' || product.op !== '*') return null;
  const {left, right} = product;
  const matches = node => node.type === 'ref' && node.tableId === ref.tableId && node.rowId === ref.rowId && node.colId === ref.colId;
  return matches(left) ? right : matches(right) ? left : null;
}

// Signing and XML share the same resolved references and reconciliation.
export function resolveItemGroup(source, tables, invoice) {
  const cells = mappingCells(sourceRefs(source,tables),tables);
  const entry = ref => tables.find(t=>t.id===ref.tableId).rows.find(r=>r.id===ref.rowId).cells[ref.colId];
  const read = ref => evaluateCell(tables,ref.tableId,ref.rowId,ref.colId,invoice);
  const percentage = !source.fixedTax && !cells.taxColumn && cells.vat &&
    factor(entry(cells.vat[0]),cells.subtotal?.[0]);
  const defaultTax = percentage ? invoiceNumber(evaluateFormula(percentage,tables,invoice) * 100) : source.taxRate;
  const lines = [];
  for (const [i,amountRef] of cells.amount.entries()) {
    const field = key => read(cells[key][i] ?? cells[key][0]);
    const description = String(field('description')).trim();
    const amount = read(amountRef);
    const durationRef = cells.duration?.[i];
    const multiplier = factor(entry(amountRef),durationRef);
    const duration = multiplier || cells.hourlyRate ? read(durationRef) : '';
    if (!description && empty(duration) && (empty(amount) || amount === 0)) continue;
    if (!description || empty(amount)) throw Error('Item '+(i+1)+' needs a description and a net amount.');
    const net = invoiceNumber(amount);
    const rate = cells.taxColumn ? invoiceNumber(String(field('taxColumn')).replace(/%$/, '')) : defaultTax;
    const taxRate = rate===0.07 || rate===0.19 ? invoiceNumber(rate*100) : rate;
    if (![7,19].includes(taxRate)) throw Error('Item '+(i+1)+' needs a VAT rate of 7 or 19.');
    const line = {description, quantity:1, unitPrice:net, taxRate, unitCode:'C62'};
    // Preserve unit details when they describe the actual, possibly edited, net cell.
    if (multiplier || (cells.hourlyRate && !empty(duration))) {
      if (empty(duration)) throw Error('Enter a duration for the exported row.');
      const rate = cells.hourlyRate ? field('hourlyRate') : evaluateFormula(multiplier,tables,invoice);
      if (empty(rate)) throw Error('Enter an hourly rate for the exported duration.');
      const quantity = durationMinutes(duration), unitPrice = invoiceNumber(rate);
      if (quantity > 0 && centsNumber(lineNetCents(quantity,unitPrice,60)) === net) {
        Object.assign(line,{quantity,unitPrice,unitCode:'MIN',priceBaseQuantity:60});
      } else if (cells.hourlyRate) throw Error('Item '+(i+1)+' duration and hourly rate do not match its net amount.');
    } else if (cells.quantity && cells.unitPrice) {
      const quantity = invoiceNumber(field('quantity')), unitPrice = invoiceNumber(field('unitPrice'));
      if (quantity > 0 && centsNumber(lineNetCents(quantity,unitPrice)) === net) {
        Object.assign(line,{quantity,unitPrice,unitCode:cells.unitCode ? field('unitCode') || 'C62' : 'C62'});
      } else if (source.refs) throw Error('Item '+(i+1)+' quantity and price do not match its net amount.');
    }
    lines.push(line);
  }
  return {cells,lines,invoiceWide:source.invoiceWide};
}

export function checkTotals(cells,expected,tables,invoice) {
  for (const key of ['subtotal','vat','total']) {
    if (!cells[key]) continue;
    const {tableId,rowId,colId}=cells[key][0];
    const value=evaluateCell(tables,tableId,rowId,colId,invoice);
    const calculated = expected[key === 'subtotal' ? 'net' : key];
    if (empty(value) || invoiceNumber(value) !== calculated)
      throw Error('Check the '+key+'. The mapped cell contains '+(empty(value)?'no value':value)+' and the invoice lines give '+calculated.toFixed(2)+'.');
  }
}
export function resolveInvoice(project) {
	const tables = tableFrames(project);
	const fields = { ...project.invoice, ...vatFields(project) };
	const groups = (project.exportSources ?? []).map(source => resolveItemGroup(source, tables, fields));
	const lines = groups.flatMap(group => group.lines);
	const invoice = { ...project.invoice, lines };
	const totals = invoiceTotals(invoice);
	// Total checks can reference the final amount once all line items are resolved.
	fields.total = totals.total.toFixed(2);
	for (const group of groups) {
		const expected = group.invoiceWide || groups.length === 1 ? totals : invoiceTotals(group);
		checkTotals(group.cells, expected, tables, fields);
	}
	return { invoice, totals, fields };
}

export function invoiceFromProject(project) {
	return resolveInvoice(project).invoice;
}

export function mappedTotal(project) {
	return resolveInvoice(project).fields.total;
}

export function invoiceTotals(invoice){
  const {net,tax,gross}=calculateAmounts(invoice.lines);
  return {net:centsNumber(net),vat:centsNumber(tax),total:centsNumber(gross)};
}

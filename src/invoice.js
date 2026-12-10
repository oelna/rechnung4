import {evaluateCell,evaluateHourlyRate} from './formulas.js';
import {tableFrames} from './model.js';
import {calculateAmounts,centsNumber} from './money.js';
import {rowLine} from './billing.js';
export {invoiceNumber} from './billing.js';
export const currency=n=>new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(n);
export function tableInvoiceLines(table,tables){
  const rate=table.billing==='hourly'&&table.rows.some(row=>row.billing!=='flat')?evaluateHourlyRate(tables,table):null;
  return table.rows.map(row=>rowLine(table,row,role=>{
    const c=table.columns.find(c=>c.role===role);
    return c?evaluateCell(tables,table.id,row.id,c.id):'';
  },rate)).filter(Boolean);
}
export function invoiceFromProject(project){
  const tables=tableFrames(project);
  return {...project.invoice,lines:tables.filter(t=>t.invoiceItems).flatMap(table=>tableInvoiceLines(table,tables))};
}
export function invoiceTotals(invoice){
  const {net,tax,gross}=calculateAmounts(invoice.lines);
  return {net:centsNumber(net),vat:centsNumber(tax),total:centsNumber(gross)};
}

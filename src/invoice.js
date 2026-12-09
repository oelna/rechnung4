import {evaluateCell} from './formulas.js';
import {tableFrames} from './model.js';
import {calculateAmounts,centsNumber} from './money.js';
export const invoiceNumber = value=>{const n=Number(String(value).trim().replace(',','.'));const short=Number(n.toFixed(4));return Math.abs(short-n)<1e-10?short:n;};
export const currency=n=>new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(n);
export function invoiceFromProject(project){
  const tables=tableFrames(project),lines=[];
  for(const table of tables.filter(t=>t.invoiceItems)){
    const col=role=>table.columns.find(c=>c.role===role);
    const field=(row,role)=>{const c=col(role);return c?evaluateCell(tables,table.id,row.id,c.id):'';};
    for(const row of table.rows){
      const description=String(field(row,'description')).trim();
      const values=['quantity','unitPrice','taxRate'].map(role=>field(row,role));
      if(!description&&values.every(x=>x===''))continue;
      if(!description||values.some(x=>String(x).trim()===''||!Number.isFinite(invoiceNumber(x))))throw Error('Invoice item rows need a description, quantity, unit price, and VAT rate.');
      const [quantity,unitPrice,taxRate]=values.map(invoiceNumber);
      if(quantity<=0||unitPrice<0||taxRate<0||taxRate>100)throw Error('Invoice items need positive quantities, nonnegative prices and VAT between 0 and 100.');
      lines.push({description,quantity,unitPrice,taxRate,unitCode:String(field(row,'unitCode')||'C62')});
    }
  }
  return {...project.invoice,lines};
}
export function invoiceTotals(invoice){
  const {net,tax,gross}=calculateAmounts(invoice.lines);
  return {net:centsNumber(net),vat:centsNumber(tax),total:centsNumber(gross)};
}

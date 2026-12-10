import {durationMinutes} from './duration.js';
export const invoiceNumber=value=>{const n=Number(String(value).trim().replace(',','.'));const short=Number(n.toFixed(4));return Math.abs(short-n)<1e-10?short:n;};
const empty=value=>String(value??'').trim()==='';

// Shared by calculated table cells and invoice exports, with a caller-provided cell reader.
export function rowLine(table,row,read,rate){
  const description=String(read('description')).trim();
  if(table.billing==='hourly'){
    const flat=row.billing==='flat',duration=flat?'':read('duration'),fee=flat?read('displayNet'):'';
    if(!description&&empty(duration)&&empty(fee))return null;
    if(!description)throw Error('Invoice item rows need a description.');
    if(empty(flat?fee:duration))throw Error(flat?'Enter a net amount for this flat-fee row.':'Enter a duration for this hourly row.');
    if(!flat&&empty(rate))throw Error('Enter an hourly rate.');
    const quantity=flat?1:durationMinutes(duration),unitPrice=invoiceNumber(flat?fee:rate),taxRate=invoiceNumber(table.taxRate??19);
    if(!Number.isFinite(unitPrice)||unitPrice<0||quantity<=0||!Number.isFinite(taxRate)||taxRate<0||taxRate>100)throw Error('Enter a positive duration, a nonnegative rate or fee, and VAT between 0 and 100.');
    return {description,quantity,unitPrice,taxRate,unitCode:flat?'C62':'MIN',...(flat?{}:{priceBaseQuantity:60})};
  }
  const values=['quantity','unitPrice','taxRate'].map(read);
  if(!description&&values.every(empty))return null;
  if(!description||values.some(x=>empty(x)||!Number.isFinite(invoiceNumber(x))))throw Error('Invoice item rows need a description, quantity, unit price, and VAT rate.');
  const [quantity,unitPrice,taxRate]=values.map(invoiceNumber);
  if(quantity<=0||unitPrice<0||taxRate<0||taxRate>100)throw Error('Invoice items need positive quantities, nonnegative prices and VAT between 0 and 100.');
  return {description,quantity,unitPrice,taxRate,unitCode:String(read('unitCode')||'C62')};
}

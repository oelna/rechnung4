import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDuration,durationMinutes,formatDuration} from '../src/duration.js';
import {createProject,makeTable,tableFrames,readProject} from '../src/model.js';
import {compileFormula,evaluateCell,formatFormula} from '../src/formulas.js';
import {insertRow} from '../src/spreadsheet.js';
import {invoiceFromProject,invoiceTotals} from '../src/invoice.js';
import {lineNetCents} from '../src/money.js';
import {buildXRechnung,validateInvoice} from '../src/xrechnung.js';
import {canonicalInvoicePayload} from '../src/signing.js';

const setup=()=>{
  const project=createProject(true),tables=tableFrames(project);
  return {project,tables,rate:tables.find(t=>t.name==='Rates'),items:tables.find(t=>t.name==='Items')};
};
const value=(table,row,col)=>table.rows[row].cells[table.columns[col].id];
test('duration inputs accept hours/minutes and colon notation and reject invalid time',()=>{
  for(const [text,minutes] of [['2h 45m',165],['2:45h',165],['2:45',165],['2H45M',165],['45m',45],['90m',90],['2h',120],['2.75',165],['2,75',165]])assert.equal(durationMinutes(text),minutes,text);
  for(const text of ['2:75h','2h 60m','-1h','2:5h','words','','Infinity','1h trailing'])assert.throws(()=>durationMinutes(text),/duration/);
  assert.equal(parseDuration('Notes'),null);
  assert.equal(formatDuration(400),'6h 40m');
  assert.equal(durationMinutes(400/60),400);
});
test('duration arithmetic, SUM and editable net formulas work across tables',()=>{
  const {project,tables,rate,items}=setup();
  const calculations=makeTable('Checks',20,20,50,20,['Result'],[[''],['']]);tables.push(calculations);
  value(calculations,0,0).formula=compileFormula('=Items!B1*Rates!C1',tables,calculations.id);
  value(calculations,1,0).formula=compileFormula('=SUM(Items!C1:C6)',tables,calculations.id);
  assert.ok(Math.abs(evaluateCell(tables,calculations.id,calculations.rows[0].id,calculations.columns[0].id)-125)<1e-10);
  value(calculations,0,0).formula=compileFormula('=SUM(Items!B1:B5)',tables,calculations.id);
  assert.ok(Math.abs(evaluateCell(tables,calculations.id,calculations.rows[0].id,calculations.columns[0].id)-400/60)<1e-10);
  assert.equal(evaluateCell(tables,calculations.id,calculations.rows[1].id,calculations.columns[0].id),420);
  value(rate,0,2).value=90;
  assert.equal(evaluateCell(tables,items.id,items.rows[0].id,items.columns[2].id),187.5);
  assert.deepEqual(invoiceTotals(invoiceFromProject(project)),{net:620,vat:117.8,total:737.8});
  rate.name='Hourly rate';
  assert.equal(formatFormula(value(items,0,2).formula,tables,items.id),"=ROUND(B1 * 'Hourly rate'!C1, 2)");
  assert.deepEqual(readProject(JSON.stringify(project)),project);
});
test('minute billing rounds once at the cent, and XML retains the hourly price basis',()=>{
  const {project,rate,items}=setup();
  for(const row of items.rows.slice(1,6)){
    for(const c of items.columns)row.cells[c.id]={value:''};
  }
  value(items,0,1).value='0h 1m';value(rate,0,2).value=999.99;
  const invoice=invoiceFromProject(project);
  assert.equal(lineNetCents(1,999.99,60),1667n);
  assert.deepEqual(invoiceTotals(invoice),{net:16.67,vat:3.17,total:19.84});
  assert.deepEqual(validateInvoice(invoice),[]);
  const xml=buildXRechnung(invoice);
  assert.match(xml,/<cbc:InvoicedQuantity unitCode="MIN">1</);
  assert.match(xml,/<cbc:PriceAmount currencyID="EUR">999.99</);
  assert.match(xml,/<cbc:BaseQuantity unitCode="MIN">60</);
  assert.match(xml,/<cbc:PayableAmount currencyID="EUR">19.84</);
  const signed=canonicalInvoicePayload(invoice);
  invoice.lines[0].priceBaseQuantity=30;
  assert.notEqual(canonicalInvoicePayload(invoice),signed);
  invoice.lines[0].priceBaseQuantity=0;
  assert.ok(validateInvoice(invoice).some(error=>error.includes('base quantity')));
});
test('new invoices have the hourly layout and empty work rows; new rows share the rate',()=>{
  const project=createProject(),items=tableFrames(project).find(t=>t.name==='Items');
  assert.equal(items.rows.length,4);
  assert.equal(items.billing,undefined);assert.equal(items.invoiceItems,undefined);
  assert.equal(items.columns.some(c=>c.role),false);
  assert.equal(formatFormula(value(items,3,2).formula,tableFrames(project),items.id),'=ROUND(C2 + C3, 2)');
  assert.deepEqual(invoiceFromProject(project).lines,[]);
  value(items,0,0).value='Work';value(items,0,1).value='2:45h';
  assert.deepEqual(invoiceTotals(invoiceFromProject(project)),{net:165,vat:31.35,total:196.35});
  value(items,0,1).value='2h 99m';
  assert.throws(()=>invoiceFromProject(project),/#VALUE!/);
});
test('hourly rate references report missing cells and cycles',()=>{
  const {project,rate,items,tables}=setup();
  value(rate,0,2).formula=compileFormula('=Items!C1',tables,rate.id);
  assert.throws(()=>invoiceFromProject(project),/#CYCLE!/);
  delete value(rate,0,2).formula;
  rate.columns.pop();
  assert.throws(()=>invoiceFromProject(project),/#REF!/);
});
test('a blank hourly rate is an error, while flat-fee-only invoices need no rate',()=>{
  const {project,rate,items}=setup();
  value(rate,0,2).value='';
  assert.throws(()=>invoiceFromProject(project),/hourly rate/);
  for(const row of items.rows.slice(0,5))for(const c of items.columns)row.cells[c.id]={value:''};
  project.pages[0].frames=project.pages[0].frames.filter(frame=>frame!==rate);
  assert.deepEqual(invoiceTotals(invoiceFromProject(project)),{net:20,vat:3.8,total:23.8});
});

test('older hourly tables become regular editable rows once, preserving fixed fees and totals',()=>{
  const {project,items,tables}=setup();
  delete project.exportSources;
  Object.assign(items,{invoiceItems:true,billing:'hourly',showTotals:true,taxRate:19,
    hourlyRate:{value:'',formula:compileFormula('=Rates!C1',tables,items.id)}});
  items.columns.forEach((column,i)=>column.role=['description','duration','displayNet'][i]);
  items.rows.length=6;
  for(let i=0;i<5;i++)delete value(items,i,2).formula;
  items.rows[5].billing='flat';
  project.pages[0].frames[0].text='Due {{total}}';
  const restored=readProject(JSON.stringify(project));
  const [rates,work]=tableFrames(restored);
  assert.equal(work.rows.length,9);
  assert.equal(work.invoiceItems,undefined);
  assert.equal(work.rows[5].billing,undefined);
  assert.equal(value(work,5,2).value,20);
  assert.equal(restored.pages[0].frames[0].text,'Due {{=Items!C9}}');
  assert.deepEqual(restored,readProject(JSON.stringify(restored)));
  assert.equal(invoiceTotals(invoiceFromProject(restored)).total,499.8);
  value(rates,0,2).value=90;
  assert.equal(invoiceTotals(invoiceFromProject(restored)).total,737.8);
});

test('adding work before and after the first row expands adjacent spreadsheet sums',()=>{
  const project=createProject(),tables=tableFrames(project),items=tables.find(t=>t.name==='Items');
  insertRow(items,0,true,'first');
  insertRow(items,1,false,'last');
  for(let i=0;i<3;i++){
    value(items,i,0).value='Design';
    value(items,i,1).value='30m';
    assert.equal(formatFormula(value(items,i,2).formula,tables,items.id),'=ROUND(B'+(i+1)+' * Rates!C1, 2)');
  }
  assert.equal(formatFormula(value(items,3,2).formula,tables,items.id),'=SUM(C1:C3)');
  assert.equal(invoiceTotals(invoiceFromProject(project)).total,107.1);
});

test('XML follows linked columns after layout edits and ignores unrelated totals',()=>{
  const {project,items}=setup();
  const original=buildXRechnung(invoiceFromProject(project));
  items.name='Work';
  items.columns.reverse();
  project.pages[0].frames.push(makeTable('Items',20,20,90,20,['Label','Total'],[['Total',12345]]));
  const restored=readProject(JSON.stringify(project));
  assert.equal(buildXRechnung(invoiceFromProject(restored)),original);
});

test('export checks the visible totals and respects edited net amounts and VAT formulas',()=>{
  const {project,items,tables}=setup();
  items.rows[0].cells[items.columns[2].id]={value:100};
  value(items,7,2).formula=compileFormula('=ROUND(C7*7%,2)',tables,items.id);
  const invoice=invoiceFromProject(project);
  assert.equal(invoice.lines[0].unitPrice,100);
  assert.equal(invoice.lines[0].unitCode,'C62');
  assert.equal(invoice.lines[0].taxRate,7);
  assert.equal(invoiceTotals(invoice).total,422.65);
  value(items,8,2).formula=compileFormula('=C7',tables,items.id);
  assert.throws(()=>invoiceFromProject(project),/Check the total/);
});

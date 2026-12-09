import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,readProject,tableFrames} from '../src/model.js';
import {invoiceFromProject,invoiceTotals} from '../src/invoice.js';
import {buildXRechnung} from '../src/xrechnung.js';

test('sample round-trips through native JSON and visual totals agree with XML',()=>{
  const project=createProject(true);
  assert.deepEqual(readProject(JSON.stringify(project)),project);
  const invoice=invoiceFromProject(project);
  assert.deepEqual(invoiceTotals(invoice),{net:800,vat:152,total:952});
  assert.match(buildXRechnung(invoice),/<cbc:PayableAmount currencyID="EUR">952.00</);
});
test('refuses invalid imported geometry or HTML-like frame types',()=>{
  const project=createProject(true);project.pages[0].frames[0].type='script';
  assert.throws(()=>readProject(JSON.stringify(project)),/frame type/);
  project.pages[0].frames[0].type='text';project.pages[0].frames[0].x=500;
  assert.throws(()=>readProject(JSON.stringify(project)),/geometry/);
});
test('tables keep the typed invoice mapping even when extra columns are present',()=>{
  const project=createProject(true);const [table]=tableFrames(project);
  table.columns.unshift({id:'extra',label:'Notes'});
  table.rows.forEach(r=>r.cells.extra={value:'internal'});
  assert.equal(invoiceFromProject(project).lines[0].description,'Visual identity and layout');
  assert.equal(invoiceFromProject(project).lines[0].unitPrice,620);
});

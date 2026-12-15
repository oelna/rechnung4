import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createProject,makeTable,readProject,tableFrames} from '../src/model.js';
import { compileMapping, mappingValues, vatFields } from '../src/mapping.js';
import { compileFormula, evaluateFormula } from '../src/formulas.js';
import {invoiceFromProject,invoiceTotals} from '../src/invoice.js';
import {defaultAmount} from '../src/spreadsheet.js';
import {canonicalInvoicePayload} from '../src/signing.js';

test('VAT shortcodes expose manual rates without assuming a rate for automatic or mixed groups', () => {
	const project = createProject(true);
	const tables = tableFrames(project);
	const values = { description: 'Items!A1', amount: 'Items!C1' };
	const source = taxColumn => compileMapping({ ...values, taxColumn }, tables);
	assert.equal(vatFields(project).vatRate, '');
	project.exportSources = [source('7'), source('7%')];
	assert.deepEqual(vatFields(project), { vatRate: '7', vatRate1: '7', vatRate2: '7' });
	project.exportSources[1] = source('19');
	const fields = vatFields(project);
	assert.deepEqual(fields, { vatRate: '', vatRate1: '7', vatRate2: '19' });
	const formula = compileFormula('=ROUND(100*{{vatRate1}}% + 50*{{vatRate2}}%, 2)', tables);
	assert.equal(evaluateFormula(formula, tables, fields), 16.5);
	project.exportSources[1] = source('Items!B1');
	assert.deepEqual(vatFields(project), { vatRate: '', vatRate1: '7', vatRate2: '' });
	assert.equal(vatFields(project, ['19%', '19']).vatRate, '19');
	assert.equal(vatFields(project).vatRate, '');
});

test('editing starter references preserves hourly and flat-fee signature bytes',()=>{
  const project=createProject(true),tables=tableFrames(project);
  const original=canonicalInvoicePayload(invoiceFromProject(project));
  const values=mappingValues(project.exportSources[0],tables);
  project.exportSources=[compileMapping({...values,hourlyRate:'Rates!C1'},tables)];
  assert.equal(canonicalInvoicePayload(invoiceFromProject(project)),original);
  tables[1].name='Client work';
  tables[1].columns.reverse();
  const saved=readProject(JSON.stringify(project));
  assert.equal(mappingValues(saved.exportSources[0],tableFrames(saved)).amount,"'Client work'!A1:A6");
  assert.equal(canonicalInvoicePayload(invoiceFromProject(saved)),original);
  tables[1].rows.splice(0,1);
  assert.throws(()=>invoiceFromProject(project),/deleted/);
});

test('multiple groups, mixed VAT, horizontal ranges, shared prices and overall totals',()=>{
  const project=createProject(true);
  project.pages[0].frames.push(makeTable('Work',0,0,50,50,['A','B'],[
    ['Draft','Review'],[1,2],[50,100],[7,19],[50,171.5]
  ]));
  const tables=tableFrames(project);
  const main=compileMapping({description:'Work!A1:B1',amount:'Work!A3:B3',taxColumn:'Work!A4:B4',
    quantity:'Work!A2:B2',unitPrice:'Work!A5',total:'Work!B5'},tables);
  project.exportSources=[main];
  assert.throws(()=>invoiceFromProject(project),/Check the total/);
  const extra=compileMapping({description:'Work!A1',amount:'Work!A2',taxColumn:'7%'},tables);
  main.invoiceWide=true;
  project.exportSources.push(extra);
  assert.throws(()=>invoiceFromProject(project),/Check the total/);
  tables.at(-1).rows[4].cells[tables.at(-1).columns[1].id].value=173.57;
  const invoice=invoiceFromProject(project);
  assert.deepEqual(invoiceTotals(invoice),{net:151,vat:22.57,total:173.57});
  assert.equal(invoice.lines[1].quantity,2);
  assert.deepEqual(defaultAmount(project),main.refs.total);
});

test('mappings reject invalid cells, formulas, rectangular ranges and uneven lengths',()=>{
  const tables=tableFrames(createProject(true));
  const base={description:'Items!A1:A6',amount:'Items!C1:C6'};
  for(const override of [{amount:'Missing!A1'},{description:'Items!A1:B3'},{amount:'Items!C1:C2'},
    {total:'SUM(Items!C1:C6)'},{subtotal:'Items!C1:C2'},{quantity:'Items!B1:B6'},{taxColumn:'30'}]){
    assert.throws(()=>compileMapping({...base,...override},tables));
  }
});

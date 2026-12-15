import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createProject,duplicateProject,readProject,tableFrames} from '../src/model.js';
import {invoiceFromProject,invoiceTotals} from '../src/invoice.js';
import {buildXRechnung} from '../src/xrechnung.js';
import {importProject} from '../src/storage.js';
import {constrain} from '../src/layout.js';

test('text frames can shrink to 1 mm without changing other frame limits',()=>{
  const page={width:210,height:297};
  const rect={x:20,y:290,w:30,h:0};
  assert.equal(constrain(page,{...rect,type:'text'}).h,1);
  assert.equal(constrain(page,{...rect,type:'text',h:4.5}).h,4.5);
  assert.equal(constrain(page,{...rect,type:'table'}).h,8);
});

test('text frame colors and padding survive a project round-trip and reject invalid values', () => {
	const project = createProject(true);
	const frame = project.pages[0].frames[0];
	frame.text = '';
	frame.style.textColor = '#aABbCC';
	frame.style.backgroundColor = '#001122';
	frame.style.padding = 2.75;
	assert.deepEqual(readProject(JSON.stringify(project)), project);

	for (const [key, value] of [
		['textColor', 'red'],
		['backgroundColor', '#ab12'],
		['textColor', '#11223300'],
		['padding', -1],
		['padding', '4mm']
	]) {
		const previous = frame.style[key];
		frame.style[key] = value;
		assert.throws(() => readProject(JSON.stringify(project)), /text frame (color|padding)/);
		frame.style[key] = previous;
	}
});

test('sample round-trips through native JSON and visual totals agree with XML',()=>{
  const project=createProject(true);
  assert.deepEqual(readProject(JSON.stringify(project)),project);
  const invoice=invoiceFromProject(project);
  assert.deepEqual(invoiceTotals(invoice),{net:420,vat:79.8,total:499.8});
  assert.match(buildXRechnung(invoice),/<cbc:PayableAmount currencyID="EUR">499.80</);
});
test('duplicate invoices retain layout and references, with independent data, identity and dates',()=>{
  const source=createProject(true);
  source.createdAt=source.modifiedAt='2020-05-01T10:00:00.000Z';
  source.signature={signature:'original'};
  source.pages[0].frames[0].style.fontFamily='Georgia';
  const copy=duplicateProject(source,[source]);
  assert.notEqual(copy.id,source.id);
  assert.equal(copy.name,source.name+' copy');
  assert.equal(duplicateProject(source,[source,copy]).name,source.name+' copy 2');
  assert.ok(Date.parse(copy.createdAt)>Date.parse(source.createdAt));
  assert.equal(copy.modifiedAt,copy.createdAt);
  assert.equal(copy.signature,undefined);
  assert.equal(source.signature.signature,'original');
  assert.deepEqual(copy.pages,source.pages);
  assert.deepEqual(copy.exportSources,source.exportSources);
  assert.deepEqual(invoiceFromProject(copy),invoiceFromProject(source));
  assert.deepEqual(readProject(JSON.stringify(copy)),copy);
  copy.pages[0].frames[0].style.fontFamily='Arial';
  copy.invoice.buyer.name='New client';
  assert.equal(source.pages[0].frames[0].style.fontFamily,'Georgia');
  assert.equal(source.invoice.buyer.name,'Nordlicht Design');
  source.name='x'.repeat(160);
  const longCopy=duplicateProject(source,[source]);
  assert.equal(longCopy.name,'x'.repeat(155)+' copy');
  assert.equal(duplicateProject(source,[source,longCopy]).name,'x'.repeat(153)+' copy 2');
});
test('legacy quantity-based projects keep their layout and totals',()=>{
  const project=readProject(readFileSync(new URL('./fixtures/legacy-project.json',import.meta.url),'utf8'));
  assert.deepEqual(invoiceTotals(invoiceFromProject(project)),{net:800,vat:152,total:952});
  assert.equal(tableFrames(project)[0].columns.length,5);
});
test('creates and imports projects when crypto.randomUUID is unavailable',()=>{
  const descriptor=Object.getOwnPropertyDescriptor(crypto,'randomUUID');
  Object.defineProperty(crypto,'randomUUID',{configurable:true,value:undefined});
  try{
    const project=createProject(true),text=JSON.stringify(project);
    assert.deepEqual(readProject(text),project);
    const imported=importProject(text,[project]);
    assert.notEqual(imported.id,project.id);
    assert.match(imported.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(imported.name,project.name+' (imported copy)');
    assert.deepEqual(imported.pages,project.pages);
    assert.deepEqual(invoiceFromProject(imported),invoiceFromProject(project));
    assert.deepEqual(readProject(JSON.stringify(imported)),imported);
  }finally{
    if(descriptor)Object.defineProperty(crypto,'randomUUID',descriptor);
    else delete crypto.randomUUID;
  }
});
test('refuses invalid imported geometry or HTML-like frame types',()=>{
  const project=createProject(true);project.pages[0].frames[0].type='script';
  assert.throws(()=>readProject(JSON.stringify(project)),/frame type/);
  project.pages[0].frames[0].type='text';project.pages[0].frames[0].x=500;
  assert.throws(()=>readProject(JSON.stringify(project)),/geometry/);
});
test('export sources follow column IDs when extra columns are present',()=>{
  const project=createProject(true);const table=tableFrames(project).find(t=>t.name==='Items');
  table.columns.unshift({id:'extra',label:'Notes'});
  table.rows.forEach(r=>r.cells.extra={value:'internal'});
  assert.equal(invoiceFromProject(project).lines[0].description,'Konzept Saison 2022/23');
  assert.equal(invoiceFromProject(project).lines[0].unitPrice,60);
});
test('frame fonts, edited headings and row dividers round-trip without changing invoice data',()=>{
  const project=createProject(true),invoice=invoiceFromProject(project),table=tableFrames(project).find(t=>t.name==='Items');
  project.pages[0].frames[0].style.fontFamily='"Avenir Next", sans-serif';
  table.style.fontFamily='Georgia, serif';
  table.columns[0].label='Services & design';
  table.rows[0].divider={top:true,bottom:false,width:1.5};
  table.rows[1].divider={top:false,bottom:true,width:.5};
  const restored=readProject(JSON.stringify(project));
  assert.deepEqual(restored,project);
  assert.deepEqual(invoiceFromProject(restored),invoice);
});
test('existing projects without font or divider settings remain readable',()=>{
  const project=createProject(true);
  for(const frame of project.pages[0].frames){
    if(frame.type==='text')delete frame.style.fontFamily;
    else delete frame.style;
  }
  assert.deepEqual(readProject(JSON.stringify(project)),project);
});
test('rejects invalid imported fonts and row dividers',()=>{
  const project=createProject(true),[table]=tableFrames(project);
  for(const fontFamily of [42,'',' '.repeat(2),'a'.repeat(501)]){
    table.style.fontFamily=fontFamily;
    assert.throws(()=>readProject(JSON.stringify(project)),/font family/);
  }
  delete table.style;
  for(const divider of [null,{top:'yes',bottom:false,width:1},{top:true,bottom:false,width:-1},{top:true,bottom:false,width:11}]){
    table.rows[0].divider=divider;
    assert.throws(()=>readProject(JSON.stringify(project)),/row divider/);
  }
});

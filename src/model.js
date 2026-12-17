import {validSource} from './mapping.js';
import {addSummary, migrateTables} from './spreadsheet.js';
import {compileFormula} from './formulas.js';
export function id(){
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
  // getRandomValues is also available on HTTP origins where randomUUID is not.
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&0x0f)|0x40;
  bytes[8]=(bytes[8]&0x3f)|0x80;
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export const maxFramesPerPage = 250;
export const formats = {A4:[210,297], A5:[148,210], A3:[297,420], Letter:[215.9,279.4]};
export const partyFields = {name:'Legal name',street:'Street and number',city:'City',postcode:'Postal code',country:'Country code',email:'Email',endpoint:'Electronic address',endpointScheme:'Address scheme',vatId:'VAT ID',taxId:'Tax number',registrationId:'Legal registration ID',identifier:'Seller identifier',contactName:'Contact person',phone:'Telephone',iban:'IBAN',bic:'BIC'};
export const invoiceFields = {number:'Invoice number',issueDate:'Issue date',dueDate:'Due date',deliveryDate:'Supply or service date',buyerReference:'Buyer reference'};
const today = () => new Date().toISOString().slice(0,10);
const blankParty = () => ({...Object.fromEntries(Object.keys(partyFields).map(k=>[k,''])),country:'DE',endpointScheme:'EM'});
export function makePage(size='A4') {const [width,height]=formats[size];return {id:id(),width,height,frames:[]};}
export const defaultFontFamily = type => type==='signature'?'ui-monospace, monospace':'Arial, sans-serif';
export const defaultTextColor = '#252730';
export const isRGBColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

// Keep the inset inside the frame even when a resize makes it smaller.
export function textPadding(frame) {
	return Math.min(frame.style.padding ?? 0, frame.w / 2, frame.h / 2);
}

const base = (type,name,x,y,w,h) => ({id:id(),type,name,x,y,w,h,style:{fontFamily:defaultFontFamily(type)}});
export function makeText(name='Text',text='',x=20,y=20,w=95,h=23,style={}) {return {...base('text',name,x,y,w,h),text,style:{fontFamily:defaultFontFamily('text'),size:11,bold:false,italic:false,align:'left',...style}};}
export function makeTable(name='Table',x=20,y=80,w=170,h=50,labels=['Item','Value'],values=[['','']]) {
  const columns=labels.map(label=>({id:id(),label}));
  const rows=values.map(row=>({id:id(),cells:Object.fromEntries(columns.map((c,i)=>[c.id,{value:row[i]??''}]))}));
  return {...base('table',name,x,y,w,h),columns,rows};
}
export function makeFrame(type,name){
  if(type==='signature'){
		const frame = base(type, name, 20, 231, 170, 8);
		Object.assign(frame.style, { size: 6, lineHeight: 1.15 });
    return {...frame,includeProof:true,bindings:{}};
  }
  return {...base(type,name,20,180,35,35),bindings:{}};
}
function projectIdentity(name){
  const now=new Date().toISOString();
  return {id:id(),name,createdAt:now,modifiedAt:now};
}
export function duplicateProject(source,projects){
  const names=new Set(projects.map(p=>p.name));
  const base=source.name.trimEnd()||'Untitled invoice';
  // Reserve room for the suffix within the project name field's 160-character limit.
  const withSuffix=suffix=>base.slice(0,160-suffix.length).trimEnd()+suffix;
  let name=withSuffix(' copy');
  for(let n=2;names.has(name);n++)name=withSuffix(' copy '+n);
  // Keep the internal IDs that formulas and mappings reference within this document.
  const copy=structuredClone(source);
  delete copy.signature;
  return Object.assign(copy,projectIdentity(name));
}
export function createProject(demo=false) {
  const page=makePage();
  const project={version:1,...projectIdentity(demo?'Studio invoice · sample':'Untitled invoice'),pages:[page],invoice:{number:demo?'INV-2026-001':'',issueDate:today(),dueDate:'',deliveryDate:'',buyerReference:'',currency:'EUR',seller:blankParty(),buyer:blankParty()}};
  if(demo){
    Object.assign(project.invoice,{issueDate:'2026-12-06',deliveryDate:'2026-12-03',dueDate:'2027-01-05',buyerReference:'STUDIO-2026'});
    Object.assign(project.invoice.seller,{name:'Studio Linden',street:'Lindenstraße 12',city:'Mannheim',postcode:'68163',email:'studio@example.com',endpoint:'studio@example.com',vatId:'DE123456789',contactName:'Studio Linden',phone:'+49 621 000000',iban:'DE89370400440532013000'});
    Object.assign(project.invoice.buyer,{name:'Nordlicht Design',street:'Hafenstraße 4',city:'Hamburg',postcode:'20457',email:'buyer@example.com',endpoint:'buyer@example.com'});
  }
  const rate=makeTable('Rates',20,130,170,9,['Label','Duration','Hourly rate'],[['Stundenansatz','',60]]);
  rate.showHeader=false;
  rate.style={fontFamily:'ui-monospace, monospace',size:11};
  rate.columns.forEach((column,index)=>Object.assign(column,{width:[68,16,16][index],align:index?'right':'left'}));
  rate.columns[2].format='currency';
  rate.rows[0].bold=true;
  rate.rows[0].divider={top:false,bottom:true,width:.5};
  const items=makeTable('Items',20,139,170,91,['Leistung','Dauer','Netto'],demo?[
    ['Konzept Saison 2022/23','2h 5m',''],
    ['Aktualisierung Website','1h 45m',''],
    ['Aktualisierung Flyer','0h 45m',''],
    ['Aktualisierung Plakat','0h 20m',''],
    ['Aktualisierung Pressematerialien','1h 45m',''],
    ['Korrekturrunde pauschal','',20]
  ]:[['','','']]);
  items.showHeader=false;
  items.style={...rate.style};
  items.columns.forEach((column,index)=>Object.assign(column,{width:[68,16,16][index],align:index?'right':'left'}));
  items.columns[2].format='currency';
  const [description,duration,amount]=items.columns.map(c=>c.id);
  const formula=text=>compileFormula(text,[rate,items],items.id);
  items.rows.forEach((row,i)=>{
    row.divider={top:false,bottom:false,width:.5};
    if(row.cells[amount].value==='')row.cells[amount].formula=formula('=ROUND(B'+(i+1)+'*Rates!C1, 2)');
  });
  const source={tableId:items.id,description,duration,amount,taxRate:19};
  addSummary(items,source,id);
  project.exportSources=[source];
  page.frames.push(
      makeText('Studio',demo?'STUDIO LINDEN\nDesign & direction':'{{seller.name}}\n{{seller.street}}\n{{seller.postcode}} {{seller.city}}',20,18,85,24,{size:11,bold:true}),
      makeText('Edition','RECHNUNG  /  {{number}}',135,18,55,10,{size:9,align:'right'}),
      makeText('Invoice title','Rechnung',20,51,170,24,{size:39,bold:true}),
      makeText('Invoice information','{{number}}  ·  Rechnungsdatum {{issueDate}}',20,78,170,12,{size:11}),
      makeText('Client address','RECHNUNG AN\n{{buyer.name}}\n{{buyer.street}}\n{{buyer.postcode}} {{buyer.city}}',20,98,90,30,{size:10}),
      rate,items,
      makeText('Payment details','**Bankverbindung**\n{{seller.name}}\n{{seller.iban}}',20,246,110,24,{size:10}),
      makeText('Footer','{{seller.name}}  /  {{number}}',20,276,170,8,{size:8})
    );
  return project;
}
export function tableFrames(project) {return project.pages.flatMap(p=>p.frames).filter(f=>f.type==='table');}
export function uniqueTableName(project) {const names=new Set(tableFrames(project).map(f=>f.name.toLowerCase()));let i=1;while(names.has('table '+i))i++;return 'Table '+i;}

function requireCondition(condition, message){if(!condition)throw Error(message);}
const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
export function readProject(text){
  if(text.length>8_000_000)throw Error('Project exceeds the 8 MB import limit.');
  const p=JSON.parse(text);
  requireCondition(p?.version===1&&typeof p.name==='string'&&Array.isArray(p.pages)&&p.pages.length>0&&p.pages.length<=100,'Not a supported Invoice Studio project.');
  const ids=new Set();
  const validId=value=>{requireCondition(typeof value==='string'&&/^[\w-]{1,80}$/.test(value)&&!ids.has(value),'An object identifier is invalid or duplicated.');ids.add(value);};
  validId(p.id);
  const knownTypes=new Set(['text','table','girocode','signature']);
  for(const page of p.pages){
    validId(page.id);
		requireCondition(
			finite(page.width, 50, 1000) && finite(page.height, 50, 1000) &&
			Array.isArray(page.frames) && page.frames.length <= maxFramesPerPage,
			'Invalid page size or frames.'
		);
    for(const f of page.frames){
      validId(f.id);
      if(f.type==='girocode'&&f.quietZone!==undefined)requireCondition(typeof f.quietZone==='boolean','Invalid Girocode safe zone setting.');
      if(f.type==='signature'&&f.includeProof!==undefined)requireCondition(typeof f.includeProof==='boolean','Invalid signature display setting.');
      requireCondition(knownTypes.has(f.type)&&typeof f.name==='string'&&finite(f.x,0,1000)&&finite(f.y,0,1000)&&finite(f.w,1,1000)&&finite(f.h,1,1000)&&f.w<=page.width&&f.h<=page.height&&f.x+f.w<=page.width+0.001&&f.y+f.h<=page.height+0.001,'Invalid frame type or geometry.');
      if(f.style!==undefined){
        requireCondition(f.style&&typeof f.style==='object'&&!Array.isArray(f.style),'Invalid frame style.');
        if(f.style.lineHeight!==undefined)requireCondition(finite(f.style.lineHeight,.5,5),'Invalid frame line height.');
        if(f.style.fontFamily!==undefined)requireCondition(typeof f.style.fontFamily==='string'&&f.style.fontFamily.trim().length>0&&f.style.fontFamily.length<=500,'Invalid font family.');
      }
			if (f.type === 'text') {
				const {style} = f;
				requireCondition(
					typeof f.text === 'string' && style && finite(style.size, 6, 96) &&
					['left', 'center', 'right'].includes(style.align),
					'Invalid text frame.'
				);
				for (const key of ['textColor', 'backgroundColor']) {
					if (style[key] !== undefined) {
						requireCondition(isRGBColor(style[key]), 'Invalid text frame color. Use #RRGGBB.');
					}
				}
				if (style.padding !== undefined) {
					requireCondition(finite(style.padding, 0, 500), 'Invalid text frame padding.');
				}
			}
      if(f.type==='table'){
        if(f.style?.size!==undefined)requireCondition(finite(f.style.size,6,96),'Invalid table font size.');
        if(f.billing!==undefined)requireCondition(['quantity','hourly'].includes(f.billing),'Invalid billing mode.');
        for(const key of ['showHeader','showTotals'])if(f[key]!==undefined)requireCondition(typeof f[key]==='boolean','Invalid table display setting.');
        if(f.taxRate!==undefined)requireCondition(finite(f.taxRate,0,100),'Invalid table VAT rate.');
        if(f.hourlyRate!==undefined)requireCondition(f.hourlyRate&&['string','number'].includes(typeof f.hourlyRate.value),'Invalid hourly rate.');
        requireCondition(Array.isArray(f.columns)&&f.columns.length>=1&&f.columns.length<=52&&Array.isArray(f.rows)&&f.rows.length>=1&&f.rows.length<=503,'Invalid table size.');
        for(const c of f.columns){
          validId(c.id);requireCondition(typeof c.label==='string','Invalid column header.');
          if(c.format!==undefined)requireCondition(['plain','currency','duration'].includes(c.format),'Invalid column format.');
          if(c.align!==undefined)requireCondition(['left','center','right'].includes(c.align),'Invalid column alignment.');
        }
        for(const r of f.rows){
          validId(r.id);requireCondition(r.cells&&typeof r.cells==='object','Invalid table row.');
          if(r.billing!==undefined)requireCondition(['hourly','flat'].includes(r.billing),'Invalid row billing mode.');
          if(r.spaceAfter!==undefined)requireCondition(finite(r.spaceAfter,0,100),'Invalid row spacing.');
          if(r.divider!==undefined)requireCondition(r.divider&&typeof r.divider.top==='boolean'&&typeof r.divider.bottom==='boolean'&&finite(r.divider.width,.1,10),'Invalid row divider.');
          for(const c of f.columns){const cell=r.cells[c.id];requireCondition(cell&&['string','number'].includes(typeof cell.value),'Invalid cell.');}
        }
      }
    }
  }
  const i=p.invoice;
  requireCondition(i&&typeof i==='object'&&i.currency==='EUR'&&Object.keys(invoiceFields).every(k=>typeof i[k]==='string'),'Invalid invoice data or unsupported currency.');
  for(const party of [i.seller,i.buyer]){
    if(party && typeof party==="object" && party.identifier===undefined)party.identifier="";
    requireCondition(party&&Object.keys(partyFields).every(k=>typeof party[k]==='string'),'Invalid supplier or buyer data.');
  }
  if(p.exportSources!==undefined)requireCondition(Array.isArray(p.exportSources)&&p.exportSources.every(validSource),'Invalid export sources.');
	if (p.signingTemplate !== undefined) {
		requireCondition(typeof p.signingTemplate?.text === 'string', 'Invalid signing template.');
	}
  migrateTables(p,id);
  return p;
}

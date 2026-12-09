export const id = () => crypto.randomUUID();
export const formats = {A4:[210,297], A5:[148,210], A3:[297,420], Letter:[215.9,279.4]};
export const partyFields = {name:'Legal name',street:'Street and number',city:'City',postcode:'Postal code',country:'Country code',email:'Email',endpoint:'Electronic address',endpointScheme:'Address scheme code',vatId:'VAT ID',taxId:'Tax number',registrationId:'Legal registration ID',contactName:'Contact person',phone:'Telephone',iban:'IBAN',bic:'BIC'};
export const invoiceFields = {number:'Invoice number',issueDate:'Issue date',dueDate:'Due date',deliveryDate:'Supply or service date',buyerReference:'Buyer reference'};
const today = () => new Date().toISOString().slice(0,10);
const blankParty = () => ({...Object.fromEntries(Object.keys(partyFields).map(k=>[k,''])),country:'DE',endpointScheme:'EM'});
export function makePage(size='A4') {const [width,height]=formats[size];return {id:id(),width,height,frames:[]};}
const base = (type,name,x,y,w,h) => ({id:id(),type,name,x,y,w,h});
export function makeText(name='Text',text='',x=20,y=20,w=95,h=23,style={}) {return {...base('text',name,x,y,w,h),text,style:{size:11,bold:false,italic:false,align:'left',...style}};}
export function makeTable(name='Table',x=20,y=80,w=170,h=50,labels=['Item','Value'],values=[['','']],roles=[]) {
  const columns=labels.map((label,i)=>({id:id(),label,...(roles[i]?{role:roles[i]}:{})}));
  const rows=values.map(row=>({id:id(),cells:Object.fromEntries(columns.map((c,i)=>[c.id,{value:row[i]??''}]))}));
  return {...base('table',name,x,y,w,h),columns,rows};
}
export function makeFrame(type,name){return {...base(type,name,20,180,type==='girocode'?35:160,type==='girocode'?35:24),bindings:{}};}
export function createProject(demo=false) {
  const page=makePage();
  const project={version:1,id:id(),name:demo?'Studio invoice · sample':'Untitled invoice',pages:[page],invoice:{number:demo?'INV-2026-001':'',issueDate:today(),dueDate:'',deliveryDate:'',buyerReference:'',currency:'EUR',seller:blankParty(),buyer:blankParty()}};
  if(demo){
    Object.assign(project.invoice,{issueDate:'2026-12-06',deliveryDate:'2026-12-03',dueDate:'2027-01-05',buyerReference:'STUDIO-2026'});
    Object.assign(project.invoice.seller,{name:'Studio Linden',street:'Lindenstraße 12',city:'Mannheim',postcode:'68163',email:'studio@example.com',endpoint:'studio@example.com',vatId:'DE123456789',contactName:'Studio Linden',phone:'+49 621 000000',iban:'DE89370400440532013000'});
    Object.assign(project.invoice.buyer,{name:'Nordlicht Design',street:'Hafenstraße 4',city:'Hamburg',postcode:'20457',email:'buyer@example.com',endpoint:'buyer@example.com'});
    page.frames.push(
      makeText('Studio','STUDIO LINDEN\nDesign & direction',20,18,85,24,{size:11,bold:true}),
      makeText('Edition','INVOICE  /  001',135,18,55,10,{size:9,align:'right'}),
      makeText('Invoice title','Invoice',20,51,170,24,{size:39,bold:true}),
      makeText('Invoice information','{{number}}  ·  Issued {{issueDate}}',20,78,170,12,{size:11}),
      makeText('Client address','BILL TO\n{{buyer.name}}\n{{buyer.street}}\n{{buyer.postcode}} {{buyer.city}}',20,98,90,30,{size:10}),
      makeTable('Items',20,138,170,42,['Description','Qty','Unit price','VAT %','Net €'],[['Visual identity and layout',1,620,19,''],['Production files',2,90,19,'']],['description','quantity','unitPrice','taxRate','displayNet']),
      makeText('Totals','Net  {{net}}\nVAT  {{vat}}\n**Total EUR  {{total}}**',108,191,82,30,{size:14,align:'right'}),
      makeText('Payment details','**Bank transfer**\n{{seller.name}}\n{{seller.iban}}',20,246,110,24,{size:10}),
      makeText('Footer','STUDIO LINDEN  /  {{number}}',20,276,170,8,{size:8})
    );
    const table=page.frames.find(f=>f.type==='table');
    table.invoiceItems=true;
    table.columns.forEach((column,index)=>column.width=[42,11,17,12,18][index]);
  }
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
    requireCondition(finite(page.width,50,1000)&&finite(page.height,50,1000)&&Array.isArray(page.frames)&&page.frames.length<=250,'Invalid page size or frames.');
    for(const f of page.frames){
      validId(f.id);
      requireCondition(knownTypes.has(f.type)&&typeof f.name==='string'&&finite(f.x,0,1000)&&finite(f.y,0,1000)&&finite(f.w,1,1000)&&finite(f.h,1,1000)&&f.w<=page.width&&f.h<=page.height&&f.x+f.w<=page.width+0.001&&f.y+f.h<=page.height+0.001,'Invalid frame type or geometry.');
      if(f.type==='text')requireCondition(typeof f.text==='string'&&f.style&&finite(f.style.size,6,96)&&['left','center','right'].includes(f.style.align),'Invalid text frame.');
      if(f.type==='table'){
        requireCondition(Array.isArray(f.columns)&&f.columns.length>=1&&f.columns.length<=52&&Array.isArray(f.rows)&&f.rows.length>=1&&f.rows.length<=500,'Invalid table size.');
        for(const c of f.columns){validId(c.id);requireCondition(typeof c.label==='string','Invalid column header.');}
        for(const r of f.rows){validId(r.id);requireCondition(r.cells&&typeof r.cells==='object','Invalid table row.');for(const c of f.columns){const cell=r.cells[c.id];requireCondition(cell&&['string','number'].includes(typeof cell.value),'Invalid cell.');}}
      }
    }
  }
  const i=p.invoice;
  requireCondition(i&&typeof i==='object'&&i.currency==='EUR'&&Object.keys(invoiceFields).every(k=>typeof i[k]==='string'),'Invalid invoice data or unsupported currency.');
  for(const party of [i.seller,i.buyer])requireCondition(party&&Object.keys(partyFields).every(k=>typeof party[k]==='string'),'Invalid supplier or buyer data.');
  return p;
}

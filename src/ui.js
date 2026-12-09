import {id, formats, partyFields, invoiceFields, makePage, makeText, makeTable, makeFrame, createProject, tableFrames, uniqueTableName} from './model.js';
import {loadProjects,saveProjects,importProject,download} from './storage.js';
import {bindFrameDrag,position,constrain,setupPrint,clamp} from './layout.js';
import {compileFormula,formatFormula,evaluateCell} from './formulas.js';
import {invoiceFromProject,invoiceTotals,invoiceNumber} from './invoice.js';
import {lineNetCents,centsNumber} from './money.js';

const $=(s,node=document)=>node.querySelector(s);
const el=(tag,attrs={},...children)=>{
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
    else if(k==='class')e.className=v;
    else if(k==='checked')e.checked=v;
    else if(k==='value')e.value=v;
    else if(k==='disabled')e.disabled=v;
    else e.setAttribute(k,v);
  }
  e.append(...children.filter(c=>c!==null&&c!==undefined));return e;
};
const icon=name=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS(s.namespaceURI,'use');s.setAttribute('aria-hidden','true');u.setAttribute('href','#i-'+name);s.append(u);return s;};
const btn=(text,action,attrs={})=>el('button',{type:'button',onclick:action,...attrs},text);
const group=(title,...children)=>el('section',{class:'property-group'},el('h3',{},title),...children);
const row=(...children)=>el('div',{class:'btn-row'},...children);
const cols=(...children)=>el('div',{class:'cols'},...children);
const ctrl=(label,input)=>el('label',{class:'field'},label,input);
const input=(label,value,update,opts={})=>ctrl(label,el('input',{...opts,value,onchange:e=>update(e.target.value)}));
const dropdown=(label,choices,value,update)=>{
  const select=el('select',{onchange:e=>update(e.target.value)},...choices.map(([v,t])=>el('option',{value:v},t)));select.value=value;return ctrl(label,select);
};
const check=(label,checked,change)=>el('label',{class:'field-inline'},el('input',{type:'checkbox',checked,onchange:e=>change(e.target.checked)}),label);
const status=(text,bad=false)=>{$('#status').textContent=text;$('#status').classList.toggle('bad',bad);};
const iconType={text:'text',table:'table',girocode:'qr',signature:'sign'};
const types={text:'Text frame',table:'Table frame',girocode:'Girocode frame',signature:'Signature frame'};
const sample=()=>createProject(true);
let projects, storageError;
try{projects=loadProjects();}catch(e){projects=[];storageError=e.message;}
if(!projects.length)projects=[sample()];
let activeId;try{activeId=localStorage.getItem('invoice-studio:active');}catch{}
let project=projects.find(p=>p.id===activeId)||projects[0];
let page=project.pages[0], selected=null, cellSelection=null, zoom=.7, signatureStatus='', keys=null;
let payment=null, signing=null, xml=null;
const money=x=>Number(x).toLocaleString('en-IE',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false});
const serial=()=>invoiceFromProject(project);
const getTotals=()=>invoiceTotals(serial());
const safeName=()=> (project.invoice.number||project.name||'invoice').replace(/[^\p{L}\p{N}_.-]+/gu,'-').slice(0,100);
function persist(msg='Saved in this browser'){
  try {
    if(storageError){status('Existing browser storage could not be read. Export this project to save changes.',true);return;}
    saveProjects(projects);localStorage.setItem('invoice-studio:active',project.id);status(msg);
  }catch(e){status('Could not save. Export JSON to keep your changes. '+e.message,true);}
}
function change(msg){if(project.signature)signatureStatus='';persist(msg);draw();if(project.signature)checkSignature();}
function select(p,frame=null,cell=null,keepScroll=false){
  page=p;selected=frame;cellSelection=cell;draw();
  if(!keepScroll)document.getElementById('slot-'+p.id)?.scrollIntoView({block:'nearest'});
}
function pickProject(p){project=p;page=p.pages[0];selected=null;cellSelection=null;signatureStatus='';change('Opened '+p.name);}
function newFrame(type){
  let f;
  if(type==='text')f=makeText('Text frame','Edit this text in Properties.',16,26,82,27);
  else if(type==='table')f=makeTable(uniqueTableName(project),16,60,Math.min(172,page.width-16),40);
  else f=makeFrame(type,types[type].replace(' frame',''));
  Object.assign(f,constrain(page,f));page.frames.push(f);selected=f;cellSelection=null;change('Added '+types[type].toLowerCase());
  document.querySelector('.frame.selected')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function draw(){
  $('#project-name').value=project.name;
  $('#metrics').textContent=project.pages.length+' '+(project.pages.length===1?'page':'pages')+'  ·  EUR';
  const fit=Object.entries(formats).find(([,v])=>v[0]===page.width&&v[1]===page.height)?.[0]||'Custom';
  $('#format-caption').textContent=fit+'  ·  '+page.width+' × '+page.height+' mm';
  drawStructure();drawCanvas();drawProperties();
}
function drawStructure(){
  $('#pages').replaceChildren(...project.pages.map((p,i)=>btn(
    el('span',{class:'thumb'},String(i+1)),()=>select(p),{'aria-current':p===page,'aria-label':'Select page '+(i+1)}
  )));
  [...$('#pages').children].forEach((b,i)=>b.append(el('span',{},'Page '+(i+1))));
  $('#layers').replaceChildren(...[...page.frames].reverse().map(f=>btn(
    icon(iconType[f.type]),()=>select(page,f),{'aria-current':f===selected,'aria-label':'Select layer '+f.name}
  )));
  [...$('#layers').children].forEach((b,i)=>b.append(el('span',{},page.frames.at(-i-1).name)));
}
function resolveTemplate(text){
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g,(_,key)=>{
    if(['net','vat','total'].includes(key)){try{return money(getTotals()[key]);}catch{return '⚠';}}
    if(!/^((seller|buyer)\.)?[a-zA-Z]+$/.test(key))return '';
    let current=project.invoice;for(const part of key.split('.'))current=current&&Object.hasOwn(current,part)?current[part]:undefined;
    return typeof current==='string'?current:'';
  });
}
function renderText(frame){
  const node=el('div',{class:'frame-content frame-text'});
  node.style.fontSize=frame.style.size+'pt';
  node.style.fontWeight=frame.style.bold?'700':'400';
  node.style.fontStyle=frame.style.italic?'italic':'normal';
  node.style.textAlign=frame.style.align;
  // Format explicit markers before substituting invoice fields, so fields are never markup.
  for(const part of frame.text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/)){
    if(part.startsWith('**')&&part.endsWith('**')&&part.length>4)node.append(el('strong',{},resolveTemplate(part.slice(2,-2))));
    else if(part.startsWith('*')&&part.endsWith('*')&&part.length>2)node.append(el('em',{},resolveTemplate(part.slice(1,-1))));
    else node.append(resolveTemplate(part));
  }
  return node;
}
function cellText(table,r,c,tables){
  if(table.invoiceItems&&c.role==='displayNet'&&!r.cells[c.id].formula&&r.cells[c.id].value===''){
    const lookup=role=>table.columns.find(x=>x.role===role);
    const q=lookup('quantity'),p=lookup('unitPrice');
    try{if(q&&p){
      const qty=evaluateCell(tables,table.id,r.id,q.id),price=evaluateCell(tables,table.id,r.id,p.id);
      if(qty!==''&&price!==''){
        return money(centsNumber(lineNetCents(invoiceNumber(qty),invoiceNumber(price))));
      }
    }}catch(e){return e.code||'#VALUE!';}
  }
  try{return String(evaluateCell(tables,table.id,r.id,c.id));}catch(e){return e.code||'#VALUE!';}
}
function renderTable(frame,p,tables){
  const body=el('tbody',{},...frame.rows.map(r=>el('tr',{},...frame.columns.map(c=>{
    const active=selected===frame&&cellSelection?.row===r.id&&cellSelection?.col===c.id;
    const value=cellText(frame,r,c,tables);
    const td=el('td',{'data-selected':active,title:value,onclick:e=>{e.stopPropagation();if(!active)select(p,frame,{row:r.id,col:c.id},true);},tabindex:0},value||'\u00a0');
    td.setAttribute('aria-label',c.label+' row '+(frame.rows.indexOf(r)+1));
    td.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(p,frame,{row:r.id,col:c.id},true);$('#cell-entry')?.focus();}});
    td.addEventListener('dblclick',e=>{e.stopPropagation();$('#cell-entry')?.focus();$('#cell-entry')?.select();});
    return td;
  }))));
  const weights=frame.columns.map(c=>Number.isFinite(c.width)?clamp(c.width,1,100):100/frame.columns.length);
  const sum=weights.reduce((a,b)=>a+b,0);
  const widths=el('colgroup',{},...weights.map(n=>el('col',{style:'width:'+(100*n/sum)+'%'})));
  return el('div',{class:'frame-content'},el('table',{'aria-label':frame.name},widths,el('thead',{},el('tr',{},...frame.columns.map(c=>el('th',{scope:'col'},c.label)))),body));
}
function bindingValue(raw,tableList){
  if(!raw?.trim())return '';
  const prepared=raw.trim();
  if(!prepared.startsWith('='))return resolveTemplate(prepared);
  if(!tableList.length)throw Error('Add a table before using cell references.');
  // A virtual one-cell table makes the formula selectable without polluting the document.
  const table={id:'__format_binding__',name:'__format_binding__',columns:[{id:'one',label:'One'}],rows:[{id:'one',cells:{one:{value:''}}}]};
  const all=[...tableList,table];table.rows[0].cells.one.formula=compileFormula(prepared,all,table.id);
  return evaluateCell(all,table.id,'one','one');
}
function bindingFromFrame(frame,key,tables){
  const b=frame.bindings?.[key];
  if(typeof b==='object'&&b?.ast){
    const table={id:'__format_binding__',name:'__format_binding__',columns:[{id:'one',label:'One'}],rows:[{id:'one',cells:{one:{value:'',formula:b.ast}}}]};
    return evaluateCell([...tables,table],table.id,'one','one');
  }
  return bindingValue(typeof b==='string'?b:'',tables);
}
function displayBinding(frame,key,tables){
  const b=frame.bindings?.[key];return b?.ast?formatFormula(b.ast,tables,'__format_binding__'):b||'';
}
function renderQR(frame,p,tables){
  const node=el('div',{class:'frame-content'});
  if(!payment)return node;
  try{
    const get=k=>bindingFromFrame(frame,k,tables);
    const q=payment.makeGirocode({recipient:String(get('recipient')||project.invoice.seller.name),iban:String(get('iban')||project.invoice.seller.iban),amount:Number(get('amount')||getTotals().total),reference:String(get('reference')||project.invoice.number),bic:String(get('bic')||project.invoice.seller.bic)});
    const src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(q.svg);
    node.append(el('img',{src,alt:'SEPA bank transfer QR code',style:'width:100%;height:100%;object-fit:contain;display:block'}));
  }catch(e){node.append(el('p',{class:'error','data-print-hide':true},e.message));}
  return node;
}
function renderSignature(){
  const s=project.signature;
  const node=el('div',{class:'frame-content signature'});
  if(s&&signatureStatus==='valid')node.append('Ed25519 ',s.signature,el('br'), 'Public key ',s.publicKey);
  else node.append(el('p',{class:'error','data-print-hide':true},s?'Signature needs verification or re-signing.':'No signature. Use Properties to sign.'));
  return node;
}
const renderers={text:renderText,table:renderTable,girocode:renderQR,signature:renderSignature};
function drawCanvas(){
  const boards=$('#artboards'),tables=tableFrames(project);
  boards.classList.toggle('grid',$('#grid').checked);
  boards.replaceChildren(...project.pages.map((p,i)=>{
    const slot=el('div',{class:'slot',id:'slot-'+p.id});
    slot.style.setProperty('--sheet-w',p.width+'mm');slot.style.setProperty('--sheet-h',p.height+'mm');slot.style.setProperty('--zoom',zoom);slot.style.page='sheet'+i;
    const sheet=el('section',{class:'sheet','aria-label':'Canvas page '+(i+1),onclick:()=>select(p,null,null,true)});
    for(const f of p.frames){
      const isSelected=f===selected;
      const frame=el('div',{class:'frame'+(isSelected?' selected':''),'data-frame':f.id,onclick:e=>{e.stopPropagation();if(!isSelected)select(p,f,null,true);}});
      position(frame,f);frame.append(renderers[f.type](f,p,tables));
      if(isSelected){
        const move=btn(f.name,()=>{}, {class:'move',title:'Drag to move '+f.name});
        const grip=btn('',()=>{}, {class:'grip','aria-label':'Resize '+f.name});
        frame.append(move,grip);
      }
      bindFrameDrag(frame,f,p,()=>selected===f,()=>change('Frame geometry saved'));
      sheet.append(frame);
    }
    slot.append(el('span',{class:'sheet-title'},'PAGE '+String(i+1).padStart(2,'0')),sheet);return slot;
  }));
  setupPrint(project.pages);
}
function setCell(frame,r,c,value){
  try{
    r.cells[c.id]=value.startsWith('=')?{value:'',formula:compileFormula(value,tableFrames(project),frame.id)}:{value};
    change('Cell saved');
  }catch(e){status(e.message,true);}
}
function tableControls(frame){
  const rowIdx=frame.rows.findIndex(r=>r.id===cellSelection?.row), colIdx=frame.columns.findIndex(c=>c.id===cellSelection?.col);
  const r=frame.rows[rowIdx],c=frame.columns[colIdx];
  const addRow=(before=false)=>{
    if(frame.rows.length>=500)return status('Table already has 500 rows.',true);
    const nr={id:id(),cells:Object.fromEntries(frame.columns.map(col=>[col.id,{value:''}]))};
    frame.rows.splice(before&&r?rowIdx:r?rowIdx+1:frame.rows.length,0,nr);cellSelection={row:nr.id,col:(c||frame.columns[0]).id};change('Inserted row');
  };
  const addCol=(before=false)=>{
    if(frame.columns.length>=52)return status('Table already has 52 columns.',true);
    const nc={id:id(),label:'Column '+(frame.columns.length+1)};
    frame.columns.splice(before&&c?colIdx:c?colIdx+1:frame.columns.length,0,nc);
    frame.rows.forEach(x=>x.cells[nc.id]={value:''});cellSelection={row:(r||frame.rows[0]).id,col:nc.id};change('Inserted column');
  };
  const label=i=>i<26?String.fromCharCode(65+i):'A'+String.fromCharCode(65+i-26);
  const entry=r&&c?r.cells[c.id]:null;
  const shown=entry?.formula?formatFormula(entry.formula,tableFrames(project),frame.id):entry?.value??'';
  const field=r&&c?input('Cell '+label(colIdx)+(rowIdx+1),shown,v=>setCell(frame,r,c,v),{id:'cell-entry',placeholder:'Value or =SUM(B1:B3)'}):el('p',{},'Select a cell to edit its value or formula.');
  field.querySelector?.('input')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();}});
  const header=c?input('Column heading',c.label,v=>{c.label=v;change();}):null;
  const itemMapping=c&&frame.invoiceItems?dropdown('Invoice field',[['','Not mapped'],['description','Description'],['quantity','Quantity'],['unitPrice','Unit price'],['taxRate','VAT %'],['unitCode','Unit code'],['displayNet','Display net']],c.role||'',v=>{
    if(v)frame.columns.filter(x=>x.role===v).forEach(x=>delete x.role);
    if(v)c.role=v;else delete c.role;change('Invoice mapping updated');
  }):null;
  const columnWidth=c?input('Column width weight',Number.isFinite(c.width)?c.width:Math.round(100/frame.columns.length),v=>{c.width=clamp(Number(v)||1,1,100);change();},{type:'number',min:1,max:100}):null;
  return group('Table',field,header,columnWidth,check('Use rows as invoice items',Boolean(frame.invoiceItems),v=>{frame.invoiceItems=v;change();}),itemMapping,
    row(btn('+ Row',()=>addRow()),btn('+ Column',()=>addCol()),btn('Insert row before',()=>addRow(true),{disabled:!r}),btn('Insert column before',()=>addCol(true),{disabled:!c})),
    row(btn('Delete row',()=>{frame.rows.splice(rowIdx,1);cellSelection=null;change();},{disabled:!r||frame.rows.length===1,class:'danger'}),btn('Delete column',()=>{frame.columns.splice(colIdx,1);frame.rows.forEach(x=>delete x.cells[c.id]);cellSelection=null;change();},{disabled:!c||frame.columns.length===1,class:'danger'})),
    el('p',{},'Use =SUM(B1:B3), =B1*1.19 or =Items!E1. Names with spaces use single quotes.'));
}
function drawProperties(){
  const target=$('#properties');target.replaceChildren();
  if(!selected){
    const paper=group('Page size',
      dropdown('Preset',[['','Custom'],...Object.keys(formats).map(k=>[k,k])],Object.entries(formats).find(([,v])=>v[0]===page.width&&v[1]===page.height)?.[0]||'',value=>{if(formats[value])resizePage(...formats[value]);}),
      cols(input('Width · mm',page.width,val=>resizePage(Number(val),page.height),{type:'number',min:50,max:1000,step:.1}),input('Height · mm',page.height,val=>resizePage(page.width,Number(val)),{type:'number',min:50,max:1000,step:.1})),
      row(btn('Rotate page',()=>resizePage(page.height,page.width)),btn('Delete page',()=>{if(confirm('Delete this page and its frames?')){project.pages.splice(project.pages.indexOf(page),1);page=project.pages[0];change();}},{disabled:project.pages.length===1,class:'danger'})));
    target.append(paper,group('Canvas',el('p',{},'Select a frame to move it, resize it, or edit its content.'),el('p',{},'Grid: 5 mm. Snap: 1 mm. Arrow keys move a selected frame. Hold Shift to move by 10 mm.')));
    return;
  }
  const f=selected;
  const dimension=(text,k)=>input(text,f[k],v=>{if(v!==''&&Number.isFinite(Number(v))){f[k]=Number(v);Object.assign(f,constrain(page,f));change();}},{type:'number',step:.1});
  target.append(group(types[f.type],input('Name',f.name,v=>{
    const clean=v.trim();if(!clean)return status('Name cannot be blank.',true);
    if(f.type==='table'&&tableFrames(project).some(t=>t!==f&&t.name.toLowerCase()===clean.toLowerCase()))return status('Use a unique table name.',true);
    f.name=clean;change();
  }),cols(dimension('X · mm','x'),dimension('Y · mm','y'),dimension('Width · mm','w'),dimension('Height · mm','h')),
  row(btn('Send back',()=>{page.frames.splice(page.frames.indexOf(f),1);page.frames.unshift(f);change();}),btn('Bring front',()=>{page.frames.splice(page.frames.indexOf(f),1);page.frames.push(f);change();}),btn('Delete frame',()=>{if(confirm('Delete '+f.name+'?')){page.frames.splice(page.frames.indexOf(f),1);selected=null;cellSelection=null;change();}},{class:'danger'}))));
  if(f.type==='text'){
    const editor=el('textarea',{value:f.text,id:'frame-text-entry',oninput:e=>{
      f.text=e.target.value;
      persist();drawCanvas();
    }});
    const wrap=marker=>{
      const a=editor.selectionStart,b=editor.selectionEnd;if(a===b){editor.focus();return;}
      editor.setRangeText(marker+editor.value.slice(a,b)+marker,a,b,'select');f.text=editor.value;persist();drawCanvas();editor.focus();
    };
    target.append(group('Text',ctrl('Content',editor),row(btn('B',()=>wrap('**'),{title:'Bold selected text','aria-label':'Bold selected text'}),btn('I',()=>wrap('*'),{title:'Italicize selected text','aria-label':'Italicize selected text'})),
      cols(input('Size · pt',f.style.size,n=>{f.style.size=clamp(Number(n)||11,6,96);change();},{type:'number',min:6,max:96}),dropdown('Alignment',[['left','Left'],['center','Center'],['right','Right']],f.style.align,v=>{f.style.align=v;change();})),
      check('Bold frame',Boolean(f.style.bold),v=>{f.style.bold=v;change();}),check('Italic frame',Boolean(f.style.italic),v=>{f.style.italic=v;change();}),el('p',{},'Text can bind to {{number}}, {{buyer.name}}, {{seller.iban}} or {{total}}.')));
  }
  if(f.type==='table')target.append(tableControls(f));
  if(f.type==='girocode'){
    const tables=tableFrames(project);
    const fields=[['recipient','Recipient','Seller name'],['iban','IBAN','Seller IBAN'],['amount','Amount · EUR','Invoice total'],['reference','Reference','Invoice number'],['bic','BIC','Seller BIC']];
    target.append(group('Bank transfer QR',...fields.map(([key,title,placeholder])=>input(title,displayBinding(f,key,tables),v=>{
      try{if(v.startsWith('=')){
        const virtual={id:'__format_binding__',name:'__format_binding__',columns:[{id:'one',label:'One'}],rows:[{id:'one',cells:{one:{value:''}}}]};
        f.bindings[key]={ast:compileFormula(v,[...tables,virtual],virtual.id)};
      }else f.bindings[key]=v;change('Girocode binding saved');}catch(e){status(e.message,true);}
    },{placeholder})),el('p',{},'Leave blank to use invoice data. Use =Bank!A1 for a stable table reference. Export only after checking that payment data match the invoice.')));
  }
  if(f.type==='signature')target.append(group('Document signature',
    el('p',{},keys?'A signing key is unlocked in this tab.':'No key unlocked. Open Signing keys to create or import one.'),
    el('p',{},'This is a document integrity signature, not a certified German fiscal TSE. The verifier must know which public key to trust.'),
    row(btn('Signing keys',openKeys),btn('Sign invoice',async()=>{
      try{const inv=signedInvoice();if(!inv.lines.length)throw Error('Add invoice items before signing.');project.signature=await signing.signInvoice(inv,keys);signatureStatus='valid';change('Signed current invoice data');}catch(e){status(e.message,true);}
    },{disabled:!keys}),btn('Verify',async()=>{await checkSignature();status(signatureStatus==='valid'?'Signature matches this invoice.':'Signature is missing or does not match.',signatureStatus!=='valid');},{disabled:!project.signature}))));
}
function resizePage(width,height){
  if(!(width>=50&&height>=50&&width<=1000&&height<=1000))return status('Page dimensions must be 50–1,000 mm.',true);
  page.width=Math.round(width*10)/10;page.height=Math.round(height*10)/10;
  page.frames.forEach(f=>Object.assign(f,constrain(page,f)));change('Page dimensions saved');
}
function drawLibrary(){
  $('#project-list').replaceChildren(...projects.map(p=>el('article',{},
    btn(p.name,()=>{$('#library').close();pickProject(p);},{'aria-current':p===project,title:'Open '+p.name}),
    btn('Delete',()=>{if(!confirm('Delete '+p.name+' from this browser?'))return;
      projects=projects.filter(x=>x!==p);if(!projects.length)projects=[createProject()];
      if(p===project)pickProject(projects[0]);else persist('Deleted '+p.name);
      drawLibrary();
    },{class:'danger','aria-label':'Delete '+p.name}))));
}
function openInvoice(){
  const form=$('#invoice-fields');
  const fieldset=(title,data,fields)=>el('fieldset',{},el('legend',{},title),cols(...Object.entries(fields).map(([k,label])=>{
    const input=el('input',{value:data[k],type:k.endsWith('Date')?'date':'text',autocomplete:'off'});
    input.dataset.key=k;return ctrl(label,input);
  })));
  const fs=[fieldset('Invoice',project.invoice,invoiceFields),fieldset('Seller',project.invoice.seller,partyFields),
    fieldset('Buyer',project.invoice.buyer,Object.fromEntries(Object.entries(partyFields).filter(([k])=>['name','street','city','postcode','country','email','endpoint','endpointScheme','vatId'].includes(k))))];
  form.replaceChildren(...fs);$('#invoice-dialog').showModal();
}
function signedInvoice(){
  const inv=serial(),t=invoiceTotals(inv);
  return {...inv,totals:{net:t.net,tax:t.vat,gross:t.total,due:t.total}};
}
let verificationRound=0;
async function checkSignature(){
  const n=++verificationRound,p=project,signature=p.signature;
  let result='';
  if(signature&&signing){try{result=await signing.verifyInvoice(signedInvoice(),signature)?'valid':'invalid';}catch{result='invalid';}}
  if(n!==verificationRound||p!==project)return;
  signatureStatus=result;drawCanvas();
}
function openKeys(){if(!signing)return status('Signing module is not ready.',true);renderKeyDialog();$('#key-dialog').showModal();}
function renderKeyDialog(){
  const panel=$('#key-panel');
  const pass=el('input',{type:'password',id:'key-password',autocomplete:'new-password'});
  const notice=el('p',{},keys?'A key is unlocked in this tab. It is not stored in your project.':'No key is unlocked.');
  const report=t=>{notice.textContent=t;};
  const getBackup=async file=>{if(file.size>100_000)throw Error('Signing key file is too large.');return JSON.parse(await file.text());};
  const backupInput=el('input',{type:'file',accept:'.json,application/json',hidden:true,onchange:async e=>{
    if(!e.target.files[0])return;
    if(!pass.value)return report('Enter the backup passphrase before choosing your file.');
    try{const b=await getBackup(e.target.files[0]);keys=await signing.unlockSigningKey(b,pass.value);renderKeyDialog();drawProperties();}
    catch(error){report(error.message);}
  }});
  const pemInput=el('input',{type:'file',accept:'.pem,.key,text/plain',hidden:true,onchange:async e=>{
    const file=e.target.files[0];if(!file)return;
    try{if(file.size>100_000)throw Error('Key file is too large.');keys=await signing.importSigningKey(await file.text());renderKeyDialog();drawProperties();}
    catch(error){report(error.message);}
  }});
  panel.replaceChildren(el('p',{},'Ed25519 signatures prove that invoice data match what a trusted key signed. This is not a certified TSE, a PDF signature, or an identity certificate.'),
    notice,ctrl('Passphrase for encrypted backup',pass),
    row(btn('Generate new key',async()=>{if(keys&&!confirm('Replace the unlocked key in this tab? Keep your encrypted backup.'))return;
      try{keys=await signing.generateSigningKey();renderKeyDialog();drawProperties();}catch(e){report(e.message);}
    }),btn('Import Ed25519 PEM',()=>pemInput.click()),btn('Unlock backup',()=>{if(!pass.value)return report('Enter the passphrase first.');backupInput.click();})),
    row(btn('Export encrypted backup',async()=>{
      try{const keyBackup=await signing.encryptSigningKey(keys,pass.value);download('invoice-signing-key.encrypted.json',JSON.stringify(keyBackup,null,2),'application/json');report('Encrypted backup downloaded. Keep it separate from invoice projects.');pass.value='';}
      catch(e){report(e.message);}
    },{disabled:!keys}),btn('Lock key',()=>{keys=null;renderKeyDialog();drawProperties();},{disabled:!keys})),
    backupInput,pemInput);
}
async function exportXml(){
  const dialog=$('#export-dialog'),box=$('#export-result');
  try{
    if(!xml)xml=await import('./xrechnung.js');
    const inv=serial();
    const errors=xml.validateInvoice(inv);
    if(errors.length){box.replaceChildren(el('p',{},'Correct these invoice fields before exporting:'),el('ul',{},...errors.map(e=>el('li',{},e))),row(btn('Open invoice data',()=>{dialog.close();openInvoice();})));dialog.showModal();return;}
    download(safeName()+'.xml',xml.buildXRechnung(inv),'application/xml');status('XRechnung XML downloaded');
  }catch(e){box.replaceChildren(el('p',{},e.message));dialog.showModal();}
}

$('#project-name').addEventListener('change',e=>{project.name=e.target.value.trim()||'Untitled invoice';change();});
$('#select').addEventListener('click',()=>select(page,null,null,true));
for(const [id,type] of Object.entries({'add-text':'text','add-table':'table','add-qr':'girocode','add-signature':'signature'}))$('#'+id).addEventListener('click',()=>newFrame(type));
$('#add-page').addEventListener('click',()=>{if(project.pages.length>=100)return status('Project already has 100 pages.',true);const p=makePage();project.pages.push(p);persist('Added A4 page');select(p);});
$('#zoom').addEventListener('change',e=>{zoom=Number(e.target.value);drawCanvas();});
$('#grid').addEventListener('change',()=>drawCanvas());
$('#library-open').addEventListener('click',()=>{drawLibrary();$('#library').showModal();});
$('#invoice-open').addEventListener('click',openInvoice);
$('#invoice-form').addEventListener('submit',e=>{
  e.preventDefault();
  const data=[project.invoice,project.invoice.seller,project.invoice.buyer];
  [...$('#invoice-fields').children].forEach((group,i)=>group.querySelectorAll('input').forEach(f=>data[i][f.dataset.key]=f.value.trim()));
  $('#invoice-dialog').close();change('Invoice data saved');
});
$('#project-new').addEventListener('click',()=>{const p=createProject();projects.push(p);$('#library').close();pickProject(p);});
$('#project-import').addEventListener('click',()=>$('#import-file').click());
$('#import-file').addEventListener('change',async e=>{
  try{const file=e.target.files[0];if(!file)return;if(file.size>8_000_000)throw Error('Project exceeds the 8 MB import limit.');
    const imported=importProject(await file.text(),projects);projects.push(imported);$('#library').close();pickProject(imported);
  }catch(err){alert(err.message);}finally{e.target.value='';}
});
$('#export-json').addEventListener('click',()=>{download(safeName()+'.invoice.json',JSON.stringify(project,null,2),'application/json');status('Project JSON exported');});
$('#export-xml').addEventListener('click',exportXml);
$('#keys-open').addEventListener('click',openKeys);
$('#print').addEventListener('click',async()=>{
  if(project.signature)await checkSignature();
  const clipped=project.pages.flatMap(p=>p.frames).filter(f=>{
    const content=document.querySelector('[data-frame="'+f.id+'"] > .frame-content');
    return content&&content.scrollHeight>content.clientHeight+1;
  });
  if(clipped.length&&!confirm('Some frames may clip content: '+clipped.map(f=>f.name).join(', ')+'. Print anyway?'))return;
  window.print();
});
document.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click',()=>x.closest('dialog').close()));
document.querySelectorAll('.menu button').forEach(x=>x.addEventListener('click',()=>x.closest('details').open=false));
document.addEventListener('keydown',e=>{
  if(!selected||e.target.closest?.('input,textarea,select,button,dialog')||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();const step=e.shiftKey?10:1;
  selected.x+=e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0;
  selected.y+=e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0;
  Object.assign(selected,constrain(page,selected));change('Frame moved');
});
draw();
if(storageError)status('Browser storage could not be read. Export this project to save changes.',true);
Promise.all([import('./girocode.js'),import('./signing.js')]).then(([a,b])=>{payment=a;signing=b;checkSignature();}).catch(e=>status(e.message,true));

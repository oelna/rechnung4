import {id, formats, partyFields, invoiceFields, makePage, makeText, makeTable, makeFrame, createProject, tableFrames, uniqueTableName, defaultFontFamily} from './model.js';
import {loadProjects,saveProjects,importProject,download} from './storage.js';
import {bindFrameDrag,position,constrain,setupPrint,clamp} from './layout.js';
import {compileFormula,formatFormula,evaluateCell,cellReferences} from './formulas.js';
import {invoiceFromProject,invoiceTotals,invoiceNumber,tableInvoiceLines} from './invoice.js';
import {durationMinutes,formatDuration} from './duration.js';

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
const input=(label,value,update,opts={})=>{
  if(opts.type!=='number'||!label.endsWith('· mm'))return ctrl(label,el('input',{...opts,value,onchange:e=>update(e.target.value)}));
  const fieldId='mm-'+label.toLowerCase().replace(/[^a-z]+/g,'-');
  let committing=false;
  const commit=value=>{
    if(committing)return;
    committing=true;
    try{field.value=value;update(value);document.getElementById(fieldId)?.focus({preventScroll:true});}
    finally{committing=false;}
  };
  const field=el('input',{...opts,id:fieldId,class:'mm-input',step:1,value,onchange:e=>commit(e.target.value)});
  const step=(direction,shift)=>{
    const current=Number(field.value);
    if(!Number.isFinite(current))return;
    const next=clamp(Number((current+direction*(shift?10:1)).toFixed(6)),opts.min??-Infinity,opts.max??Infinity);
    commit(String(next));
  };
  field.addEventListener('keydown',e=>{
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();step(e.key==='ArrowUp'?1:-1,e.shiftKey);}
    if(e.key==='Tab'&&field.value!==String(value)){
      // Saving redraws the inspector. Preserve the intended tab destination.
      const focusable=()=>[...document.querySelectorAll('input,select,textarea,button,a[href],summary,[tabindex]')].filter(node=>node.tabIndex>=0&&!node.disabled&&node.getClientRects().length&&!node.closest('[inert]'));
      const nodes=focusable(),next=nodes.indexOf(field)+(e.shiftKey?-1:1),targetId=nodes[next]?.id;
      if(next>=0&&next<nodes.length){
        e.preventDefault();commit(field.value);
        queueMicrotask(()=>{(targetId?document.getElementById(targetId):focusable()[next])?.focus();});
      }
    }
  });
  return el('div',{class:'field'},el('label',{for:fieldId},label),el('div',{class:'mm-control'},field,
    btn('▴',e=>step(1,e.shiftKey),{tabindex:-1,onpointerdown:e=>e.preventDefault(),'aria-label':'Increase '+label,title:'Increase by 1 mm; hold Shift for 10 mm'}),
    btn('▾',e=>step(-1,e.shiftKey),{tabindex:-1,onpointerdown:e=>e.preventDefault(),'aria-label':'Decrease '+label,title:'Decrease by 1 mm; hold Shift for 10 mm'})));
};
const dropdown=(label,choices,value,update)=>{
  const select=el('select',{'aria-label':label,onchange:e=>update(e.target.value)},...choices.map(([v,t])=>el('option',{value:v},t)));select.value=value;return ctrl(label,select);
};
const check=(label,checked,change)=>el('label',{class:'field-inline'},el('input',{type:'checkbox',checked,onchange:e=>change(e.target.checked)}),label);
const status=(text,bad=false)=>{$('#status').textContent=text;$('#status').classList.toggle('bad',bad);};
const iconType={text:'text',table:'table',girocode:'qr',signature:'sign'};
const types={text:'Text frame',table:'Table frame',girocode:'Girocode frame',signature:'Signature frame'};
const fontFamilies=[
  ['Arial, sans-serif','Arial'],['Helvetica, Arial, sans-serif','Helvetica'],
  ['Verdana, sans-serif','Verdana'],['Tahoma, sans-serif','Tahoma'],
  ['"Trebuchet MS", sans-serif','Trebuchet MS'],['Georgia, serif','Georgia'],
  ['"Times New Roman", serif','Times New Roman'],['"Palatino Linotype", "Book Antiqua", Palatino, serif','Palatino'],
  ['"Courier New", monospace','Courier New'],['"Lucida Console", Monaco, monospace','Lucida Console'],
  ['system-ui, sans-serif','System UI'],['ui-monospace, monospace','System monospace']
];
const rowDivider=row=>row.divider||{top:false,bottom:true,width:.75};
const sample=()=>createProject(true);
let projects, storageError;
try{projects=loadProjects();}catch(e){projects=[];storageError=e.message;}
if(!projects.length)projects=[sample()];
let activeId;try{activeId=localStorage.getItem('invoice-studio:active');}catch{}
let project=projects.find(p=>p.id===activeId)||projects[0];
let page=project.pages[0], selected=null, cellSelection=null, zoom=.7, signatureStatus='', keys=null;
let preview=false;
function setPreview(enabled){
  preview=enabled;
  document.body.classList.toggle('preview',preview);
  $('#preview').setAttribute('aria-pressed',String(preview));
  $('#preview').title=preview?'Exit PDF preview':'Preview PDF';
  document.querySelectorAll('.sheet').forEach(sheet=>sheet.inert=preview);
}
const zoomStorageKey='invoice-studio:zoom';
try{
  const saved=Number(localStorage.getItem(zoomStorageKey));
  const option=[...$('#zoom').options].find(option=>Number(option.value)===saved);
  if(option){zoom=saved;$('#zoom').value=option.value;}
}catch{}
let payment=null, signing=null, xml=null;
const money=x=>Number(x).toLocaleString('en-IE',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false});
const euro=x=>Number(x).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false})+' €';
const serial=()=>invoiceFromProject(project);
const getTotals=()=>invoiceTotals(serial());
const safeName=()=> (project.invoice.number||project.name||'invoice').replace(/[^\p{L}\p{N}_.-]+/gu,'-').slice(0,100);
const pdfName=()=>[project.invoice.number.trim()||project.name.trim()||'invoice',project.invoice.buyer.name.trim()].filter(Boolean).join(' - ').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/[. ]+$/g,'').slice(0,180)||'invoice';
let titleBeforePrint=null;
function preparePrintTitle(){if(titleBeforePrint===null)titleBeforePrint=document.title;document.title=pdfName();}
function restorePrintTitle(){if(titleBeforePrint!==null){document.title=titleBeforePrint;titleBeforePrint=null;}}
window.addEventListener('beforeprint',preparePrintTitle);
window.addEventListener('afterprint',restorePrintTitle);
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
  drawStructure();drawProperties();drawCanvas();
}
let layerDrag=null;
function clearLayerDrag(){
  layerDrag=null;
  $('#layers').querySelectorAll('button').forEach(button=>{button.classList.remove('dragging');delete button.dataset.drop;});
}
function drawStructure(){
  $('#pages').replaceChildren(...project.pages.map((p,i)=>btn(
    el('span',{class:'thumb'},String(i+1)),()=>select(p),{'aria-current':p===page,'aria-label':'Select page '+(i+1)}
  )));
  [...$('#pages').children].forEach((b,i)=>b.append(el('span',{},'Page '+(i+1))));
  const layerPage=page;
  $('#layers').replaceChildren(...[...page.frames].reverse().map(f=>{
    const button=btn(icon(iconType[f.type]),()=>select(layerPage,f),{
      'aria-current':f===selected,'aria-label':'Select layer '+f.name,draggable:true,'data-layer':f.id,title:'Drag to reorder '+f.name,
      ondragstart:e=>{
        layerDrag={page:layerPage,frame:f};
        e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',f.id);
        button.classList.add('dragging');
      },
      ondragover:e=>{
        if(layerDrag?.page!==layerPage||layerDrag.frame===f)return;
        e.preventDefault();e.dataTransfer.dropEffect='move';
        $('#layers').querySelectorAll('[data-drop]').forEach(node=>delete node.dataset.drop);
        const bounds=button.getBoundingClientRect();button.dataset.drop=e.clientY<bounds.y+bounds.height/2?'before':'after';
      },
      ondragleave:()=>delete button.dataset.drop,
      ondragend:clearLayerDrag,
      ondrop:e=>{
        if(layerDrag?.page!==layerPage||layerDrag.frame===f)return;
        e.preventDefault();
        const moved=layerDrag.frame,bounds=button.getBoundingClientRect(),after=e.clientY>=bounds.y+bounds.height/2;
        const ordered=[...layerPage.frames].reverse().filter(frame=>frame!==moved);
        ordered.splice(ordered.indexOf(f)+(after?1:0),0,moved);
        layerPage.frames=ordered.reverse();
        clearLayerDrag();change('Layer order saved');
        $('#layers').querySelector('[data-layer="'+moved.id+'"]')?.focus({preventScroll:true});
      }
    });
    button.append(el('span',{},f.name));return button;
  }));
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
  node.classList.toggle('trailing-newline',/[\r\n]$/.test(node.textContent));
  return node;
}
function cellText(table,r,c,tables){
  try{
    const raw=evaluateCell(tables,table.id,r.id,c.id);
    const value=typeof raw==='string'?resolveTemplate(raw):raw;
    if(value==='')return '';
    if(c.format==='currency'){
      const number=invoiceNumber(value);if(!Number.isFinite(number))throw Error('Not a currency amount.');
      return euro(number);
    }
    if(c.format==='duration')return formatDuration(durationMinutes(value));
    if(table.invoiceItems&&c.role==='displayNet'&&!r.cells[c.id].formula&&r.cells[c.id].value==='')return money(value);
    return String(value);
  }catch(e){return e.code||'#VALUE!';}
}
function renderTableTotals(frame,tables){
  if(!frame.invoiceItems||!frame.showTotals)return null;
  try{
    const lines=tableInvoiceLines(frame,tables),totals=invoiceTotals({lines});
    const taxRates=[...new Set(lines.map(line=>line.taxRate))];
    const vatLabel=taxRates.length>1?'Mwst':'Mwst '+(taxRates[0]??frame.taxRate??19)+'%';
    const minutes=lines.reduce((sum,line)=>sum+(line.unitCode==='MIN'?line.quantity:line.unitCode==='HUR'?line.quantity*60:0),0);
    const summary=(label,duration,amount,className)=>el('tr',{class:className},...frame.columns.map((c,index)=>el('td',{
      style:'text-align:'+(c.align||(c.role==='displayNet'||c.role==='duration'?'right':'left'))
    },c.role==='displayNet'?euro(amount):c.role==='duration'?duration:index===0?label:'')));
    return el('tfoot',{class:'table-summary'},
      summary('Summe',formatDuration(minutes),totals.net,'subtotal'),
      summary(vatLabel,'',totals.vat,'tax'),
      summary('Gesamt','',totals.total,'grand-total'));
  }catch(e){return el('tfoot',{},el('tr',{},el('td',{colspan:frame.columns.length,class:'error'},e.message)));}
}
const referenceColors=['#1677e5','#199350','#dc7312','#9252d5','#db3956','#008e9c','#be429c','#827c08'];
function showReferences(frame=selected,cell=cellSelection,entry){
  const boards=$('#artboards');
  for(const td of boards.querySelectorAll('td.referenced')){
    td.classList.remove('referenced');
    td.style.removeProperty('--reference-color');
  }
  const r=frame?.rows?.find(row=>row.id===cell?.row),c=frame?.columns?.find(col=>col.id===cell?.col);
  const references=r&&c?cellReferences(tableFrames(project),frame,r,c,entry):[];
  const key=$('#cell-references');
  // Keyboard focus can move over the canvas without selecting a new cell in Properties.
  const selectedCell=frame===selected&&cell?.row===cellSelection?.row&&cell?.col===cellSelection?.col;
  if(key&&selectedCell)key.replaceChildren();
  references.forEach(({table,left,right,top,bottom,label},index)=>{
    const color=referenceColors[index%referenceColors.length];
    if(key&&selectedCell)key.append(el('span',{style:'--reference-color:'+color},label));
    const body=$('.frame[data-frame="'+CSS.escape(table.id)+'"] tbody',boards);
    if(!body)return;
    for(let y=top;y<=bottom;y++){
      for(let x=left;x<=right;x++){
        const td=body.rows[y].cells[x];
        if(td.classList.contains('referenced'))continue; // First reference wins on overlap.
        td.classList.add('referenced');
        td.style.setProperty('--reference-color',color);
      }
    }
  });
}
function renderTable(frame,p,tables){
  const body=el('tbody',{},...frame.rows.map(r=>el('tr',{},...frame.columns.map(c=>{
    const active=selected===frame&&cellSelection?.row===r.id&&cellSelection?.col===c.id;
    const value=cellText(frame,r,c,tables);
    const td=el('td',{'data-selected':active,title:value,onclick:e=>{e.stopPropagation();if(!active)select(p,frame,{row:r.id,col:c.id},true);},tabindex:0},value||'\u00a0');
    td.classList.toggle('trailing-newline',/[\r\n]$/.test(value));
    td.setAttribute('aria-label',c.label+' row '+(frame.rows.indexOf(r)+1));
    td.addEventListener('focus',()=>showReferences(frame,{row:r.id,col:c.id}));
    td.addEventListener('blur',()=>showReferences());
    td.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(p,frame,{row:r.id,col:c.id},true);$('#cell-entry')?.focus();}});
    td.addEventListener('dblclick',e=>{e.stopPropagation();$('#cell-entry')?.focus();$('#cell-entry')?.select();});
    const divider=rowDivider(r),line=divider.width+'pt solid '+(r.divider?'#242933':'#d5d9de');
    td.style.borderTop=divider.top?line:'none';
    td.style.borderBottom=divider.bottom?line:'none';
    td.style.paddingBottom=(1.35+(r.spaceAfter??0))+'mm';
    td.style.textAlign=c.align||'left';
    if(r.bold)td.style.fontWeight='700';
    return td;
  }))));
  const weights=frame.columns.map(c=>Number.isFinite(c.width)?clamp(c.width,1,100):100/frame.columns.length);
  const sum=weights.reduce((a,b)=>a+b,0);
  const widths=el('colgroup',{},...weights.map(n=>el('col',{style:'width:'+(100*n/sum)+'%'})));
  const headers=frame.columns.map(c=>{
    const edit=()=>{select(p,frame,{row:null,col:c.id},true);$('#column-heading')?.focus();$('#column-heading')?.select();};
    return el('th',{
      scope:'col',tabindex:0,title:'Edit column heading',
      style:'text-align:'+(c.align||'left'),
      'data-selected':selected===frame&&cellSelection?.row===null&&cellSelection?.col===c.id,
      onclick:e=>{e.stopPropagation();edit();},
      onkeydown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();edit();}}
    },c.label||'\u00a0');
  });
  const table=el('table',{'aria-label':frame.name},widths,frame.showHeader===false?null:el('thead',{},el('tr',{},...headers)),body,renderTableTotals(frame,tables));
  if(frame.style?.size)table.style.fontSize=frame.style.size+'pt';
  if(frame.style?.lineHeight)table.style.lineHeight=frame.style.lineHeight;
  return el('div',{class:'frame-content'},table);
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
    sheet.inert=preview;
    for(const f of p.frames){
      const isSelected=f===selected;
      const frame=el('div',{class:'frame'+(isSelected?' selected':''),'data-frame':f.id,onclick:e=>{e.stopPropagation();if(!isSelected)select(p,f,null,true);}});
      const content=renderers[f.type](f,p,tables);
      content.style.fontFamily=f.style?.fontFamily||defaultFontFamily(f.type);
      if(f.style?.size)content.style.fontSize=f.style.size+'pt';
      if(f.style?.lineHeight)content.style.lineHeight=f.style.lineHeight;
      position(frame,f);frame.append(content);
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
  showReferences();
}
function setCell(frame,r,c,value){
  try{
    if(frame.billing==='hourly'&&c.role==='duration'&&r.billing!=='flat'&&value.trim()&&!value.startsWith('='))durationMinutes(value);
    r.cells[c.id]=value.startsWith('=')?{value:'',formula:compileFormula(value,tableFrames(project),frame.id)}:{value};
    change('Cell saved');
  }catch(e){status(e.message,true);}
}
function fontControls(frame){
  const family=frame.style?.fontFamily||defaultFontFamily(frame.type);
  const update=value=>{
    const clean=value.trim()||defaultFontFamily(frame.type);
    if(!CSS.supports('font-family',clean))return status('Enter a valid font family, for example "Avenir Next", sans-serif.',true);
    frame.style={...frame.style,fontFamily:clean};change('Frame font saved');
  };
  return group('Font',
    dropdown('Font preset',[...fontFamilies,['','Custom font family']],fontFamilies.some(([value])=>value===family)?family:'',value=>{
      if(value)update(value);else{$('#font-family')?.focus();$('#font-family')?.select();}
    }),
    input('Font family',family,update,{id:'font-family',maxlength:500,placeholder:'"Avenir Next", sans-serif',spellcheck:'false'}),
    input('Size · pt',frame.style?.size??(frame.type==='table'?9.5:frame.type==='signature'?9:11),value=>{frame.style={...frame.style,size:clamp(Number(value)||11,6,96)};change();},{type:'number',min:6,max:96,step:.5}),
    input('Line height',frame.style?.lineHeight??(frame.type==='text'?1.19:frame.type==='table'?1.25:1.3),value=>{if(value!==''&&Number.isFinite(Number(value))){frame.style={...frame.style,lineHeight:clamp(Number(value),.5,5)};change();}},{type:'number',min:.5,max:5,step:'any'}),
    el('p',{},'Enter an installed font name or a comma-separated fallback list. Unavailable fonts use a fallback.'));
}
function tableControls(frame){
  const rowIdx=frame.rows.findIndex(r=>r.id===cellSelection?.row), colIdx=frame.columns.findIndex(c=>c.id===cellSelection?.col);
  const r=frame.rows[rowIdx],c=frame.columns[colIdx];
  const addRow=(before=false)=>{
    if(frame.rows.length>=500)return status('Table already has 500 rows.',true);
    const nr={id:id(),cells:Object.fromEntries(frame.columns.map(col=>[col.id,{value:''}]))};
    if(frame.billing==='hourly')nr.divider={top:false,bottom:false,width:.5};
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
  const calculated=frame.invoiceItems&&frame.billing==='hourly'&&r?.billing!=='flat'&&c?.role==='displayNet';
  const refreshReferences=e=>{
    const value=e.target.value;
    if(calculated||value===shown)return showReferences();
    let entry={value};
    if(value.startsWith('=')){
      try{entry={formula:compileFormula(value,tableFrames(project),frame.id)};}
      catch{ /* Clear highlights while a formula is incomplete. Validation runs on save. */ }
    }
    showReferences(frame,{row:r.id,col:c.id},entry);
  };
  const field=r&&c?ctrl('Cell '+label(colIdx)+(rowIdx+1),el('textarea',{
    id:'cell-entry',rows:3,value:calculated?cellText(frame,r,c,tableFrames(project)):shown,
    placeholder:c.role==='duration'?'2h 45m or 2:45h':'Text, {{shortcode}}, or formula. Shift+Enter for a new line.',
    onfocus:refreshReferences,oninput:refreshReferences,onblur:refreshReferences,
    onchange:e=>setCell(frame,r,c,e.target.value),
    onkeydown:e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();e.target.blur();}},
    ...(calculated?{readonly:true,title:'Calculated from duration × hourly rate. Choose Flat fee to enter a fixed amount.'}:{})
  })):el('p',{},'Select a header to edit its heading, or a cell to edit its value and row dividers.');
  const header=c?input('Column heading',c.label,v=>{c.label=v;change('Column heading saved');},{id:'column-heading'}):null;
  header?.querySelector('input').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();}});
  const itemMapping=c&&frame.invoiceItems?dropdown('Invoice field',[['','Not mapped'],['description','Description'],['duration','Duration'],['quantity','Quantity'],['unitPrice','Unit price'],['taxRate','VAT %'],['unitCode','Unit code'],['displayNet','Net amount']],c.role||'',v=>{
    if(v)frame.columns.filter(x=>x.role===v).forEach(x=>delete x.role);
    if(v)c.role=v;else delete c.role;change('Invoice mapping updated');
  }):null;
  const columnWidth=c?input('Column width weight',Number.isFinite(c.width)?c.width:Math.round(100/frame.columns.length),v=>{c.width=clamp(Number(v)||1,1,100);change();},{type:'number',min:1,max:100}):null;
  const setDivider=(key,value)=>{r.divider={...rowDivider(r),[key]:value};change('Row divider saved');};
  const dividers=r?group('Row '+(rowIdx+1)+' dividers',
    check('Bold row',Boolean(r.bold),value=>{r.bold=value;change();}),
    check('Divider on top',rowDivider(r).top,value=>setDivider('top',value)),
    check('Divider on bottom',rowDivider(r).bottom,value=>setDivider('bottom',value)),
    input('Line width · pt',rowDivider(r).width,value=>{if(value!==''&&Number.isFinite(Number(value)))setDivider('width',clamp(Number(value),.1,10));},{type:'number',min:.1,max:10,step:.05}),
    input('Space after · mm',r.spaceAfter??0,value=>{if(value!==''&&Number.isFinite(Number(value))){r.spaceAfter=clamp(Number(value),0,100);change('Row spacing saved');}},{type:'number',min:0,max:100,step:.1,title:'Extra bottom padding for every cell in this row.'})):null;
  const hourly=frame.invoiceItems&&frame.billing==='hourly';
  const billing=frame.invoiceItems?group('Billing',
    dropdown('Billing method',[['quantity','Quantity × unit price'],['hourly','Duration × hourly rate']],frame.billing||'quantity',value=>{
      frame.billing=value;
      const quantity=frame.columns.find(c=>c.role===(value==='hourly'?'quantity':'duration'));
      if(quantity)quantity.role=value==='hourly'?'duration':'quantity';
      change('Billing method saved');
    }),
    hourly?input('Hourly rate · EUR or formula',frame.hourlyRate?.formula?formatFormula(frame.hourlyRate.formula,tableFrames(project),frame.id):frame.hourlyRate?.value??60,value=>{
      try{
        if(value.startsWith('='))frame.hourlyRate={value:'',formula:compileFormula(value,tableFrames(project),frame.id)};
        else{const rate=invoiceNumber(value);if(!value.trim()||!Number.isFinite(rate)||rate<0)throw Error('Enter a nonnegative hourly rate.');frame.hourlyRate={value:rate};}
        change('Hourly rate saved');
      }catch(e){status(e.message,true);}
    },{placeholder:'60 or =Rates!C1'}):null,
    hourly?input('VAT · %',frame.taxRate??19,value=>{if(value!==''&&Number.isFinite(Number(value))){frame.taxRate=clamp(Number(value),0,100);change();}},{type:'number',min:0,max:100,step:.1}):null,
    hourly&&r?dropdown('Row billing',[['hourly','Hourly'],['flat','Flat fee']],r.billing||'hourly',value=>{r.billing=value;change('Row billing saved');}):null,
    hourly?check('Show totals',Boolean(frame.showTotals),value=>{frame.showTotals=value;change();}):null,
    hourly?el('p',{},'Enter 2h 45m or 2:45h in Duration. Net amounts use the shared hourly rate. For a flat fee, enter the amount in Net.'):null):null;
  const references=r&&c?el('div',{id:'cell-references',role:'group','aria-label':'Referenced cells'}):null;
  return el('div',{},group('Table',field,references,header,columnWidth,
    c?cols(dropdown('Column alignment',[['left','Left'],['center','Center'],['right','Right']],c.align||'left',value=>{c.align=value;change();}),dropdown('Column format',[['plain','Plain'],['currency','EUR'],['duration','Duration']],c.format||'plain',value=>{c.format=value;change();})):null,
    check('Show column headings',frame.showHeader!==false,value=>{frame.showHeader=value;change();}),
    check('Use rows as invoice items',Boolean(frame.invoiceItems),v=>{frame.invoiceItems=v;change();}),itemMapping,
    row(btn('+ Row',()=>addRow()),btn('+ Column',()=>addCol()),btn('Insert row before',()=>addRow(true),{disabled:!r}),btn('Insert column before',()=>addCol(true),{disabled:!c})),
    row(btn('Delete row',()=>{frame.rows.splice(rowIdx,1);cellSelection=null;change();},{disabled:!r||frame.rows.length===1,class:'danger'}),btn('Delete column',()=>{frame.columns.splice(colIdx,1);frame.rows.forEach(x=>delete x.cells[c.id]);cellSelection=null;change();},{disabled:!c||frame.columns.length===1,class:'danger'})),
    el('p',{},'Use =SUM(B1:B3), =B1*Rates!C1 or =Items!C1. Duration arithmetic uses hours.')),billing,dividers);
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
  }),cols(el('div',{},dimension('X · mm','x'),dimension('Y · mm','y')),el('div',{},dimension('Width · mm','w'),dimension('Height · mm','h'))),
  row(btn('Send back',()=>{page.frames.splice(page.frames.indexOf(f),1);page.frames.unshift(f);change();}),btn('Bring front',()=>{page.frames.splice(page.frames.indexOf(f),1);page.frames.push(f);change();}),btn('Delete frame',()=>{if(confirm('Delete '+f.name+'?')){page.frames.splice(page.frames.indexOf(f),1);selected=null;cellSelection=null;change();}},{class:'danger'}))));
  target.append(fontControls(f));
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
      dropdown('Alignment',[['left','Left'],['center','Center'],['right','Right']],f.style.align,v=>{f.style.align=v;change();}),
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
  const fieldset=(title,data,fields,prefix='')=>el('fieldset',{},el('legend',{},title),cols(...Object.entries(fields).map(([k,label])=>{
    const input=el('input',{value:data[k],type:k.endsWith('Date')?'date':'text',autocomplete:'off'});
    input.dataset.key=k;
    return ctrl(el('span',{class:'field-label'},label,el('code',{class:'field-shortcode'},'{{'+prefix+k+'}}')),input);
  })));
  const fs=[fieldset('Invoice',project.invoice,invoiceFields),fieldset('Seller',project.invoice.seller,partyFields,'seller.'),
    fieldset('Buyer',project.invoice.buyer,Object.fromEntries(Object.entries(partyFields).filter(([k])=>['name','street','city','postcode','country','email','endpoint','endpointScheme','vatId'].includes(k))),'buyer.')];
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
$('#zoom').addEventListener('change',e=>{
  zoom=Number(e.target.value);
  try{localStorage.setItem(zoomStorageKey,String(zoom));}catch{}
  drawCanvas();
});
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
$('#preview').addEventListener('click',()=>setPreview(!preview));
$('#print').addEventListener('click',async()=>{
  if(project.signature)await checkSignature();
  const clipped=project.pages.flatMap(p=>p.frames).filter(f=>{
    const content=document.querySelector('[data-frame="'+f.id+'"] > .frame-content');
    return content&&content.scrollHeight>content.clientHeight+1;
  });
  if(clipped.length&&!confirm('Some frames may clip content: '+clipped.map(f=>f.name).join(', ')+'. Print anyway?'))return;
  preparePrintTitle();
  try{window.print();}catch(error){restorePrintTitle();throw error;}
});
document.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click',()=>x.closest('dialog').close()));
document.querySelectorAll('.menu button').forEach(x=>x.addEventListener('click',()=>x.closest('details').open=false));
document.addEventListener('keydown',e=>{
  if(preview||!selected||e.target.closest?.('input,textarea,select,button,dialog')||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();const step=e.shiftKey?10:1;
  selected.x+=e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0;
  selected.y+=e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0;
  Object.assign(selected,constrain(page,selected));change('Frame moved');
});
draw();
if(storageError)status('Browser storage could not be read. Export this project to save changes.',true);
Promise.all([import('./girocode.js'),import('./signing.js')]).then(([a,b])=>{payment=a;signing=b;checkSignature();}).catch(e=>status(e.message,true));

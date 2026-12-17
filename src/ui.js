import {setupDialog} from './dialogs.js';
import * as signing from './signing.js';
import { defaultTemplate, resolvePayload, setTemplate, templateText } from './payload.js';
import { compileMapping, mappingValues, itemFields, totalFields, vatFields } from './mapping.js';
import {defaultAmount, bindText, editableText, expressionPattern, insertRow} from './spreadsheet.js';
import { moveRow } from './rows.js';
import { addRowHandles, clearRowHandles } from './row-handles.js';
import {
	id, formats, partyFields, invoiceFields, makePage, makeText, makeTable, makeFrame,
	createProject, duplicateProject, tableFrames, uniqueTableName, defaultFontFamily,
	defaultTextColor, isRGBColor, textPadding, maxFramesPerPage
} from './model.js';
import {loadProjects,saveProjects,importProject,download,loadSettings,saveSettings,defaultSettings,spacingLimits} from './storage.js';
import {
	bindFrame, pageGuides, columnWidth, constrain, setupPrint, clamp,
	geometrySnapshot, moveFrames, arrangeFrames, transferFrames
} from './layout.js';
import {
	compileFormula, formatFormula, evaluateCell, evaluateFormula, cellReferences,
	formulaReferences, invoiceField, referenceBounds, indexToAddress
} from './formulas.js';
import { invoiceFromProject, invoiceTotals, invoiceNumber, resolveItemGroup, checkTotals, mappedTotal } from './invoice.js';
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
const panelStorageKey = 'invoice-studio:collapsed-panels:v1';
const collapsedPanels = new Set();
try {
	const saved = JSON.parse(localStorage.getItem(panelStorageKey));
	if (Array.isArray(saved)) {
		for (const id of saved) {
			if (typeof id === 'string') collapsedPanels.add(id);
		}
	}
} catch {
	// All panels start open if preferences are unavailable.
}

function setupPanel(toggle, content) {
	const id = content.id;
	content.hidden = collapsedPanels.has(id);
	toggle.setAttribute('aria-controls', id);
	toggle.setAttribute('aria-expanded', String(!content.hidden));
	// Committing a field can rebuild the inspector between pointerdown and click.
	// Keep the target alive until the click, then use the updated controls.
	toggle.addEventListener('pointerdown', event => {
		if ($('#properties :is(input, select, textarea):focus')) event.preventDefault();
	});
	toggle.addEventListener('click', () => {
		if ($('#properties :is(input, select, textarea):focus') && !finishPropertyEdit()) return;
		const panel = document.getElementById(id);
		const button = $('.panel-title button[aria-controls="' + id + '"]');
		if (!panel || !button) return;
		panel.hidden = !panel.hidden;
		button.setAttribute('aria-expanded', String(!panel.hidden));
		button.focus({ preventScroll: true });
		if (panel.hidden) collapsedPanels.add(id);
		else collapsedPanels.delete(id);
		if (!panel.hidden && id === 'pages') showCurrentPageIcon();
		try {
			localStorage.setItem(panelStorageKey, JSON.stringify([...collapsedPanels]));
		} catch {
			status('Panel preferences are only available until you reload.', true);
		}
	});
}

function group(title, ...children) {
	// Omit the row number so all “Row N dividers” panels share one preference.
	const id = 'property-' + title.toLowerCase().replace(/[^a-z]+/g, '-');
	const content = el('div', { id, class: 'property-content' }, ...children);
	const toggle = el('button', { type: 'button' }, title);
	setupPanel(toggle, content);
	const header = el('header', { class: 'panel-title' }, el('h3', {}, toggle));
	return el('section', { class: 'property-group' }, header, content);
}
const row=(...children)=>el('div',{class:'btn-row'},...children);
const cols=(...children)=>el('div',{class:'cols'},...children);
const ctrl=(label,input)=>el('label',{class:'field'},label,input);

function focusableControls(container = document) {
	const controls = container.querySelectorAll('input, select, textarea, button, a[href], summary, [tabindex]');
	return [...controls].filter((node) =>
		node.tabIndex >= 0 && !node.disabled && node.getClientRects().length && !node.closest('[inert]')
	);
}

function input(label, value, update, options = {}) {
	return ctrl(label, el('input', {
		...options,
		value,
		onchange: event => update(event.target.value)
	}));
}

function nextStep(value, increment, direction) {
	// All increments are whole hundredths. Compare in the original units so
	// typed fractions stay precise and an aligned value always advances.
	const ticks = Math.round(increment * 100);
	const nearest = Math.round(value * 100 / ticks);
	const aligned = nearest * ticks / 100;
	if (direction > 0 ? aligned > value : aligned < value) return aligned;
	return (nearest + direction) * ticks / 100;
}

function numberInput(label, value, update, { unit = '', increment = 1, ...options } = {}) {
	const name = unit ? label + ' · ' + unit : label;
	const fieldId = 'number-' + (options.name || label.toLowerCase().replace(/[^a-z]+/g, '-'));
	const field = el('input', {
		type: 'number',
		step: 'any',
		...options,
		id: fieldId,
		'aria-label': name,
		value
	});

	const focusField = () => document.getElementById(fieldId)?.focus({ preventScroll: true });

	function prepareFocus(event) {
		if (!update || event.defaultPrevented || event.button !== 0 || document.activeElement === field) return;
		if (!$('#properties :focus')) return;
		// A pending edit can replace the clicked input before the browser focuses it.
		if (!finishPropertyEdit()) {
			event.preventDefault();
		} else if (!field.isConnected) {
			event.preventDefault();
			focusField();
		}
	}

	// Settings are submitted together. Properties redraw as each edit is saved.
	let committing = false;
	function commit() {
		if (committing) return;
		if (!Number.isFinite(field.valueAsNumber)) {
			field.value = value;
			return;
		}
		// Redrawing can blur a typed field and fire a second change event.
		const focused = document.activeElement === field;
		committing = true;
		try {
			update(field.valueAsNumber);
			if (focused) focusField();
		} finally {
			committing = false;
		}
	}
	if (update) field.addEventListener('change', commit);

	function step(direction, shift) {
		// Finishing a different field may have rebuilt this control.
		if (update && document.activeElement !== field && !finishPropertyEdit()) return;
		const target = document.getElementById(fieldId);
		if (!target) return;
		const next = nextStep(Number(target.value), shift ? increment * 10 : increment, direction);
		target.value = clamp(next, options.min ?? -Infinity, options.max ?? Infinity);
		target.dispatchEvent(new Event(update ? 'change' : 'input', { bubbles: true }));
		focusField();
	}

	field.addEventListener('keydown', (event) => {
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			step(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey);
			return;
		}
		if (!update || event.key !== 'Tab' || field.value === String(value)) return;
		// Saving redraws the inspector. Preserve the intended tab destination.
		const nodes = focusableControls();
		const next = nodes.indexOf(field) + (event.shiftKey ? -1 : 1);
		if (!nodes[next]) return;
		const targetId = nodes[next].id;
		event.preventDefault();
		commit();
		queueMicrotask(() => {
			const target = targetId ? document.getElementById(targetId) : focusableControls()[next];
			target?.focus();
		});
	});

	function stepButton(direction) {
		const action = direction > 0 ? 'Increase' : 'Decrease';
		const suffix = unit ? ' ' + unit : '';
		return btn(icon('step'), event => step(direction, event.shiftKey), {
			tabindex: -1,
			onpointerdown: event => event.preventDefault(),
			'aria-label': action + ' ' + name,
			title: action + ' by ' + increment + suffix + ' (Shift ' + increment * 10 + suffix + ')'
		});
	}

	return el('div', { class: 'field number-field', onpointerdown: prepareFocus },
		el('label', { for: fieldId, 'data-unit': unit }, label),
		el('div', { class: 'number-control' },
			stepButton(1),
			stepButton(-1),
			el('label', { class: 'number-value' }, field, unit ? el('span', {}, unit) : null)
		)
	);
}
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
let page = project.pages[0];
let selection = [];
let selected = null;
let cellSelection = null;
let zoom = .7, signatureStatus = '', keys = null;
let preview=false;
let settings=loadSettings();
const snapStep=()=>$('#snap').checked?settings.snapSize:0.1;
function setPreview(enabled) {
	preview = enabled;
	document.body.classList.toggle('preview', preview);
	$('#preview').setAttribute('aria-pressed', String(preview));
	$('#preview').title = preview ? 'Exit PDF preview (W)' : 'Preview PDF (W)';
	document.querySelectorAll('.sheet').forEach(sheet => sheet.inert = preview);
}
const zoomStorageKey='invoice-studio:zoom';
try{
  const saved=Number(localStorage.getItem(zoomStorageKey));
  const option=[...$('#zoom').options].find(option=>Number(option.value)===saved);
  if(option){zoom=saved;$('#zoom').value=option.value;}
}catch{}
let payment=null, xml=null;
const money=x=>Number(x).toLocaleString('en-IE',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false});
const euro=x=>Number(x).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false})+' €';
const serial=()=>invoiceFromProject(project);
const safeName=(name,limit=100)=> (name||'invoice').replace(/[^\p{L}\p{N}_.-]+/gu,'-').slice(0,limit);
function pdfName() {
	const number = project.invoice.number.trim() || project.name.trim() || 'invoice';
	return [number, project.invoice.buyer.name.trim()]
		.filter(Boolean)
		.join(' - ')
		.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
		.slice(0, 180)
		.replace(/[. ]+$/g, '') || 'invoice';
}

let printState = null;

function preparePrint() {
	if (printState) return;
	const { scrollLeft, scrollTop } = $('#viewport');
	printState = { scrollLeft, scrollTop };
}

function restoreAfterPrint() {
	if (!printState) return;
	const { scrollLeft, scrollTop } = printState;
	printState = null;
	// WebKit drops both offsets when print styles remove the scroll container.
	$('#viewport').scrollTo(scrollLeft, scrollTop);
}

window.addEventListener('beforeprint', preparePrint);
window.addEventListener('afterprint', restoreAfterPrint);

function saveLibrary(msg){
  try {
    if(storageError){status('Existing browser storage could not be read. Export this project to save changes.',true);return;}
    saveProjects(projects);localStorage.setItem('invoice-studio:active',project.id);status(msg);
  }catch(e){status('Could not save. Export JSON to keep your changes. '+e.message,true);}
}
function persist(msg='Saved in this browser'){
  project.modifiedAt=new Date().toISOString();
  saveLibrary(msg);
}
function change(msg){if(project.signature)signatureStatus='';persist(msg);draw();if(project.signature)checkSignature();}

// Keep layout history separate from the native undo stacks of text fields.
const layoutHistory = [];

function rememberLayout(entry) {
	layoutHistory.push(entry);
	if (layoutHistory.length > 100) layoutHistory.shift();
}

function saveGeometry(p, before, message = 'Frame geometry saved') {
	const unchanged = [...before].every(([frame, { x, y, w, h }]) =>
		frame.x === x && frame.y === y && frame.w === w && frame.h === h
	);
	if (unchanged) {
		// Restore clamped inputs without recording a move.
		drawProperties();
		return;
	}
	rememberLayout({ page: p, before });
	change(message);
}

function moveToPage(source, before, { destination, dx, dy }) {
	if (source === destination || !finishPropertyEdit()) return;
	let indices;
	try {
		indices = transferFrames(source, destination, before, dx, dy);
	} catch (error) {
		status(error.message, true);
		return;
	}
	rememberLayout({ page: source, before, destination, indices });
	setSelection(destination, [...indices.keys()]);
	const label = before.size === 1 ? 'frame' : before.size + ' frames';
	change('Moved ' + label + ' to page ' + (project.pages.indexOf(destination) + 1));
	$('.frame.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function updateGeometry(frame, patch) {
	const before = geometrySnapshot([frame]);
	Object.assign(frame, constrain(page, { ...before.get(frame), type: frame.type, ...patch }));
	saveGeometry(page, before);
}

function undoLayout() {
	while (layoutHistory.length) {
		const entry = layoutHistory.pop();
		if (!project.pages.includes(entry.page)) continue;
		if (entry.pageOrder) {
			// Pages may have been added or deleted since the reorder.
			const current = new Map(project.pages.map(p => [p.id, p]));
			const previous = entry.pageOrder.map(id => current.get(id)).filter(Boolean);
			const added = project.pages.filter(p => !entry.pageOrder.includes(p.id));
			project.pages = [...previous, ...added];
			change('Restored page order');
			revealPage();
			return;
		}
		const current = entry.destination ?? entry.page;
		if (!project.pages.includes(current)) continue;
		const frames = [...entry.before.keys()].filter(frame => current.frames.includes(frame));
		if (!frames.length) continue;
		if (entry.destination) {
			if (entry.page.frames.length + frames.length > maxFramesPerPage) {
				layoutHistory.push(entry);
				return status('Cannot undo this move. The original page is full.', true);
			}
			current.frames = current.frames.filter(frame => !entry.before.has(frame));
			for (const [frame, index] of entry.indices) {
				if (frames.includes(frame)) entry.page.frames.splice(index, 0, frame);
			}
		}
		setSelection(entry.page, frames, frames.includes(selected) ? cellSelection : null);
		for (const frame of frames) {
			const rect = entry.before.get(frame);
			// A page may have been resized since this move.
			const w = Math.min(rect.w, page.width);
			const h = Math.min(rect.h, page.height);
			Object.assign(frame, { w, h, x: Math.min(rect.x, page.width - w), y: Math.min(rect.y, page.height - h) });
		}
		change(frames.length > 1 ? 'Restored frame positions' : 'Restored frame position and size');
		$('#viewport').focus({ preventScroll: true });
		$('.frame.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		return;
	}
}

function setSelection(p, frames, cell = null) {
	page = p;
	selection = frames;
	// Content and resize controls are available only for a single frame.
	selected = frames.length === 1 ? frames[0] : null;
	cellSelection = selected ? cell : null;
}

function select(p, frame = null, cell = null, keepScroll = false) {
	if (keepScroll && p === page && !frame && !selection.length) return;
	setSelection(p, frame ? [frame] : [], cell);
	draw();
	if (!keepScroll) revealPage();
}

function revealPage() {
	document.getElementById('slot-' + page.id)?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function finishPropertyEdit() {
	const cell = $('#cell-entry');
	$('#properties :focus')?.blur();
	if (!cell?.hasAttribute('aria-invalid')) return true;
	cell.focus();
	return false;
}

function toggleFrame(p, frame) {
	if (!finishPropertyEdit()) return;
	const current = p === page ? selection : [];
	const frames = current.includes(frame) ? current.filter(f => f !== frame) : [...current, frame];
	setSelection(p, frames);
	draw();
}

function prepareSelection(event) {
	// Keep the target in place until the click. Blurring an edited cell
	// triggers a save which rebuilds both the canvas and the page item list.
	if (event.shiftKey) event.preventDefault();
}
function pickProject(p){
	layoutHistory.length = 0;
	project = p;
	setSelection(p.pages[0], []);
	signatureStatus = '';
	canvasWidth = 0;
  saveLibrary('Opened '+p.name);
  draw();
  if(p.signature)checkSignature();
}
function newFrame(type){
	if (page.frames.length >= maxFramesPerPage) {
		return status('This page already has ' + maxFramesPerPage + ' frames.', true);
	}
  let f;
  if(type==='text')f=makeText('Text frame','Edit this text in Properties.',16,26,82,27);
  else if(type==='table')f=makeTable(uniqueTableName(project),16,60,Math.min(172,page.width-16),40);
  else f=makeFrame(type,types[type].replace(' frame',''));
  if(type==='girocode'){
    const amount=defaultAmount(project);
    if(amount)f.bindings.amount={ast:amount};
  }
	Object.assign(f, constrain(page, f));
	page.frames.push(f);
	setSelection(page, [f]);
	change('Added ' + types[type].toLowerCase());
  document.querySelector('.frame.selected')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function draw() {
	// Browsers can read the PDF filename before beforeprint or after afterprint.
	const title = pdfName();
	if (document.title !== title) document.title = title;
	$('#project-name').value = project.name;
	const count = project.pages.length;
	$('#metrics').textContent = count + (count === 1 ? ' page' : ' pages') + '  ·  EUR';
	const fit = Object.keys(formats).find(key => {
		const [width, height] = formats[key];
		return width === page.width && height === page.height;
	});
	$('#format-caption').textContent = (fit || 'Custom') + '  ·  ' + page.width + ' × ' + page.height + ' mm';
	drawStructure();
	drawProperties();
	drawCanvas();
}
let structureDrag = null;

function clearStructureDrag() {
	structureDrag = null;
	for (const button of document.querySelectorAll('#layers button, #pages button')) {
		button.classList.remove('dragging', 'page-drop');
		delete button.dataset.drop;
	}
}

function reorderPage(moved, to) {
	const from = project.pages.indexOf(moved);
	if (from === to || from < 0 || !project.pages[to]) return;
	rememberLayout({ page: moved, pageOrder: project.pages.map(p => p.id) });
	project.pages.splice(from, 1);
	project.pages.splice(to, 0, moved);
	change('Moved page ' + (from + 1) + ' to ' + (to + 1));
	revealPage();
}

function pageButton(p, index) {
	const number = String(index + 1);
	function dropSide(event) {
		const bounds = button.getBoundingClientRect();
		const offset = event.clientX - (bounds.left + bounds.width / 2);
		// Dropping directly on a number moves the dragged page into that slot.
		if (Math.abs(offset) < 2) return project.pages.indexOf(structureDrag.page) < index ? 'after' : 'before';
		return offset < 0 ? 'before' : 'after';
	}

	const button = btn(el('span', { class: 'thumb' }, number), () => select(p), {
		'aria-current': p === page,
		'aria-label': 'Select page ' + number,
		'data-page-index': index,
		draggable: project.pages.length > 1,
		title: 'Page ' + number + ' · Drag to reorder pages or drop a page item here to move it',
		ondragstart(event) {
			structureDrag = { page: p };
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', p.id);
			button.classList.add('dragging');
		},
		ondragend: clearStructureDrag,
		ondragover(event) {
			if (!structureDrag || structureDrag.page === p) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = 'move';
			if (structureDrag.frames) button.classList.add('page-drop');
			else button.dataset.drop = dropSide(event);
		},
		ondragleave() {
			button.classList.remove('page-drop');
			delete button.dataset.drop;
		},
		ondrop(event) {
			if (!structureDrag || structureDrag.page === p) return;
			event.preventDefault();
			const { page: source, frames } = structureDrag;
			const after = dropSide(event) === 'after';
			clearStructureDrag();
			if (frames) {
				moveToPage(source, geometrySnapshot(frames), { destination: p });
				return;
			}
			const gap = index + (after ? 1 : 0);
			const from = project.pages.indexOf(source);
			reorderPage(source, from < gap ? gap - 1 : gap);
		}
	});
	return button;
}

function layerButton(layerPage, frame) {
	const button = btn(icon(iconType[frame.type]), event => {
		if (event.shiftKey) toggleFrame(layerPage, frame);
		else select(layerPage, frame);
	}, {
		'aria-pressed': selection.includes(frame),
		'aria-label': 'Select page item ' + frame.name,
		onpointerdown: prepareSelection,
		draggable: true,
		'data-layer': frame.id,
		title: 'Drag to reorder or drop onto a page icon to move. Shift-click to change the selection.',
		ondragstart(event) {
			const frames = selection.includes(frame) ? selection : [frame];
			structureDrag = { page: layerPage, frames };
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', frame.id);
			for (const item of frames) {
				$('#layers [data-layer="' + CSS.escape(item.id) + '"]').classList.add('dragging');
			}
		},
		ondragover(event) {
			if (!structureDrag?.frames || structureDrag.page !== layerPage || structureDrag.frames.includes(frame)) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = 'move';
			for (const node of document.querySelectorAll('#layers [data-drop]')) delete node.dataset.drop;
			const bounds = button.getBoundingClientRect();
			button.dataset.drop = event.clientY < bounds.y + bounds.height / 2 ? 'before' : 'after';
		},
		ondragleave() {
			delete button.dataset.drop;
		},
		ondragend: clearStructureDrag,
		ondrop(event) {
			if (!structureDrag?.frames || structureDrag.page !== layerPage || structureDrag.frames.includes(frame)) return;
			event.preventDefault();
			const { frames } = structureDrag;
			const bounds = button.getBoundingClientRect();
			const after = event.clientY >= bounds.y + bounds.height / 2;
			// The panel displays the topmost frame first.
			const ordered = [...layerPage.frames].reverse();
			const moved = ordered.filter(item => frames.includes(item));
			const remaining = ordered.filter(item => !frames.includes(item));
			remaining.splice(remaining.indexOf(frame) + (after ? 1 : 0), 0, ...moved);
			layerPage.frames = remaining.reverse();
			clearStructureDrag();
			change('Page item order saved');
			$('#layers [data-layer="' + CSS.escape(moved[0].id) + '"]')?.focus({ preventScroll: true });
		}
	});
	button.append(el('span', {}, frame.name));
	return button;
}

function showCurrentPageIcon() {
	$('#pages [aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function drawStructure() {
	const previous = $('#pages [aria-current=true]')?.dataset.pageIndex;
	$('#pages').replaceChildren(...project.pages.map(pageButton));
	if (Number(previous) !== project.pages.indexOf(page)) showCurrentPageIcon();
	$('#layers').replaceChildren(...[...page.frames].reverse().map(frame => layerButton(page, frame)));
}

// Only verified, public signature fields enter the display context. The
// underlying invoice used for signing and export never refers to its own stamp.
function displayFields(p = page) {
	const record = signatureStatus === 'valid' ? project.signature : null;
	const printable = printableSignatures.get(record);
	return {
		...project.invoice,
		...vatFields(project),
		get total() {
			try {
				return mappedTotal(project);
			} catch {
				return '#VALUE!';
			}
		},
		pages: { current: String(project.pages.indexOf(p) + 1), total: String(project.pages.length) },
		signature: {
			algo: record?.algorithm ?? '',
			publicKey: record?.publicKey ?? '',
			value: record?.signature ?? '',
			payload: record?.payload ?? '',
			payloadCompressed: printable?.payloadCompressed ?? '',
			proof: printable?.proof ?? ''
		}
	};
}
function expressionValue(text,tables,expressions,p){
  try{
    const ast=expressions?.[text]||compileFormula(text,tables);
    const value=evaluateFormula(ast,tables,displayFields(p));
    return typeof value==='number'&&!/\b(DAY|MONTH|YEAR)\s*\(/i.test(text)?money(value):String(value);
  }catch(error){return error.code||'#VALUE!';}
}
function resolveTemplate(text,expressions,p){
  return text.replace(/\{\{\s*([\w.]+|=(?:[^{}]|\{\{[^{}]+\}\})+)\s*\}\}/g,(_,key)=>{
    if(key.startsWith('='))return expressionValue(key,tableFrames(project),expressions,p);
    return invoiceField(displayFields(p),key)??'';
  });
}
function applyTextColors(node, style) {
	node.style.color = style.textColor ?? defaultTextColor;
	node.style.backgroundColor = style.backgroundColor ?? 'transparent';
}

function renderText(frame, p, tables) {
	const node = el('div', {class: 'frame-content frame-text'});
	applyTextColors(node, frame.style);
	node.style.fontSize = frame.style.size + 'pt';
	node.style.fontWeight = frame.style.bold ? '700' : '400';
	node.style.fontStyle = frame.style.italic ? 'italic' : 'normal';
	node.style.textAlign = frame.style.align;
  // Format explicit markers before substituting invoice fields, so fields are never markup.
  const expressions=[];
  const source=frame.text.replace(expressionPattern,(_,inline,standalone)=>{
    const text=inline||standalone;
    expressions.push(expressionValue(text,tables,frame.expressions,p));
    return '\u0000'+(expressions.length-1)+'\u0000';
  });
  const render=text=>resolveTemplate(text,null,p).replace(/\u0000(\d+)\u0000/g,(_,i)=>expressions[i]);
  for(const part of source.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/)){
    if(part.startsWith('**')&&part.endsWith('**')&&part.length>4)node.append(el('strong',{},render(part.slice(2,-2))));
    else if(part.startsWith('*')&&part.endsWith('*')&&part.length>2)node.append(el('em',{},render(part.slice(1,-1))));
    else node.append(render(part));
  }
  node.classList.toggle('trailing-newline',/[\r\n]$/.test(node.textContent));
  return node;
}
function cellText(table,r,c,tables,p){
  try{
    const raw=evaluateCell(tables,table.id,r.id,c.id,displayFields(p));
    const value=typeof raw==='string'?resolveTemplate(raw,r.cells[c.id].expressions,p):raw;
    if(value==='')return '';
    if(c.format==='currency'){
      const number=invoiceNumber(value);if(!Number.isFinite(number))throw Error('Not a currency amount.');
      return euro(number);
    }
    if(c.format==='duration')return formatDuration(durationMinutes(value));
    return String(value);
  }catch(e){return e.code||'#VALUE!';}
}
const referenceColors = Array.from({ length: 8 }, (_, index) => 'var(--reference-' + (index + 1) + ')');
function showReferences(frame=selected,cell=cellSelection,entry){
  const r=frame?.rows?.find(row=>row.id===cell?.row),c=frame?.columns?.find(col=>col.id===cell?.col);
  const references=r&&c?cellReferences(tableFrames(project),frame,r,c,entry):[];
  const key=$('#cell-references');
  // Keyboard focus can move over the canvas without selecting a new cell in Properties.
  const selectedCell=frame===selected&&cell?.row===cellSelection?.row&&cell?.col===cellSelection?.col;
  paintReferences(references,selectedCell?key:null);
}
function paintReferences(references,key){
  const boards=$('#artboards');
  for(const td of boards.querySelectorAll('td.referenced')){
    td.classList.remove('referenced');
    td.style.removeProperty('--reference-color');
  }
  if(key)key.replaceChildren();
  references.forEach(({table,left,right,top,bottom,label},index)=>{
    const color=referenceColors[index%referenceColors.length];
    if(key)key.append(el('span',{style:'--reference-color:'+color},label));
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
function editCell(p, frame, row, col) {
	if (selected !== frame || cellSelection?.row !== row || cellSelection?.col !== col) {
		select(p, frame, { row, col }, true);
	}
	const editor = $('#cell-entry');
	editor.focus();
	editor.select();
}

function reorderRow(p, frame, from, to, keyboard) {
	if (!finishPropertyEdit()) return;
	try {
		moveRow(project, frame, from, to);
	} catch (error) {
		status(error.message, true);
		return;
	}
	const col = selected === frame ? cellSelection?.col : null;
	setSelection(p, [frame], { row: frame.rows[to].id, col: col ?? frame.columns[0].id });
	change('Moved row ' + (from + 1) + ' to ' + (to + 1));
	if (keyboard) $('.frame.selected .row-handles').children[to].focus();
}

function renderTable(frame, p, tables) {
	const body = el('tbody');
	frame.rows.forEach((r, rowIndex) => {
		const tr = el('tr');
		const divider = rowDivider(r);
		const line = divider.width + 'pt solid ' + (r.divider ? 'var(--table-rule)' : 'var(--table-divider)');
		frame.columns.forEach((c, colIndex) => {
			const active = selected === frame && cellSelection?.row === r.id && cellSelection?.col === c.id;
			const value = cellText(frame, r, c, tables, p);
			const address = indexToAddress(colIndex) + (rowIndex + 1);
			const td = el('td', {
				'data-selected': active,
				'aria-label': c.label + ' row ' + (rowIndex + 1),
				title: value ? address + ' · ' + value : address,
				tabindex: 0,
				onclick: (event) => {
					event.stopPropagation();
					editCell(p, frame, r.id, c.id);
				},
				onkeydown: (event) => {
					if (event.key !== 'Enter' && event.key !== ' ') return;
					event.preventDefault();
					editCell(p, frame, r.id, c.id);
				},
				onfocus: () => showReferences(frame, { row: r.id, col: c.id }),
				onblur: () => showReferences()
			}, value || '\u00a0');
			td.classList.toggle('trailing-newline', /[\r\n]$/.test(value));
			td.style.borderTop = divider.top ? line : 'none';
			td.style.borderBottom = divider.bottom ? line : 'none';
			td.style.paddingBottom = (1.35 + (r.spaceAfter ?? 0)) + 'mm';
			td.style.textAlign = c.align || 'left';
			if (r.bold) td.style.fontWeight = '700';
			tr.append(td);
		});
		body.append(tr);
	});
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
  const table=el('table',{'aria-label':frame.name},widths,frame.showHeader===false?null:el('thead',{},el('tr',{},...headers)),body);
  if(frame.style?.size)table.style.fontSize=frame.style.size+'pt';
  if(frame.style?.lineHeight)table.style.lineHeight=frame.style.lineHeight;
  return el('div',{class:'frame-content'},table);
}
const qrFields=[
  ['recipient','Recipient','{{seller.name}}'],
  ['iban','IBAN','{{seller.iban}}'],
  ['amount','Amount · EUR',''],
  ['reference','Reference','{{number}}'],
  ['bic','BIC','{{seller.bic}}']
];
function parseBinding(text,tables){
  if(text.trim().startsWith('='))return {ast:compileFormula(text,tables)};
  if(!text.includes('{{='))return text;
  const binding={value:text};
  bindText(binding,tables);
  return binding;
}
function displayBinding(binding,tables){
  if(binding?.ast)return formatFormula(binding.ast,tables);
  if(typeof binding?.value==='string')return editableText(binding,tables);
  return binding||'';
}
function resolveBinding(binding,fallback,tables,p=page){
  if(binding?.ast)return evaluateFormula(binding.ast,tables,displayFields(p));
  const text=(binding?.value??binding??'').trim()||fallback;
  if(text.startsWith('='))return evaluateFormula(compileFormula(text,tables),tables,displayFields(p));
  return resolveTemplate(text,binding?.expressions,p);
}
function qrControls(frame,example){
  const tables=tableFrames(project);
  const fields=qrFields.map(([key,label,fallback])=>{
    const id='qr-'+key;
    const hint=el('span',{id:id+'-preview',class:'qr-preview'});
    const field=el('input',{id,value:displayBinding(frame.bindings?.[key],tables),
      placeholder:fallback||'Amount or '+example,'aria-describedby':hint.id,spellcheck:'false'});
    function refresh(){
      const text=field.value.trim();
      let references=[],value='';
      try{
        const saved=frame.bindings?.[key];
        const binding=saved?.ast&&field.value===displayBinding(saved,tables)?saved:parseBinding(text,tables);
        const expressions=binding.ast?[binding.ast]:Object.values(binding.expressions||{});
        references=formulaReferences(tables,expressions);
        if(!text||text.startsWith('=')||text.includes('{{')){
          const result=resolveBinding(binding,fallback,tables);
          value=key==='amount'&&typeof result==='number'?money(result):String(result);
        }
      }catch(error){value=error.code||'#VALUE!';}
      hint.textContent=value;
      hint.title=value;
      if(field===document.activeElement)paintReferences(references);
    }
    field.addEventListener('signaturechange',refresh);
    field.addEventListener('focus',refresh);
    field.addEventListener('input',refresh);
    field.addEventListener('blur',()=>paintReferences([]));
    field.addEventListener('keydown',event=>{if(event.key==='Enter')field.blur();});
    field.addEventListener('change',()=>{
      try{
        frame.bindings??={};
        frame.bindings[key]=parseBinding(field.value,tables);
        field.value=displayBinding(frame.bindings[key],tables);
        persist('Girocode binding saved');
        // Keep the inspector and its native Tab order intact when committing an edit.
        const content=$('.frame.selected .frame-content');
        if(content&&selected===frame)content.replaceChildren(...renderQR(frame,page,tables).childNodes);
      }catch(error){
        field.value=displayBinding(frame.bindings?.[key],tables);
        status(error.message,true);
      }
      refresh();
    });
    refresh();
    return el('div',{class:'field'},el('div',{class:'qr-label'},el('label',{for:id},label),hint),field);
  });
  return group('Bank transfer QR',...fields,
    check('White background and safe zone',Boolean(frame.quietZone),enabled=>{
      frame.quietZone=enabled;
      persist('Girocode appearance saved');
      drawCanvas();
    }),
    el('p',{},'Enter an amount or link a total cell, e.g. '+example+'. Other fields default to invoice data. Use shortcodes like {{seller.iban}} or “Invoice {{number}}”.'),
    el('p',{},'You can leave BIC blank for German and other EEA IBANs.'),
    el('p',{},'Check that the payment data match the invoice before exporting.'));
}
function renderQR(frame,p,tables){
  const node=el('div',{class:'frame-content'});
  if(!payment)return node;
  try{
    const values=Object.fromEntries(qrFields.map(([key,,fallback])=>[key,resolveBinding(frame.bindings?.[key],fallback,tables,p)]));
    if(String(values.amount).trim()==='')throw Error('Enter an amount or reference a total cell.');
    const q=payment.makeGirocode({...values,quietZone:frame.quietZone});
    const src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(q.svg);
    node.append(el('img',{src,alt:'SEPA bank transfer QR code',style:'width:100%;height:100%;object-fit:contain;object-position:left top;display:block'}));
  }catch(e){node.append(el('p',{class:'error','data-print-hide':true},e.message));}
  return node;
}
function renderSignature(frame){
  const s=project.signature;
  const node=el('div',{class:'frame-content signature'+(frame.includeProof?' with-proof':'')});
  if(s&&signatureStatus==='valid'&&frame.includeProof){
    const proof=printableSignatures.get(s)?.proof;
    node.append(proof||el('p',{class:'error','data-print-hide':true},'Use a browser with gzip support to print the verification block.'));
  }
  else if(s&&signatureStatus==='valid')node.append(s.algorithm,' ',s.signature,el('br'), 'Public key ',s.publicKey);
  else node.append(el('p',{class:'error','data-print-hide':true},s?'Signature needs verification or re-signing.':'No signature. Use Properties to sign.'));
  return node;
}
const renderers={text:renderText,table:renderTable,girocode:renderQR,signature:renderSignature};
let canvasWidth=0;
function centerCanvas(){
  const viewport=$('#viewport');
  const range=viewport.scrollWidth-viewport.clientWidth;
  if(!viewport.clientWidth || range<=0)return false;
  viewport.scrollLeft=range/2;
  return true;
}
// A hidden tab or embedding panel can have no scroll range at startup.
// Stop observing after the first visible layout so later edits keep the user's pan.
const initialLayout=new ResizeObserver(()=>{
  if(centerCanvas())initialLayout.disconnect();
});
function drawCanvas() {
	const boards = $('#artboards');
	const tables = tableFrames(project);
	const viewport = $('#viewport');
	const width = Math.max(...project.pages.map(p => p.width)) * zoom;
	const showGrid = $('#grid').checked;

	// WebKit can reset the scroll position while replaceChildren rebuilds the pages.
	const left = viewport.scrollLeft;
	const top = viewport.scrollTop;
	// With half a viewport of space on each side, scrollLeft measures the
	// position under the viewport centre relative to the widest page.
	let anchor = 0.5;
	if (canvasWidth && width !== canvasWidth) {
		const range = viewport.scrollWidth - viewport.clientWidth;
		// Keep pixel rounding from accumulating over repeated zoom changes.
		if (range > 0 && Math.abs(left - range / 2) > 1) {
			anchor = left / range;
		}
	}

	boards.style.setProperty('--page-span', width + 'mm');
	clearRowHandles();
	boards.replaceChildren(...project.pages.map((p, i) => {
		const slot = el('div', {class: 'slot', id: 'slot-' + p.id});
		slot.style.setProperty('--sheet-w', p.width + 'mm');
		slot.style.setProperty('--sheet-h', p.height + 'mm');
		slot.style.setProperty('--zoom', zoom);
		slot.style.page = 'sheet' + i;

		const sheet = el('section', {
			class: 'sheet',
			'data-page-index': i,
			'aria-label': 'Canvas page ' + (i + 1),
			onclick: () => select(p, null, null, true)
		});
		sheet.inert = preview;
		const guides = pageGuides(p, settings, showGrid);
		const positions = new Map();

		for (const f of p.frames) {
			const isSelected = selection.includes(f);
			const frame = el('div', {
				class: isSelected ? 'frame selected' : 'frame',
				'data-frame': f.id,
				onclick: event => {
					event.stopPropagation();
					if (event.target.closest('.move, .grip, .row-handles')) return;
					if (f !== selected) select(p, f, null, true);
					if (f.type === 'text') $('#frame-text-entry')?.focus();
				}
			});
			const content = renderers[f.type](f, p, tables);
			// Intercept Shift-click before table cells and headings open their editors.
			content.addEventListener('pointerdown', prepareSelection);
			content.addEventListener('click', event => {
				if (!event.shiftKey) return;
				event.stopPropagation();
				toggleFrame(p, f);
			}, true);
			content.style.fontFamily = f.style?.fontFamily || defaultFontFamily(f.type);
			if (f.style?.size) content.style.fontSize = f.style.size + 'pt';
			if (f.style?.lineHeight) content.style.lineHeight = f.style.lineHeight;
			frame.append(content);
			if (f.type === 'table' && (!isSelected || selection.length === 1)) {
				addRowHandles(frame, f, (from, to, keyboard) => reorderRow(p, f, from, to, keyboard));
			}

			if (isSelected) {
				const move = btn(f.name, () => {}, {
					class: 'move',
					title: 'Drag to move ' + f.name + ' here, onto another page or onto its icon. Hold Shift to lock direction.'
				});
				frame.append(move);
			}
			if (f === selected) {
				frame.append(btn('', () => {}, {
					class: 'grip',
					'aria-label': 'Resize ' + f.name,
					title: 'Drag to resize. Hold Shift to change only width or height.'
				}));
			}
			bindFrame(frame, f, {
				page: p,
				pages: project.pages,
				guides,
				positions,
				getSnapSize: snapStep,
				onChange(before, drop) {
					if (drop) moveToPage(p, before, drop);
					else saveGeometry(p, before);
					viewport.focus({ preventScroll: true });
				}
			});
			sheet.append(frame);
		}
		const title = el('span', { class: 'sheet-title' }, 'PAGE ' + (i + 1));
		slot.append(title, guides, sheet);
		return slot;
	}));

	if (!canvasWidth) {
		viewport.scrollTop = 0;
		centerCanvas();
	} else {
		viewport.scrollLeft = width === canvasWidth ? left : anchor * (viewport.scrollWidth - viewport.clientWidth);
		viewport.scrollTop = top;
	}
	canvasWidth = width;
	setupPrint(project.pages);
	showReferences();
}

function setCell(frame, row, column, editor) {
	const value = editor.value;
	editor.removeAttribute('aria-invalid');
	try {
		const cell = value.startsWith('=')
			? { value: '', formula: compileFormula(value, tableFrames(project), frame.id) }
			: { value };
		if (!cell.formula && value.includes('{{=')) bindText(cell, tableFrames(project));
		row.cells[column.id] = cell;
	} catch (error) {
		editor.setAttribute('aria-invalid', 'true');
		status(error.message, true);
		return;
	}
	change('Cell saved');
}
function fontControls(frame) {
	const family = frame.style?.fontFamily || defaultFontFamily(frame.type);
	const size = frame.style?.size ?? (frame.type === 'table' ? 9.5 : frame.type === 'signature' ? 9 : 11);
	const lineHeight = frame.style?.lineHeight ?? (frame.type === 'text' ? 1.19 : frame.type === 'table' ? 1.25 : 1.3);
	const update = value => {
		const clean = value.trim() || defaultFontFamily(frame.type);
		if (!CSS.supports('font-family', clean)) {
			return status('Enter a valid font family, for example "Avenir Next", sans-serif.', true);
		}
		frame.style = { ...frame.style, fontFamily: clean };
		change('Frame font saved');
	};
	const preset = fontFamilies.some(([value]) => value === family) ? family : '';
	return group('Font',
		dropdown('Font preset', [...fontFamilies, ['', 'Custom font family']], preset, value => {
			if (value) return update(value);
			$('#font-family')?.focus();
			$('#font-family')?.select();
		}),
		input('Font family', family, update, {
			id: 'font-family',
			maxlength: 500,
			placeholder: '"Avenir Next", sans-serif',
			spellcheck: 'false'
		}),
		numberInput('Size', size, value => {
			frame.style = { ...frame.style, size: clamp(value, 6, 96) };
			change();
		}, { unit: 'pt', min: 6, max: 96, increment: 0.5 }),
		numberInput('Line height', lineHeight, value => {
			frame.style = { ...frame.style, lineHeight: clamp(value, 0.5, 5) };
			change();
		}, { min: 0.5, max: 5, increment: 0.01 }),
		el('p', {}, 'Enter an installed font name or a comma-separated fallback list. Unavailable fonts use a fallback.')
	);
}
function textAppearance(frame) {
	const {style} = frame;
	const transparent = el('input', {type: 'checkbox', checked: !style.backgroundColor});

	// Keep the native color picker and the hex field mounted during live changes.
	function colorField(label, key, fallback) {
		const background = key === 'backgroundColor';
		const picker = el('input', {
			type: 'color',
			id: 'frame-' + key,
			value: style[key] ?? fallback
		});
		const hex = el('input', {
			type: 'text',
			'aria-label': label + ' hex',
			spellcheck: 'false',
			placeholder: background ? 'None' : fallback,
			value: style[key] ?? (background ? '' : fallback)
		});

		function setColor(value) {
			if (selected !== frame) return;
			hex.value = value ?? '';
			if (value) picker.value = value;
			if (background) transparent.checked = !value;
			if (style[key] === value) return;
			if (value) style[key] = value;
			else delete style[key];
			applyTextColors($('.frame.selected .frame-text'), style);
			persist('Frame colors saved');
		}

		const pick = () => setColor(picker.value);
		picker.addEventListener('input', pick);
		picker.addEventListener('change', pick);
		hex.addEventListener('change', () => {
			const raw = hex.value.trim();
			if (background && !raw) return setColor(undefined);
			const value = raw.startsWith('#') ? raw : '#' + raw;
			if (isRGBColor(value)) {
				setColor(value.toLowerCase());
			} else {
				hex.value = style[key] ?? (background ? '' : fallback);
				status('Use a six-digit RGB color such as #2468AC.', true);
			}
		});
		hex.addEventListener('keydown', event => {
			if (event.key === 'Enter') hex.blur();
		});
		if (background) {
			transparent.addEventListener('change', () => {
				setColor(transparent.checked ? undefined : picker.value);
			});
		}
		return el('div', {class: 'field'},
			el('label', {for: picker.id}, label),
			el('div', {class: 'color-control'}, picker, hex)
		);
	}

	const max = Math.min(frame.w, frame.h) / 2;
	const padding = numberInput('Padding', textPadding(frame), value => {
		style.padding = clamp(value, 0, max);
		change('Frame padding saved');
	}, { unit: 'mm', min: 0, max });

	return group('Appearance',
		cols(
			colorField('Text color', 'textColor', defaultTextColor),
			colorField('Background color', 'backgroundColor', '#ffffff')
		),
		el('label', {class: 'field-inline'}, transparent, 'Transparent background'),
		padding
	);
}

function tableControls(frame){
  const rowIdx=frame.rows.findIndex(r=>r.id===cellSelection?.row), colIdx=frame.columns.findIndex(c=>c.id===cellSelection?.col);
  const r=frame.rows[rowIdx],c=frame.columns[colIdx];
  const addRow=(before=false)=>{
    if(frame.rows.length>=500)return status('Table already has 500 rows.',true);
    const nr=insertRow(frame,rowIdx,before,id());
    cellSelection={row:nr.id,col:(c||frame.columns[0]).id};change('Inserted row');
  };
  const addCol=(before=false)=>{
    if(frame.columns.length>=52)return status('Table already has 52 columns.',true);
    const nc={id:id(),label:'Column '+(frame.columns.length+1)};
    frame.columns.splice(before&&c?colIdx:c?colIdx+1:frame.columns.length,0,nc);
    frame.rows.forEach(x=>x.cells[nc.id]={value:''});cellSelection={row:(r||frame.rows[0]).id,col:nc.id};change('Inserted column');
  };
  const entry=r&&c?r.cells[c.id]:null;
  const shown=entry?.formula?formatFormula(entry.formula,tableFrames(project),frame.id):entry?.expressions?editableText(entry,tableFrames(project)):entry?.value??'';
  const refreshReferences=e=>{
    const value=e.target.value;
    if(value===shown)return showReferences();
    let entry={value};
    if(value.startsWith('=')){
      try{entry={formula:compileFormula(value,tableFrames(project),frame.id)};}
      catch{ /* Clear highlights while a formula is incomplete. Validation runs on save. */ }
    }
    showReferences(frame,{row:r.id,col:c.id},entry);
  };
	function cellKeydown(event) {
		if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
		const editor = event.target;
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			editor.blur();
			return;
		}
		if (event.key !== 'Tab') return;
		event.preventDefault();
		const width = frame.columns.length;
		const direction = event.shiftKey ? -1 : 1;
		const next = rowIdx * width + colIdx + direction;
		// Blur commits a changed value and may rebuild the inspector.
		editor.blur();
		if (editor.hasAttribute('aria-invalid')) {
			editor.focus();
			return;
		}
		if (next < 0 || next >= frame.rows.length * width) {
			// At either end, resume normal Tab order in the rebuilt inspector.
			const controls = focusableControls($('#properties'));
			controls[controls.indexOf($('#cell-entry')) + direction]?.focus();
			return;
		}
		editCell(page, frame, frame.rows[Math.floor(next / width)].id, frame.columns[next % width].id);
		$('.frame.selected td[data-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	const field = r && c
		? ctrl('Cell ' + indexToAddress(colIdx) + (rowIdx + 1), el('textarea', {
			id: 'cell-entry',
			rows: 3,
			value: shown,
			placeholder: c.format === 'duration'
				? '2h 45m or 2:45h'
				: 'Text, {{shortcode}}, or formula. Shift+Enter for a new line.',
			onfocus: refreshReferences,
			oninput: refreshReferences,
			onblur: refreshReferences,
			onchange: (event) => setCell(frame, r, c, event.target),
			onkeydown: cellKeydown
		}))
		: el('p', {}, 'Select a header to edit its heading, or a cell to edit its value and row dividers.');
  const header=c?input('Column heading',c.label,v=>{c.label=v;change('Column heading saved');},{id:'column-heading'}):null;
  header?.querySelector('input').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();}});
	const weight = Number.isFinite(c?.width) ? c.width : Math.round(100 / frame.columns.length);
	const columnWidth = c ? numberInput('Column width weight', weight, value => {
		c.width = clamp(value, 1, 100);
		change();
	}, { min: 1, max: 100 }) : null;
	const setDivider = (key, value) => {
		r.divider = { ...rowDivider(r), [key]: value };
		change('Row divider saved');
	};
	const dividers = r ? group('Row ' + (rowIdx + 1) + ' dividers',
		check('Bold row', Boolean(r.bold), value => {
			r.bold = value;
			change();
		}),
		check('Divider on top', rowDivider(r).top, value => setDivider('top', value)),
		check('Divider on bottom', rowDivider(r).bottom, value => setDivider('bottom', value)),
		numberInput('Line width', rowDivider(r).width, value => {
			setDivider('width', clamp(value, 0.1, 10));
		}, { unit: 'pt', min: 0.1, max: 10, increment: 0.05 }),
		numberInput('Space after', r.spaceAfter ?? 0, value => {
			r.spaceAfter = clamp(value, 0, 100);
			change('Row spacing saved');
		}, {
			unit: 'mm',
			min: 0,
			max: 100,
			title: 'Extra bottom padding for every cell in this row.'
		})
	) : null;
  const references=r&&c?el('div',{id:'cell-references',role:'group','aria-label':'Referenced cells'}):null;
  return el('div',{},group('Table',field,references,header,columnWidth,
    c?cols(dropdown('Column alignment',[['left','Left'],['center','Center'],['right','Right']],c.align||'left',value=>{c.align=value;change();}),dropdown('Column format',[['plain','Plain'],['currency','EUR'],['duration','Duration']],c.format||'plain',value=>{c.format=value;change();})):null,
    check('Show column headings',frame.showHeader!==false,value=>{frame.showHeader=value;change();}),
    row(btn('+ Row',()=>addRow()),btn('+ Column',()=>addCol()),btn('Insert row before',()=>addRow(true),{disabled:!r}),btn('Insert column before',()=>addCol(true),{disabled:!c})),
    row(btn('Delete row',()=>{frame.rows.splice(rowIdx,1);cellSelection=null;change();},{disabled:!r||frame.rows.length===1,class:'danger'}),btn('Delete column',()=>{frame.columns.splice(colIdx,1);frame.rows.forEach(x=>delete x.cells[c.id]);cellSelection=null;change();},{disabled:!c||frame.columns.length===1,class:'danger'})),
    el('p',{},'Use =SUM(B1:B3), =ROUND(B1*Rates!C1, 2) or =DUR2MINUTES(B1). Duration arithmetic uses hours.')),dividers);
}
function alignmentTools() {
	const distribute = selection.length >= 3;
	function action(label, symbol, axis, mode) {
		const spacing = mode === 'distribute';
		const disabled = spacing && !distribute;
		const button = btn(icon(symbol), () => {
			const before = geometrySnapshot(selection);
			try {
				arrangeFrames(page, selection, axis, mode);
			} catch (error) {
				status(error.message, true);
				return;
			}
			saveGeometry(page, before, label + ' · ' + selection.length + ' frames');
		}, {
			title: disabled ? 'Select at least three frames to distribute centers' : label,
			'aria-label': label,
			disabled
		});
		if (spacing) button.append(axis === 'x' ? 'Horizontal' : 'Vertical');
		return button;
	}

	return el('div', { class: 'alignment-tools' },
		group('Align selection',
			row(
				action('Align left', 'align-left', 'x', 'start'),
				action('Align horizontal centers', 'align-center-x', 'x', 'center'),
				action('Align right', 'align-right', 'x', 'end'),
				action('Align top', 'align-top', 'y', 'start'),
				action('Align vertical centers', 'align-center-y', 'y', 'center'),
				action('Align bottom', 'align-bottom', 'y', 'end')
			)
		),
		group('Distribute centers',
			row(
				action('Distribute horizontally', 'distribute-x', 'x', 'distribute'),
				action('Distribute vertically', 'distribute-y', 'y', 'distribute')
			),
			distribute ? null : el('p', {}, 'Select at least three frames to distribute their centers.')
		)
	);
}

function deletePage() {
	if (project.pages.length === 1) return;
	if (page.frames.length && !confirm('Delete this page and its frames?')) return;
	const index = project.pages.indexOf(page);
	project.pages.splice(index, 1);
	setSelection(project.pages[index] ?? project.pages.at(-1), []);
	change('Deleted page ' + (index + 1));
	revealPage();
}

function drawProperties() {
	const target = $('#properties');
	target.replaceChildren();
	$('#selection-count').textContent = selection.length > 1 ? selection.length + ' selected' : '';
	if (selection.length > 1) {
		target.append(alignmentTools());
		return;
	}
	if (!selected) {
		const limits = { unit: 'mm', min: 50, max: 1000 };
		const preset = Object.keys(formats).find(key => {
			const [width, height] = formats[key];
			return width === page.width && height === page.height;
		});
		const paper = group('Page size',
			dropdown('Preset', [['', 'Custom'], ...Object.keys(formats).map(key => [key, key])], preset || '', value => {
				if (formats[value]) resizePage(...formats[value]);
			}),
			cols(
				numberInput('Width', page.width, value => resizePage(value, page.height), limits),
				numberInput('Height', page.height, value => resizePage(page.width, value), limits)
			),
			row(
				btn('Rotate page', () => resizePage(page.height, page.width)),
				btn('Delete page', deletePage, { disabled: project.pages.length === 1, class: 'danger' })
			)
		);
		target.append(paper, group('Canvas',
			el('p', {}, 'Shift-click frames on the page or in Page Items to align or distribute them.'),
			el('p', {}, 'Grid ' + settings.gridSize + ' mm · Snap ' + settings.snapSize + ' mm'),
			el('p', {}, 'Arrow keys move the selection by 1 mm. Hold Shift to move by 10 mm.')
		));
		return;
	}
	const f = selected;
  const amount=defaultAmount(project);
  const example=amount?.type==='ref'?formatFormula(amount,tableFrames(project)):'=Items!E6';
	const dimension = (label, key) => numberInput(label, f[key], value => {
		updateGeometry(f, { [key]: value });
	}, { unit: 'mm', 'data-geometry': key });
	const name = input('Name', f.name, value => {
		const clean = value.trim();
		if (!clean) return status('Name cannot be blank.', true);
		if (f.type === 'table' && tableFrames(project).some(t => t !== f && t.name.toLowerCase() === clean.toLowerCase())) {
			return status('Use a unique table name.', true);
		}
		f.name = clean;
		change();
	});
	const dimensions = cols(
		el('div', {}, dimension('X', 'x'), dimension('Y', 'y')),
		el('div', {}, dimension('Width', 'w'), dimension('Height', 'h'))
	);
	const actions = row(
		btn('Send back', () => {
			page.frames.splice(page.frames.indexOf(f), 1);
			page.frames.unshift(f);
			change();
		}),
		btn('Bring front', () => {
			page.frames.splice(page.frames.indexOf(f), 1);
			page.frames.push(f);
			change();
		}),
		btn('Delete frame', () => {
			if (!confirm('Delete ' + f.name + '?')) return;
			page.frames.splice(page.frames.indexOf(f), 1);
			setSelection(page, []);
			change();
		}, { class: 'danger' })
	);
	target.append(group(types[f.type], name, dimensions, actions));
	if (f.type === 'text') target.append(textAppearance(f));
	if (f.type !== 'girocode') target.append(fontControls(f));
  if(f.type==='text'){
    const editor=el('textarea',{value:editableText(f,tableFrames(project)),id:'frame-text-entry',oninput:e=>{
      f.text=e.target.value;bindText(f,tableFrames(project));
      persist();drawCanvas();
    }});
    const wrap=marker=>{
      const a=editor.selectionStart,b=editor.selectionEnd;if(a===b){editor.focus();return;}
      editor.setRangeText(marker+editor.value.slice(a,b)+marker,a,b,'select');f.text=editor.value;bindText(f,tableFrames(project));persist();drawCanvas();editor.focus();
    };
    target.append(group('Text',ctrl('Content',editor),row(btn('B',()=>wrap('**'),{title:'Bold selected text','aria-label':'Bold selected text'}),btn('I',()=>wrap('*'),{title:'Italicize selected text','aria-label':'Italicize selected text'})),
      dropdown('Alignment',[['left','Left'],['center','Center'],['right','Right']],f.style.align,v=>{f.style.align=v;change();}),
      check('Bold frame',Boolean(f.style.bold),v=>{f.style.bold=v;change();}),check('Italic frame',Boolean(f.style.italic),v=>{f.style.italic=v;change();}),el('p',{},'Use {{number}}, {{buyer.name}}, {{seller.iban}} or Page {{pages.current}} of {{pages.total}}. Link a cell with '+example+' or write Total {{'+example+'}} EUR.')));
  }
  if(f.type==='table')target.append(tableControls(f));
  if(f.type==='girocode')target.append(qrControls(f,example));
  if(f.type==='signature')target.append(group('Document signature',
    el('p',{},keys?'A signing key is unlocked in this tab.':'No key unlocked. Open Signing keys to create or import one.'),
    check('Include signed data for verification',Boolean(f.includeProof),v=>{f.includeProof=v;change();}),
    el('p',{},'Anyone can read the included data. Recipients can paste the entire IS1 block into the ',verifierLink(),'. Share your public key separately.'),
    row(btn('Signing keys',openKeys),btn('Sign invoice',()=>signCurrentInvoice().catch(e=>status(e.message,true)),{disabled:!keys}),btn('Verify',async()=>{await checkSignature();status(signatureStatus==='valid'?'Signature matches this invoice.':'Signature is missing or does not match.',signatureStatus!=='valid');},{disabled:!project.signature}))));
}
function resizePage(width, height) {
	if (!(width >= 50 && height >= 50 && width <= 1000 && height <= 1000)) {
		return status('Page dimensions must be 50–1,000 mm.', true);
	}
	page.width = width;
	page.height = height;
	page.frames.forEach(frame => Object.assign(frame, constrain(page, frame)));
	change('Page dimensions saved');
}
const projectDateFormat=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
function projectDate(value){
  if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))return el('span',{title:'Date unavailable'},'—');
  const date=new Date(value);
  return el('time',{datetime:date.toISOString(),title:date.toLocaleString()},projectDateFormat.format(date));
}
function addProject(p){
  projects.push(p);
  $('#library').close();
  pickProject(p);
}
function deleteProject(p){
  if(!confirm('Delete '+p.name+' from this browser?'))return;
  projects=projects.filter(x=>x!==p);
  if(!projects.length)projects=[createProject()];
  if(p===project)pickProject(projects[0]);else saveLibrary('Deleted '+p.name);
  drawLibrary();
}
function drawLibrary(){
  $('#project-list tbody').replaceChildren(...projects.map(p=>el('tr',{},
    el('th',{scope:'row'},btn(p.name,()=>{$('#library').close();pickProject(p);},{'aria-current':p===project,title:'Open '+p.name})),
    el('td',{},projectDate(p.createdAt)),el('td',{},projectDate(p.modifiedAt)),
    el('td',{},
      btn('Duplicate',()=>addProject(duplicateProject(p,projects)),{'aria-label':'Duplicate '+p.name}),
      btn('Delete',()=>deleteProject(p),{class:'danger','aria-label':'Delete '+p.name})
    )
  )));
}
function invoiceDraft(){
  const invoice=structuredClone(project.invoice);
  const data=[invoice,invoice.seller,invoice.buyer];
  [...$('#invoice-fields').children].forEach((group,i)=>group.querySelectorAll('[data-key]').forEach(f=>data[i][f.dataset.key]=f.value.trim()));
  return invoice;
}
function openInvoice(){
  const form=$('#invoice-fields');
  const hints={
    iban:'Required for Girocode',bic:'Required for Girocode only with a non-EEA IBAN',
    taxId:'Enter your tax number if you have no VAT ID.',
    identifier:'Without a VAT ID, enter this or a legal registration ID. Use a supplier number agreed with your buyer.'
  };
  function fieldset(title,data,fields,prefix=''){
    const seller=prefix==='seller.';
    const controls={},dots={};
    const group=el('fieldset',{},el('legend',{},title),cols(...Object.entries(fields).map(([k,label])=>{
      let input;
      if(k==='endpointScheme'){
        const options=[['EM','Email address (EM)'],['0088','Global Location Number (0088)']];
        if(!seller)options.push(['0204','Leitweg-ID (0204)']);
        input=el('select',{},...options.map(([value,name])=>el('option',{value},name)));
        input.value=data[k]||'EM';
      }else input=el('input',{value:data[k],type:k.endsWith('Date')?'date':'text',autocomplete:'off'});
      input.dataset.key=k;
      controls[k]=input;
      dots[k]=el('span',{class:'dot'});
      const field=ctrl(el('span',{class:'field-label'},dots[k],label,el('code',{class:'field-shortcode'},'{{'+prefix+k+'}}')),input);
      if(seller&&hints[k])field.append(el('span',{},hints[k]));
      return field;
    })));
    function refresh(){
      const value=k=>controls[k].value.trim();
      const required=new Set(prefix?['name','street','city','postcode','country','endpointScheme']:Object.keys(fields));
      if(prefix){
        const useEmail=value('endpointScheme')==='EM';
        controls.endpoint.placeholder=useEmail?'Defaults to email':value('endpointScheme')==='0088'?'13-digit GLN':'Leitweg-ID';
        if(!useEmail||!value('email')||value('endpoint'))required.add('endpoint');
        if(seller){
          for(const k of ['contactName','phone','email','iban'])required.add(k);
          if(value('vatId'))required.add('vatId');
          else{
            required.add('taxId');
            if(!value('taxId')||(!value('identifier')&&!value('registrationId')))required.add('vatId');
            if(!value('registrationId'))required.add('identifier');
            if(!value('identifier'))required.add('registrationId');
          }
        }else if(useEmail&&!value('endpoint'))required.add('email');
      }
      for(const [key,dot] of Object.entries(dots)){
        const active=required.has(key);
        dot.hidden=!active;
        dot.className='dot '+(value(key)?'filled':'missing');
        dot.title=value(key)?'Filled':'Required for XRechnung or choose an alternative';
        controls[key].setAttribute('aria-required',String(active));
      }
    }
    group.oninput=refresh;
    refresh();
    return group;
  }
  const buyerKeys=['name','street','city','postcode','country','email','endpoint','endpointScheme','vatId'];
  form.replaceChildren(fieldset('Invoice',project.invoice,invoiceFields),fieldset('Seller',project.invoice.seller,partyFields,'seller.'),
    fieldset('Buyer',project.invoice.buyer,Object.fromEntries(buyerKeys.map(k=>[k,partyFields[k]])),'buyer.'));
  $('#invoice-dialog').showModal();
}
const printableSignatures=new WeakMap();
async function prepareProof(record){
  if(printableSignatures.has(record))return;
  // An unavailable compressor should never invalidate an existing signature.
  try{printableSignatures.set(record,await signing.printableSignature(record));}
  catch{status('Could not prepare the verification block. Use a browser with gzip support.',true);}
}
const verifierLink=()=>el('a',{href:'verify.html',target:'_blank',rel:'noopener'},'offline verifier');
let verificationRound=0;
async function signCurrentInvoice() {
	const target = project;
	const pair = keys;
	const record = await signing.signPayload(resolvePayload(project), pair);
	await prepareProof(record);
	if (project !== target || keys !== pair || record.payload !== resolvePayload(project)) {
		throw Error('Invoice or key changed during signing. Sign again.');
	}
	verificationRound++;
	// Freeze the default in the project so a future default cannot change its meaning.
	if (!project.signingTemplate) setTemplate(project, templateText(project));
	project.signature = record;
	signatureStatus = 'valid';
	persist('Signed the current payload');
	draw();
}
async function checkSignature(){
  const n=++verificationRound,p=project,signature=p.signature;
  let result='';
  if(signature){
    try{
			const matches = signature.payload === resolvePayload(p);
			result = matches && await signing.verifySignatureRecord(signature) ? 'valid' : 'invalid';
      if(result==='valid')await prepareProof(signature);
    }catch{result='invalid';}
  }
  if(n!==verificationRound||p!==project)return;
  signatureStatus=result;drawCanvas();
	$('#key-panel .invoice-signature')?.dispatchEvent(new Event('signaturechange'));
  if(selected?.type==='girocode')$('#properties').querySelectorAll('input[id^="qr-"]').forEach(field=>field.dispatchEvent(new Event('signaturechange')));
}
function openKeys(){
  renderKeyDialog();
  $('#key-dialog').showModal();
}
$('#key-dialog').addEventListener('close',()=>$('#key-panel').replaceChildren());

function renderKeyDialog(showSignature=false){
  const panel=$('#key-panel'), pair=keys;
  const notice=el('p',{role:'status'},pair?'A key is unlocked in this tab. It is not stored in your project.':'No key is unlocked.');
  const current=()=>notice.isConnected&&$('#key-dialog').open;
  const report=message=>{notice.textContent=message;notice.scrollIntoView({block:'nearest'});};
  const password=(autocomplete='off')=>el('input',{type:'password',autocomplete});
  const section=(title,expanded,...children)=>{
    const details=el('details',{},el('summary',{},title),el('div',{class:'key-content'},...children));
    details.open=expanded;
    return details;
  };
  const readout=(label,value,multiline=false)=>{
    const attrs={value,readonly:true,spellcheck:'false',autocomplete:'off','aria-label':label};
    const field=multiline?el('textarea',{...attrs,rows:3}):el('input',attrs);
    const copy=btn('Copy',async()=>{
      try{await navigator.clipboard.writeText(field.value);report(label+' copied to the clipboard.');}
      catch{field.focus();field.select();report('Copy the selected text with your keyboard.');}
    },{'aria-label':'Copy '+label.toLowerCase()});
    return el('div',{class:'key-readout'},ctrl(label,field),copy);
  };
  async function replaceKey(load){
    try{
      const next=await load();
      if(!current()||keys!==pair)return;
      if(pair&&!confirm('Replace the unlocked key in this tab? Save a backup first. You will lose access to the current key unless you have a copy.'))return;
      keys=next;
      renderKeyDialog();drawProperties();
    }catch(error){if(current())report(error.message);}
  }

  const prefix='invoice-studio:signing-key:v1:';
  const saved=new Map();
  let storageAvailable=true;
  const warnings=[];
  try{
    for(const name of Object.keys(localStorage).filter(name=>name.startsWith(prefix))){
      try{
        const {note,backup}=JSON.parse(localStorage.getItem(name));
        if(typeof note!=='string'||!backup?.publicKey||prefix+backup.publicKey!==name)throw Error();
        saved.set(backup.publicKey,{note,backup});
      }catch{warnings.push('A stored key could not be read. Restore it from a backup.');}
    }
  }catch{
    storageAvailable=false;
    warnings.push('Browser storage is unavailable. You can still use a backup file.');
  }
  const choose=el('select',{'aria-label':'Saved key'},...Array.from(saved,([key,{note}])=>el('option',{value:key},note+' · '+key.slice(0,10)+'…')));
  const note=el('input',{maxlength:100,autocomplete:'off',placeholder:'Studio invoices'});
  const publicBox=el('div',{});
  if(pair)signing.publicSigningKey(pair).then(key=>{
    if(!current())return;
    publicBox.replaceChildren(readout('Public key',key));
    if(saved.has(key)){
      choose.value=key;
      note.value=saved.get(key).note;
      notice.textContent='Unlocked in this tab · '+note.value;
    }
  }).catch(error=>report(error.message));

  function loadSavedKey(){
    const pass=password();
    const unlock=()=>replaceKey(async()=>{
      const {backup}=saved.get(choose.value);
      const value=pass.value;
      pass.value='';
      if(!value)throw Error('Enter the saved key password.');
      try{return await signing.unlockSigningKey(backup,value);}
      catch{throw Error('Could not unlock this key. Check your password and selected key.');}
    });
    pass.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();unlock();}};
    choose.onchange=()=>{pass.value='';};
    return section('Load a saved key',!pair,
      cols(ctrl('Saved key',choose),ctrl('Saved key password',pass)),
      row(btn('Unlock saved key',unlock,{class:'primary'}),
        btn('Download saved copy',()=>download('signing-key-'+choose.value.slice(0,10)+'.json',JSON.stringify(saved.get(choose.value).backup,null,2),'application/json')),
        btn('Delete saved key',()=>{
          const key=choose.value;
          if(!confirm('Delete “'+saved.get(key).note+'” from this browser? Keep a backup first. This cannot be undone.'))return;
          try{
            localStorage.removeItem(prefix+key);
            renderKeyDialog();
          }catch{report('Could not remove the saved key from this browser.');}
        },{class:'danger'})),
      el('p',{},'The downloaded copy uses the selected key’s existing password.'));
  }

  function importOrGenerate(){
    const paste=el('input',{type:'password',id:'key-paste',autocomplete:'off',spellcheck:'false',maxlength:4096,placeholder:'-----BEGIN PRIVATE KEY-----…'});
    const pass=password();
    function fileInput(accept,load){
      return el('input',{type:'file',accept,hidden:true,onchange:e=>{
        const file=e.target.files[0];
        e.target.value='';
        if(!file)return;
        if(file.size>100_000)return report('Signing key file is too large.');
        replaceKey(async()=>load(await file.text()));
      }});
    }
    const pemInput=fileInput('.pem,.key,text/plain',text=>signing.importSigningKey(text));
    const backupInput=fileInput('.json,application/json',text=>{
      let backup;
      try{backup=JSON.parse(text);}catch{throw Error('Choose an encrypted signing key backup in JSON format.');}
      const value=pass.value;
      pass.value='';
      return signing.unlockSigningKey(backup,value);
    });
    const importPasted=()=>{
      const pem=paste.value;
      paste.value='';
      replaceKey(()=>signing.importSigningKey(pem));
    };
    paste.onkeydown=e=>{if(e.key==='Enter')importPasted();};
    return section('Import or generate a key',!pair&&!saved.size,
      row(btn('Generate new key',()=>replaceKey(()=>signing.generateSigningKey()),{class:'primary'}),
        btn('Import Ed25519 PEM',()=>pemInput.click()),pemInput),
      el('div',{class:'key-readout'},ctrl('Paste an unencrypted PKCS#8 PEM',paste),btn('Use pasted key',importPasted)),
      el('div',{class:'key-readout'},ctrl('Encrypted file password',pass),
        btn('Import encrypted file',()=>{if(!pass.value)return report('Enter the file password first.');backupInput.click();})),backupInput);
  }

  function saveCurrentKey(){
    const newPassword=password('new-password'),repeat=password('new-password');
    const save=btn('Save in browser',async()=>{
      if(save.disabled)return;
      const label=note.value.trim();
      if(!label)return report('Enter a note to identify the key.');
      if(newPassword.value!==repeat.value)return report('The two passwords do not match.');
      save.disabled=note.disabled=newPassword.disabled=repeat.disabled=true;
      try{
        const backup=await signing.encryptSigningKey(pair,newPassword.value);
        if(!current()||keys!==pair)return;
        const name=prefix+backup.publicKey;
        if(localStorage.getItem(name)!==null&&!confirm('Replace the saved copy of this key with the new note and password?'))return;
        localStorage.setItem(name,JSON.stringify({note:label,backup}));
        renderKeyDialog();
      }catch(error){if(current())report('Could not save this key. '+error.message);}
      finally{save.disabled=note.disabled=newPassword.disabled=repeat.disabled=false;}
    },{class:'primary'});
    return section('Save current key in this browser',false,
      ctrl('Key note',note),cols(ctrl('New key password',newPassword),ctrl('Confirm key password',repeat)),
      el('p',{},'Use at least 12 characters. The note and public key stay visible. Clearing site data removes saved keys.'),save);
  }

  function exportCurrentKey(){
    const pass=password('new-password');
    const revealed=el('div',{});
    const reveal=check('Show private key',false,async enabled=>{
      revealed.replaceChildren();
      if(!enabled)return;
      try{
        const pem=await signing.privateSigningKey(pair);
        if(current()&&$('input',reveal).checked)revealed.replaceChildren(
          readout('Private key',pem,true),
          el('p',{},'Anyone with this unencrypted PKCS#8 PEM can sign with your key.'));
      }catch(error){$('input',reveal).checked=false;report(error.message);}
    });
    const exportFile=btn('Export encrypted file',async()=>{
      try{
        const backup=await signing.encryptSigningKey(pair,pass.value);
        if(!current())return;
        download('invoice-signing-key.encrypted.json',JSON.stringify(backup,null,2),'application/json');
        pass.value='';
        report('Encrypted key downloaded. Keep the password somewhere safe.');
      }catch(error){if(current())report(error.message);}
    });
    const details=section('Export current key',false,
      el('p',{},'Choose a password of at least 12 characters for this file. You can restore it in another browser.'),
      el('div',{class:'key-readout'},ctrl('New file password',pass),exportFile),reveal,revealed);
    details.ontoggle=()=>{
      if(details.open)return;
      $('input',reveal).checked=false;
      revealed.replaceChildren();
      pass.value='';
    };
    return details;
  }

	const editor = el('textarea', {
		id: 'payload-template',
		rows: 5,
		spellcheck: 'false',
		value: templateText(project)
	});
	const previewText = el('textarea', {
		id: 'payload-preview',
		readonly: true,
		rows: 5,
		spellcheck: 'false'
	});
	const previewInfo = el('p', { class: 'payload-info', 'aria-live': 'polite' });

	function updatePreview() {
		try {
			const payload = resolvePayload(project, { preview: true });
			previewText.value = payload;
			previewInfo.textContent = new TextEncoder().encode(payload).length + ' bytes of signed text';
			previewInfo.classList.remove('error');
		} catch (error) {
			previewText.value = '';
			previewInfo.textContent = error.message;
			previewInfo.classList.add('error');
		}
	}

	function saveTemplate() {
		setTemplate(project, editor.value);
		updatePreview();
		persist('Payload template saved');
		if (project.signature) {
			signatureStatus = '';
			updateSignature();
			checkSignature();
		}
	}

	editor.addEventListener('input', saveTemplate);
	const reset = btn('Reset to default', () => {
		editor.value = defaultTemplate;
		saveTemplate();
		editor.focus();
	});
	const template = section('Payload template', false,
		el('p', {}, 'Only the text in the preview is signed. The compact default leaves out individual items and payment details.'),
		el('div', { class: 'payload-columns' },
			ctrl('Signing template', editor),
			ctrl('Live preview', previewText)
		),
		el('div', { class: 'key-actions' }, previewInfo, reset),
		el('p', {}, 'Use {{total}} for the mapped total including VAT. Insert a cell with {{=Rates!C1}} or put =Rates!C1 on its own line.'),
		el('p', {}, 'Use {{invoicePayload}} for the detailed invoice with line items. Changes save with this project. Sign again when the preview changes.')
	);
	updatePreview();

	const signatureState = el('span', { class: 'signature-state' });
	const signatureLabel = el('span', {}, el('span', {}, 'Invoice signature'), signatureState);
	const signature = section(signatureLabel, showSignature);
	signature.classList.add('invoice-signature');

	function updateSignature() {
		const signed = signatureStatus === 'valid';
		const proof = signed && printableSignatures.get(project.signature)?.proof;
		signatureState.textContent = signed ? 'Verified' : project.signature ? 'Needs verification' : 'Unsigned';
		const message = signed ? 'Verified against the current payload.'
			: project.signature ? 'This signature needs verification or re-signing.' : 'This invoice is unsigned.';
		const content = $('.key-content', signature);
		content.replaceChildren(el('p', {}, message));
		if (signed) {
			content.append(
				readout('Invoice public key', project.signature.publicKey),
				readout('Signature value', project.signature.signature),
				readout('Signed payload', project.signature.payload, true)
			);
			if (proof) {
				content.append(
					readout('Verification block', proof, true),
					el('p', {}, proof.length + ' characters in the printable block.')
				);
			}
		}
		const names = ['algo', 'publicKey', 'value', 'payload', 'payloadCompressed', 'proof'];
		content.append(
			row(...names.map(name => el('code', { class: 'field-shortcode' }, '{{signature.' + name + '}}'))),
			el('p', {}, 'Use {{signature.proof}} or a signature frame to print the complete verification block. Anyone can read the signed text.'),
			el('p', {}, 'Open the ', verifierLink(), ' or ',
				el('a', { href: 'verify.html', download: 'verify.html' }, 'download it for recipients'),
				'. Share your public key separately.')
		);
	}
	signature.addEventListener('signaturechange', updateSignature);
	updateSignature();

  const actions=row(btn('Sign invoice',async()=>{
    try{await signCurrentInvoice();if(current())renderKeyDialog(true);}
    catch(error){report(error.message);}
  },{class:'primary'}),btn('Lock key',()=>{keys=null;renderKeyDialog();drawProperties();},{
    title:'Forget the unlocked key in this tab. Saved keys and signatures stay intact. An unsaved key will be lost.'
  }));
  panel.replaceChildren(
    el('div',{class:'key-actions'},notice,pair?actions:null),
    publicBox,...warnings.map(text=>el('p',{class:'error'},text)),
    ...(saved.size?[loadSavedKey()]:[]),
    importOrGenerate(),
    ...(pair&&storageAvailable?[saveCurrentKey()]:[]),
    ...(pair?[exportCurrentKey()]:[]),
		template,
		signature
	);
}
function openMapping() {
  const tables=tableFrames(project),dialog=$('#mapping-dialog'),form=$('#mapping-form');
  const groups=$('#mapping-groups');
  groups.replaceChildren();
  $('#mapping-tables').textContent='Tables · '+(tables.map(table=>{
    const ref={type:'ref',tableId:table.id,rowId:table.rows[0]?.id,colId:table.columns[0]?.id};
    return formatFormula(ref,tables).slice(1)+' ('+table.rows.length+(table.rows.length===1?' row)':' rows)');
  }).join('   ·   ')||'Add a table to your layout first.');
  const originals=new WeakMap();
  function preview(){
		const rates = [...groups.querySelectorAll('input[name="taxColumn"]')].map(field => field.value);
		const draft = { ...project.invoice, ...vatFields(project, rates) };
    const results=[...groups.children].map((group,i)=>{
      const fields=[...group.querySelectorAll('input[name]')];
      const values=Object.fromEntries(fields.map(field=>[field.name,field.value.trim()]));
      const errorBox=$('.mapping-error',group);
      errorBox.textContent='';
      $('legend',group).textContent='Item group '+(i+1);
      const show=(key,text)=>{
        const hint=$('[data-hint="'+key+'"]',group);
        hint.textContent=text;
        hint.title=text;
      };
      for(const key of [...Object.keys(totalFields),'hourlyRate']){
        let text='';
        if(values[key])try{
          const node=compileFormula(values[key],tables);
          if(node.type!=='ref'&&!(key==='hourlyRate'&&node.type==='range'))throw Error();
          const area=referenceBounds(tables,node);
          const rates=new Set();
          for(let y=area.top;y<=area.bottom;y++)for(let x=area.left;x<=area.right;x++){
            const value=evaluateCell(tables,area.table.id,area.table.rows[y].id,area.table.columns[x].id,draft);
            if(value!==''&&Number.isFinite(invoiceNumber(value)))rates.add(euro(invoiceNumber(value)));
          }
          text=[...rates].join(', ')||'—';
        }catch{text='—';}
        show(key,text);
      }
      try{
        const compiled=compileMapping(values,tables);
        // Keep the starter table's open-ended mapping when nothing changed.
        const result=originals.has(group)&&fields.every(f=>f.value===f.defaultValue)?originals.get(group):compiled;
        const source={...result,invoiceWide:groups.children.length>1&&$('input[type=checkbox]',group).checked};
        const {cells,lines}=resolveItemGroup(source,tables,draft);
        const amounts=invoiceTotals({lines});
        $('legend',group).textContent+=' · '+lines.length+(lines.length===1?' item':' items')+' · '+euro(amounts.net)+' net';
        if(!values.hourlyRate){
          const rates=lines.filter(line=>line.priceBaseQuantity===60).map(line=>euro(line.unitPrice));
          show('hourlyRate',[...new Set(rates)].join(', '));
        }
        return {source,lines,cells,show,errorBox,amounts};
      }catch(error){errorBox.textContent=error.message;return null;}
    });
    if(results.some(result=>!result))return;
    const combined=invoiceTotals({lines:results.flatMap(result=>result.lines)});
		draft.total = combined.total.toFixed(2);
    let valid=true;
    for(const {source,amounts,show,errorBox,cells} of results){
      const expected=source.invoiceWide?combined:amounts;
      for(const key of Object.keys(totalFields))if(!cells[key])show(key,euro(expected[key==='subtotal'?'net':key]));
			try {
				checkTotals(cells, expected, tables, draft);
				// A mapped check cell can itself display {{total}}. Its value
				// becomes available only after resolving all item groups.
				if (cells.total) show('total', euro(expected.total));
			} catch (error) {
				errorBox.textContent = error.message;
				valid = false;
			}
    }
    if(valid)return results.map(result=>result.source);
  }
  function renumber(){
    [...groups.children].forEach((group,i)=>{
			$('.group-rate', group).textContent = '{{vatRate' + (i + 1) + '}}%';
      $('legend',group).textContent='Item group '+(i+1);
      $('.danger',group).hidden=groups.children.length===1;
      $('.field-inline',group).hidden=groups.children.length===1;
    });
  }
  function addGroup(source){
    const values=source?mappingValues(source,tables):{};
    const field=(key,placeholder)=>{
      const input=el('input',{name:key,placeholder,autocomplete:'off',spellcheck:'false',maxlength:2000});
      input.defaultValue=values[key]||'';
      const label=itemFields[key]||totalFields[key];
      input.setAttribute('aria-label',label);
      if(key!=='hourlyRate'&&!totalFields[key])return ctrl(label,input);
      return ctrl(el('span',{class:'qr-label'},label,el('span',{class:'qr-preview','data-hint':key})),input);
    };
    const advanced=el('details',{},el('summary',{},'Quantity, price and unit references'),
      el('p',{},'For quantity-based items, clear durations and hourly rate and set both quantities and prices. Prices and unit codes can each use a shared cell.'),
      cols(field('quantity','Work!B1:B6'),field('unitPrice','Work!C1:C6')),field('unitCode','Optional, defaults to C62'));
    advanced.open=Boolean(values.quantity||values.unitPrice||values.unitCode);
    const group=el('fieldset',{},el('legend',{}),
      cols(field('description','Items!A1:A6'),field('amount','Items!C1:C6')),
      cols(field('duration','Optional'),field('hourlyRate','Auto from net formula')),
      field('taxColumn','Auto · 19% fallback'),
			el('p', {}, 'Enter 7 or 19, a rate cell or a range. Leave blank to use the VAT formula or fall back to 19%.'),
			el('p', {}, 'Use ', el('code', {}, '{{vatRate}}%'),
				' to show a shared manual rate, or ', el('code', { class: 'group-rate' }), ' for this group.'),
      advanced,
      el('h3',{},'Check totals against cells'),
      el('p',{},'Optional. Each linked cell must match the calculated amount. Leave blank to calculate from the items.'),
      el('div',{class:'totals'},...Object.keys(totalFields).map(key=>field(key,'Calculated'))),
      el('label',{class:'field-inline'},el('input',{type:'checkbox',checked:Boolean(source?.invoiceWide)}),'These totals cover all item groups'),
      el('p',{class:'mapping-error',role:'alert'}),
      row(btn('Clear references',()=>{
        group.querySelectorAll('input[name]').forEach(field=>{field.value='';});
        preview();
        $('input',group).focus();
      }),btn('Remove group',()=>{group.remove();renumber();preview();},{class:'danger'})));
    if(source)originals.set(group,source);
    groups.append(group);renumber();
  }
  if(project.exportSources?.length)project.exportSources.forEach(addGroup);
  else addGroup();
  $('#mapping-add').onclick=()=>{addGroup();preview();groups.lastChild.querySelector('input').focus();};
  form.oninput=preview;
  form.onsubmit=event=>{
    event.preventDefault();
    const sources=preview();
    if(!sources){$('.mapping-error:not(:empty)',groups)?.scrollIntoView({block:'center'});return;}
    project.exportSources=sources;
    dialog.close();
    change('Updated XRechnung and signing references');
  };
  dialog.onclose=()=>{groups.replaceChildren();form.oninput=form.onsubmit=$('#mapping-add').onclick=null;};
  preview();
  dialog.showModal();
}

async function exportIDML(){
	const dialog = $('#export-dialog');
	const box = $('#export-result');
	$('h2', dialog).textContent = 'InDesign export';
	try {
		const {buildIDML} = await import('./idml.js');
		if (project.signature) await checkSignature();
		const {blob, omissions} = buildIDML(project, $('#artboards'));
		const name = safeName(project.name, 160) + '.idml';
		download(name, blob, blob.type);
		status('InDesign document exported');
		box.replaceChildren(
			el('strong', {}, name),
			el('p', {}, 'Text and table cells are editable. Formulas and shortcodes are exported as their displayed values.'),
			el('p', {}, 'Fonts use Arial, Courier New or Times New Roman. Check line breaks, row spacing and overset text in InDesign. Editor guides are omitted.')
		);
		if (omissions.length) {
			box.append(el('h3', {}, 'Review in InDesign'), el('ul', {}, ...omissions.map(note => el('li', {}, note))));
		}
	} catch (error) {
		box.replaceChildren(el('p', {}, 'Could not export IDML. ' + error.message));
	}
	dialog.showModal();
}

async function exportXml(){
  const dialog=$('#export-dialog'),box=$('#export-result');
	$('h2', dialog).textContent = 'XRechnung export';
  try{
    if(!xml)xml=await import('./xrechnung.js');
    const inv=serial();
    const errors=xml.validateInvoice(inv);
		if (errors.length) {
			box.replaceChildren(
				el('p', {}, 'Correct these invoice fields before exporting:'),
				el('ul', {}, ...errors.map(error => el('li', {}, error))),
				row(btn('Open Invoice Data', () => {
					dialog.close();
					openInvoice();
				}))
			);
			dialog.showModal();
			return;
		}
    download(safeName(project.invoice.number||project.name)+'.xml',xml.buildXRechnung(inv),'application/xml');status('XRechnung XML downloaded');
	} catch (error) {
		box.replaceChildren(el('p', {}, error.message), btn('XRechnung Settings', () => {
			dialog.close();
			openMapping();
		}));
		dialog.showModal();
	}
}

for (const toggle of document.querySelectorAll('.panel-title button[aria-controls]')) {
	setupPanel(toggle, document.getElementById(toggle.getAttribute('aria-controls')));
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
function settingsValues() {
	const fields = $('#settings-form').elements;
	const values = {};
	for (const name of Object.keys(defaultSettings)) values[name] = fields[name].valueAsNumber;
	return values;
}

function showColumnWidth() {
	const hint = $('#column-width');
	const values = settingsValues();
	const { marginTop, marginBottom } = values;
	const width = columnWidth(page.width, values);
	const number = project.pages.indexOf(page) + 1;
	if ($('#settings-form input:invalid')) {
		hint.textContent = '';
	} else if (page.height <= marginTop + marginBottom || page.width <= values.marginLeft + values.marginRight) {
		hint.textContent = 'The margins leave no room for guides on page ' + number + '.';
	} else if (width <= 0) {
		hint.textContent = 'Only margins fit on page ' + number + '. Reduce the gap or column count.';
	} else {
		const mm = width < 0.01 ? 'less than 0.01' : Number(width.toFixed(2));
		hint.textContent = 'Column width on page ' + number + ' is ' + mm + ' mm.';
	}
}

function fillSettings(values) {
	const setting = (label, name, unit = 'mm') => numberInput(label, values[name], null, {
		unit,
		name,
		required: true,
		...spacingLimits(name)
	});
	$('#canvas-settings').replaceChildren(setting('Grid size', 'gridSize'), setting('Snap size', 'snapSize'));
	$('#margin-settings').replaceChildren(
		setting('Top', 'marginTop'), setting('Bottom', 'marginBottom'),
		setting('Left', 'marginLeft'), setting('Right', 'marginRight')
	);
	$('#column-settings').replaceChildren(
		setting('Number of columns', 'columnCount', ''),
		setting('Gap', 'columnGap')
	);
	showColumnWidth();
}
$('#settings-form').addEventListener('input', showColumnWidth);
$('#settings-open').addEventListener('click',()=>{
  fillSettings(settings);
  $('#settings-dialog').showModal();
});
$('#settings-reset').addEventListener('click',()=>fillSettings(defaultSettings));
$('#settings-form').addEventListener('submit',event=>{
  event.preventDefault();
	settings = settingsValues();
  $('#settings-dialog').close();
  drawProperties();
  drawCanvas();
  try{saveSettings(settings);status('Settings saved in this browser');}
  catch{status('Settings applied for this tab. Browser storage is unavailable.',true);}
});
$('#library-open').addEventListener('click',()=>{drawLibrary();$('#library').showModal();});
$('#invoice-open').addEventListener('click',openInvoice);
$('#invoice-form').addEventListener('submit',e=>{
  e.preventDefault();
  project.invoice=invoiceDraft();
  $('#invoice-dialog').close();change('Invoice data saved');
});
$('#project-new').addEventListener('click',()=>addProject(createProject()));
$('#project-import').addEventListener('click',()=>$('#import-file').click());
$('#import-file').addEventListener('change',async e=>{
  try{const file=e.target.files[0];if(!file)return;if(file.size>8_000_000)throw Error('Project exceeds the 8 MB import limit.');
    addProject(importProject(await file.text(),projects));
  }catch(err){alert(err.message);}finally{e.target.value='';}
});
$('#export-json').addEventListener('click',()=>{download(safeName(project.name,160)+'.invoice.json',JSON.stringify(project,null,2),'application/json');status('Project JSON exported');});
$('#mapping-open').addEventListener('click', openMapping);
$('#export-idml').addEventListener('click', exportIDML);
$('#export-xml').addEventListener('click',exportXml);
$('#keys-open').addEventListener('click',openKeys);
$('#preview').addEventListener('click',()=>setPreview(!preview));
$('#print').addEventListener('click',async()=>{
  if(project.signature)await checkSignature();
  const frames=project.pages.flatMap(p=>p.frames);
  const needsProof=f=>f.type==='signature'&&f.includeProof||f.type==='text'&&/\{\{\s*signature\.proof\s*\}\}/.test(f.text);
  if(frames.some(needsProof)&&(signatureStatus!=='valid'||!printableSignatures.has(project.signature))&&
    !confirm('The PDF will have no verification block. Print anyway?'))return;
  const clipped=frames.filter(f=>{
    const content=document.querySelector('[data-frame="'+f.id+'"] > .frame-content');
    return content&&(content.scrollHeight>content.clientHeight+1||content.scrollWidth>content.clientWidth+1);
  });
  const warning=clipped.some(needsProof)?' A clipped verification block cannot be verified.':'';
  if(clipped.length&&!confirm('Some frames may clip content: '+clipped.map(f=>f.name).join(', ')+'.'+warning+' Print anyway?'))return;
	preparePrint();
	try {
		window.print();
	} catch (error) {
		restoreAfterPrint();
		throw error;
	}
});
document.querySelectorAll('dialog').forEach(dialog=>setupDialog(dialog,$('#viewport')));
document.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click',()=>x.closest('dialog').close()));
document.querySelectorAll('.menu button').forEach(x=>x.addEventListener('click',()=>x.closest('details').open=false));
$('#export-print').addEventListener('click', () => window.print());
const exportMenu = $('details.menu');
// A cell save redraws the canvas. Delay blur until the click has a target,
// otherwise the element under the pointer disappears between down and up.
$('#artboards').addEventListener('mousedown', (event) => {
	if (event.button === 0 && document.activeElement.id === 'cell-entry') event.preventDefault();
});
$('#artboards').addEventListener('click', () => {
	if (document.activeElement.id === 'cell-entry') document.activeElement.blur();
}, true);
document.addEventListener('click', event => {
	if (exportMenu.open && !exportMenu.contains(event.target)) exportMenu.open = false;
}, true);
document.addEventListener('keydown', (event) => {
	if (event.defaultPrevented || event.isComposing || $('dialog[open]')) return;
	const { target, key } = event;
	const editing = target.closest('input, textarea, select, [contenteditable]');
	if (!editing && !event.metaKey && !event.ctrlKey && !event.altKey && key.toLowerCase() === 'w') {
		event.preventDefault();
		if (!event.repeat) setPreview(!preview);
		return;
	}
	if (preview) return;
	if (key === 'Escape' && target.matches('#frame-text-entry, #cell-entry')) {
		target.blur();
		return;
	}
	if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && key.toLowerCase() === 'z') {
		// A stepper refocuses its new input after saving a dimension.
		const committed = target.dataset.geometry && target.value === String(selected?.[target.dataset.geometry]);
		if (!layoutHistory.length || (editing && !committed)) return;
		event.preventDefault();
		undoLayout();
		return;
	}
	if (!selection.length || editing || target.closest('button')) return;
	const step = event.shiftKey ? 10 : 1;
	const moves = {
		ArrowLeft: [-step, 0],
		ArrowRight: [step, 0],
		ArrowUp: [0, -step],
		ArrowDown: [0, step]
	};
	if (!moves[key]) return;
	event.preventDefault();
	const before = geometrySnapshot(selection);
	moveFrames(page, before, ...moves[key]);
	saveGeometry(page, before);
});
draw();
initialLayout.observe($('#artboards'));
if(project.signature)checkSignature();
if(storageError)status('Browser storage could not be read. Export this project to save changes.',true);
import('./girocode.js').then(module=>{payment=module;drawCanvas();}).catch(e=>status(e.message,true));

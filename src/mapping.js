import {compileFormula, formatFormula, referenceBounds} from './formulas.js';

export const itemFields = {
  description:'Descriptions', amount:'Net amounts', duration:'Durations', hourlyRate:'Hourly rate', taxColumn:'VAT rate (%)',
  quantity:'Quantities', unitPrice:'Unit prices', unitCode:'Unit codes'
};
export const totalFields = {subtotal:'Net subtotal', vat:'VAT amount', total:'Total due'};

function manualRate(input) {
	const match = /^(7|19)%?$/.exec(String(input).trim());
	return match ? match[1] : '';
}

function savedRate(source) {
	if (source.refs?.taxColumn || source.taxColumn) return '';
	return source.fixedTax || source.taxRate !== 19 ? manualRate(source.taxRate) : '';
}

// Only expose literal rates. Reading rate cells here could recurse into the
// very formulas that use these shortcodes.
export function vatFields(project, inputs) {
	const rates = inputs ? inputs.map(manualRate) : (project.exportSources ?? []).map(savedRate);
	const fields = { vatRate: rates.length && rates.every(rate => rate === rates[0]) ? rates[0] : '' };
	rates.forEach((rate, index) => {
		fields['vatRate' + (index + 1)] = rate;
	});
	return fields;
}

// Check the stored shape without requiring the referenced frames to still exist.
// A deleted target can be repaired in the mapping dialog.
export function validSource(source) {
  if (typeof source?.tableId!=='string') return false;
  if (source.invoiceWide!==undefined && typeof source.invoiceWide!=='boolean') return false;
  if (source.refs===undefined) return true;
  const ref = node => node?.type==='ref' && ['tableId','rowId','colId'].every(key=>typeof node[key]==='string');
  if (!source.refs?.description || !source.refs.amount || ![7,19].includes(source.taxRate) || typeof source.fixedTax!=='boolean') return false;
  return Object.entries(source.refs).every(([key,node])=>{
    if (Object.hasOwn(totalFields,key)) return ref(node);
    return Object.hasOwn(itemFields,key) && (ref(node) ||
      (node?.type==='range' && ref(node.from) && ref(node.to) && node.from.tableId===node.to.tableId));
  });
}

// Existing projects use whole columns up to the subtotal, with no fixed first/last item.
export function sourceRefs(source,tables) {
  if (source.refs) return source.refs;
  const {tableId,subtotal,amount} = source;
  const table = tables.find(t=>t.id===tableId);
  const end = subtotal ? table?.rows.findIndex(r=>r.id===subtotal) : table?.rows.length;
  const ref = (rowId,colId)=>({type:'ref',tableId,rowId,colId});
  const refs = {};
  for (const key of Object.keys(itemFields)) {
    if (!source[key]) continue;
    const first = ref(table?.rows[0]?.id,source[key]);
    refs[key] = end>1 ? {type:'range',from:first,to:ref(table.rows[end-1].id,source[key])}
      : end===1 ? first : ref(null,source[key]);
  }
  for (const key of Object.keys(totalFields)) if (source[key]) refs[key]=ref(source[key],amount);
  return refs;
}

export function mappingValues(source,tables) {
  const values = {};
  for (const [key,node] of Object.entries(sourceRefs(source,tables)))
    values[key] = formatFormula(node,tables).slice(1);
	if (!values.taxColumn) values.taxColumn = savedRate(source);
  return values;
}

// Expand only one-dimensional ranges. All item fields pair by position.
export function mappingCells(refs,tables) {
  const cells = {};
  for (const [key,label] of Object.entries({...itemFields,...totalFields})) {
    const node = refs[key];
    if (!node) continue;
    const single = Object.hasOwn(totalFields,key);
    if (node.type!=='ref' && (single || node.type!=='range')) throw Error(label+' needs '+(single?'a single cell.':'a cell or range.'));
    let area;
    try { area=referenceBounds(tables,node); }
		catch {
			throw Error(label + ' refers to a deleted cell or table. Update XRechnung Settings.');
		}
    const {table,left,right,top,bottom}=area;
    if (left!==right && top!==bottom) throw Error(label+' must be one row or one column.');
    cells[key]=[];
    for (let y=top;y<=bottom;y++) for (let x=left;x<=right;x++)
      cells[key].push({type:'ref',tableId:table.id,rowId:table.rows[y].id,colId:table.columns[x].id});
  }
  if (!cells.description || !cells.amount) throw Error('Map descriptions and net amounts.');
  if (Boolean(cells.quantity)!==Boolean(cells.unitPrice)) throw Error('Map quantities and unit prices together.');
  if (cells.hourlyRate && !cells.duration) throw Error('Map durations for the hourly rate.');
  if (cells.duration && cells.quantity) throw Error('Choose durations or quantities with unit prices.');
  if (cells.unitCode && !cells.quantity) throw Error('Unit codes need quantities and unit prices.');
  for (const key of Object.keys(itemFields)) {
    const count=cells[key]?.length;
    if (!count || count===cells.amount.length || (count===1 && ['taxColumn','unitPrice','unitCode','hourlyRate'].includes(key))) continue;
    throw Error(itemFields[key]+' and net amounts must have the same number of cells.');
  }
  return cells;
}

export function compileMapping(values,tables) {
  const refs={};
  let taxRate=19, fixedTax=false;
  for (const [key,label] of Object.entries({...itemFields,...totalFields})) {
    const input=values[key]?.trim();
    if (!input) continue;
		const rate = key === 'taxColumn' && manualRate(input);
		if (rate) {
			taxRate = Number(rate);
			fixedTax = true;
			continue;
		}
    try { refs[key]=compileFormula(input,tables); }
    catch (error) { throw Error(label+' — '+error.message); }
  }
  const cells=mappingCells(refs,tables);
  return {tableId:cells.amount[0].tableId,refs,taxRate,fixedTax};
}

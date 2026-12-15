import {defaultTextColor, textPadding} from './model.js';

// IDML uses a ZIP container. Store the XML parts verbatim, with mimetype first,
// so exports work offline without a compression library or a secure origin.
const mime = 'application/vnd.adobe.indesign-idml-package';
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({length: 256}, (_, byte) => {
	for (let bit = 0; bit < 8; bit++) {
		byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0);
	}
	return byte;
});

function crc32(bytes) {
	let value = 0xffffffff;
	for (const byte of bytes) value = (value >>> 8) ^ crcTable[(value ^ byte) & 255];
	return (value ^ 0xffffffff) >>> 0;
}

function zip(parts) {
	const entries = [], directory = [];
	let offset = 0, directorySize = 0;
	for (const [path, text] of parts) {
		const name = encoder.encode(path);
		const data = encoder.encode(text);
		const header = new DataView(new ArrayBuffer(30));
		header.setUint32(0, 0x04034b50, true);
		header.setUint16(4, 20, true);
		header.setUint16(12, 33, true); // DOS date, 1980-01-01
		header.setUint32(14, crc32(data), true);
		header.setUint32(18, data.length, true);
		header.setUint32(22, data.length, true);
		header.setUint16(26, name.length, true);
		entries.push(header, name, data);

		const record = new DataView(new ArrayBuffer(46));
		record.setUint32(0, 0x02014b50, true);
		record.setUint16(4, 20, true);
		new Uint8Array(record.buffer, 6, 26).set(new Uint8Array(header.buffer, 4));
		record.setUint32(42, offset, true);
		directory.push(record, name);
		directorySize += record.byteLength + name.length;
		offset += header.byteLength + name.length + data.length;
	}
	if (offset + directorySize > 0xffffffff || parts.size > 65535) {
		throw Error('This document is too large for IDML export.');
	}
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, parts.size, true);
	end.setUint16(10, parts.size, true);
	end.setUint32(12, directorySize, true);
	end.setUint32(16, offset, true);
	return new Blob([...entries, ...directory, end], {type: mime});
}

const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const namespace = 'xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging" DOMVersion="17.0"';
const identity = '1 0 0 1 0 0';
const escape = text => String(text)
	.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
	.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const decimal = value => Number(value.toFixed(5));
const pt = mm => decimal(mm * 72 / 25.4);
const bounds = page => `0 0 ${pt(page.height)} ${pt(page.width)}`;

const styles = `
	<RootCharacterStyleGroup>
		<CharacterStyle Self="CharacterStyle/$ID/[No character style]" Name="$ID/[No character style]"/>
	</RootCharacterStyleGroup>
	<RootParagraphStyleGroup>
		<ParagraphStyle Self="ParagraphStyle/$ID/[No paragraph style]" Name="$ID/[No paragraph style]" FillColor="Color/Black" Hyphenation="false"/>
	</RootParagraphStyleGroup>
	<RootObjectStyleGroup>
		<ObjectStyle Self="ObjectStyle/$ID/[None]" Name="$ID/[None]" FillColor="Swatch/None" StrokeColor="Swatch/None" StrokeWeight="0"/>
	</RootObjectStyleGroup>
	<RootCellStyleGroup>
		<CellStyle Self="CellStyle/$ID/[None]" Name="$ID/[None]"/>
	</RootCellStyleGroup>
	<RootTableStyleGroup>
		<TableStyle Self="TableStyle/$ID/[Basic Table]" Name="$ID/[Basic Table]"/>
	</RootTableStyleGroup>`;

// Browser font stacks don't identify installed PostScript faces. Use predictable
// editable families for sans, serif and monospaced text. No fonts are embedded.
function fontFamily(stack = '') {
	if (/mono|courier|menlo|consolas/i.test(stack)) return 'Courier New';
	if (/times|georgia|palatino|(^|,\s*)serif/i.test(stack)) return 'Times New Roman';
	return 'Arial';
}

function fontsXML(families) {
	return [...families].map(family => {
		const base = {Arial: 'Arial', 'Times New Roman': 'TimesNewRomanPS', 'Courier New': 'CourierNewPS'}[family];
		const fonts = ['Regular', 'Bold', 'Italic', 'Bold Italic'].map(style => {
			const suffix = style === 'Regular' ? '' : '-' + style.replace(' ', '');
			const postscript = base + suffix + 'MT';
			return `<Font Self="Font/${postscript}" FontFamily="${family}" Name="${family} ${style}"
				PostScriptName="${postscript}" FontStyleName="${style}" FontType="TrueType" Status="Installed"/>`;
		});
		return `<FontFamily Self="FontFamily/${base}" Name="${family}">${fonts.join('')}</FontFamily>`;
	}).join('\n');
}

function paragraph(content, align) {
	const justification = {left: 'LeftAlign', center: 'CenterAlign', right: 'RightAlign'}[align] || 'LeftAlign';
	return `<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/$ID/[No paragraph style]"
		Justification="${justification}" Hyphenation="false" SpaceBefore="0" SpaceAfter="0">${content}</ParagraphStyleRange>`;
}

function characters(content, style) {
	const face = style.bold ? (style.italic ? 'Bold Italic' : 'Bold') : (style.italic ? 'Italic' : 'Regular');
	return `<CharacterStyleRange AppliedCharacterStyle="CharacterStyle/$ID/[No character style]"
		FontStyle="${face}" PointSize="${style.size}" FillColor="${style.ink}">
		<Properties>
			<AppliedFont type="string">${style.family}</AppliedFont>
			<Leading type="unit">${decimal(style.size * style.lineHeight)}</Leading>
		</Properties>${content}</CharacterStyleRange>`;
}

function textRun(text, style) {
	const lines = text.split(/\r\n?|\n/).map(line => `<Content>${escape(line)}</Content>`);
	return characters(lines.join('<Br/>'), style);
}

function textStory(content, style) {
	const runs = [];
	for (const node of content.childNodes) {
		if (node.hasAttribute?.('data-print-hide')) continue;
		const text = node.nodeName === 'BR' ? '\n' : node.textContent;
		runs.push(textRun(text, {
			...style,
			bold: style.bold || node.nodeName === 'STRONG',
			italic: style.italic || node.nodeName === 'EM'
		}));
	}
	return paragraph(runs.join('') || textRun('', style), style.align);
}

function tableStory(frame, content, style, id) {
	// Use the very cells used by print. Their text already includes the editor's
	// currency rounding, durations, field substitutions and formula results.
	const table = content.querySelector('table');
	const headers = table.tHead?.rows.length || 0;
	const columns = [...table.querySelectorAll('col')].map((col, x) => {
		const width = pt(frame.w * parseFloat(col.style.width) / 100);
		return `<Column Self="${id}col${x}" Name="${x}" SingleColumnWidth="${width}"/>`;
	});
	const rows = [], cells = [];
	for (const [y, tr] of [...table.rows].entries()) {
		const header = y < headers;
		const row = frame.rows[y - headers];
		const divider = header
			? {top: true, bottom: true, width: 1}
			: row.divider || {bottom: true, width: 0.75};
		const padding = pt(1.35 + (row?.spaceAfter || 0));
		const height = decimal(style.size * style.lineHeight + pt(1.35) + padding);
		rows.push(`<Row Self="${id}row${y}" Name="${y}" SingleRowHeight="${height}" AutoGrow="true"/>`);
		for (const [x, cell] of [...tr.cells].entries()) {
			const value = cell.textContent === '\u00a0' ? '' : cell.textContent;
			const run = textRun(value, {...style, bold: header || row.bold});
			cells.push(`<Cell Self="${id}cell${x}_${y}" Name="${x}:${y}" RowSpan="1" ColumnSpan="1"
				AppliedCellStyle="CellStyle/$ID/[None]" VerticalJustification="TopAlign"
				TextTopInset="${pt(1.35)}" TextBottomInset="${padding}" TextLeftInset="${pt(1.15)}" TextRightInset="${pt(1.15)}"
				LeftEdgeStrokeWeight="0" RightEdgeStrokeWeight="0"
				TopEdgeStrokeColor="Color/Black" TopEdgeStrokeWeight="${divider.top ? divider.width : 0}"
				BottomEdgeStrokeColor="Color/Black" BottomEdgeStrokeWeight="${divider.bottom ? divider.width : 0}">
				${paragraph(run, frame.columns[x].align)}
			</Cell>`);
		}
	}
	const grid = `<Table Self="${id}" AppliedTableStyle="TableStyle/$ID/[Basic Table]"
		HeaderRowCount="${headers}" BodyRowCount="${rows.length - headers}" FooterRowCount="0" ColumnCount="${columns.length}"
		TopBorderStrokeWeight="0" BottomBorderStrokeWeight="0" LeftBorderStrokeWeight="0" RightBorderStrokeWeight="0"
		SpaceBefore="0" SpaceAfter="0">
		${rows.join('\n')}
		${columns.join('\n')}
		${cells.join('\n')}
	</Table>`;
	return paragraph(characters(grid, {...style, size: 1, lineHeight: 1}), 'left');
}

function pageItem(frame, id, story, fill = 'Swatch/None') {
	const w = pt(frame.w), h = pt(frame.h);
	const points = ['0 0', '0 ' + h, w + ' ' + h, w + ' 0'].map(point =>
		`<PathPointType Anchor="${point}" LeftDirection="${point}" RightDirection="${point}"/>`);
	const tag = story ? 'TextFrame' : 'Rectangle';
	const link = story
		? `ParentStory="${story}" PreviousTextFrame="n" NextTextFrame="n" ContentType="TextType"`
		: 'ContentType="GraphicType"';
	const name = story ? frame.name : frame.name + ' (empty Girocode frame)';
	const inset = frame.type === 'text' ? pt(textPadding(frame)) : 0;
	const preferences = inset ? `
		<TextFramePreference>
			<Properties><InsetSpacing type="unit">${inset}</InsetSpacing></Properties>
		</TextFramePreference>` : '';
	return `<${tag} Self="${id}" Name="${escape(name)}" ${link} ItemLayer="uLayer"
		ItemTransform="1 0 0 1 ${pt(frame.x)} ${pt(frame.y)}" AppliedObjectStyle="ObjectStyle/$ID/[None]"
		Visible="true" FillColor="${fill}" StrokeColor="Swatch/None" StrokeWeight="0">
		<Properties><PathGeometry><GeometryPathType PathOpen="false"><PathPointArray>
			${points.join('\n')}
		</PathPointArray></GeometryPathType></PathGeometry></Properties>${preferences}
	</${tag}>`;
}

export function buildIDML(project, artboards) {
	const swatches = new Map();
	function swatch(hex) {
		const name = 'RGB-' + hex.slice(1).toUpperCase();
		const ref = 'Color/' + name;
		if (!swatches.has(ref)) {
			const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ');
			swatches.set(ref, `<Color Self="${ref}" Name="${name}" Model="Process" Space="RGB" ColorValue="${rgb}"/>`);
		}
		return ref;
	}

	const parts = new Map([['mimetype', mime]]);
	parts.set('META-INF/container.xml', `${declaration}
		<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
			<rootfiles><rootfile full-path="designmap.xml" media-type="text/xml"/></rootfiles>
		</container>`);
	function part(type, path, body) {
		parts.set(path, `${declaration}\n<idPkg:${type} ${namespace}>\n${body}\n</idPkg:${type}>`);
		return `<idPkg:${type} src="${path}"/>`;
	}
	// IDML §8.2 reserves Type_u<hex> for InDesign-generated names. Use
	// numbered component names, separate from the objects' Self identifiers.
	function component(type, number, body) {
		const folder = type === 'Story' ? 'Stories' : type + 's';
		return part(type, `${folder}/${type}_${number}.xml`, body);
	}

	const contents = new Map([...artboards.querySelectorAll('.frame')].map(node =>
		[node.dataset.frame, node.querySelector('.frame-content')]));
	const first = project.pages[0];
	const families = new Set(), stories = [], storyIds = [], spreads = [], omissions = [];
	let offset = 0;
	for (const [index, page] of project.pages.entries()) {
		const n = index + 1;
		const items = page.frames.map((frame, i) => {
			const id = `u${n}_${i}`;
			if (frame.type === 'girocode') {
				omissions.push(`Page ${n} · ${frame.name} — Girocode artwork replaced by an empty graphic frame.`);
				return pageItem(frame, id);
			}
			const content = contents.get(frame.id);
			if (!content) throw Error('Missing canvas frame: ' + frame.name);
			if (content.scrollHeight > content.clientHeight + 1 || content.scrollWidth > content.clientWidth + 1) {
				omissions.push(`Page ${n} · ${frame.name} — Content exceeds the original frame. Check for overset text.`);
			}
			const table = frame.type === 'table';
			const text = frame.type === 'text';
			const fill = text && frame.style.backgroundColor ? swatch(frame.style.backgroundColor) : 'Swatch/None';
			const style = {
				...frame.style,
				ink: text ? swatch(frame.style.textColor ?? defaultTextColor) : 'Color/Black',
				family: fontFamily(frame.style?.fontFamily),
				size: frame.style?.size ?? (table ? 9.5 : frame.type === 'signature' ? 9 : 11),
				lineHeight: frame.style?.lineHeight ?? (table ? 1.25 : 1.19)
			};
			families.add(style.family);
			if (frame.type === 'signature') {
				omissions.push(`Page ${n} · ${frame.name} — ` + (content.querySelector('[data-print-hide]')
					? 'No verified signature available. The frame is empty.'
					: 'Signature text is static and does not sign edits made in InDesign.'));
			}
			const story = 'story' + id;
			const body = table ? tableStory(frame, content, style, 'table' + id) : textStory(content, style);
			storyIds.push(story);
			stories.push(component('Story', stories.length + 1, `<Story Self="${story}">${body}</Story>`));
			return pageItem(frame, id, story, fill);
		});
		// Separate non-facing spreads keep each page's own local origin and size.
		spreads.push(component('Spread', n, `
			<Spread Self="uSpread${n}" PageCount="1" BindingLocation="0" ItemTransform="1 0 0 1 0 ${pt(offset)}">
				<Page Self="uPage${n}" Name="${n}" AppliedMaster="n" GeometricBounds="${bounds(page)}"
					ItemTransform="${identity}" MasterPageTransform="${identity}"/>
				${items.join('\n')}
			</Spread>`));
		offset += page.height + 60;
	}

	const resources = [
		part('Graphic', 'Resources/Graphic.xml', `
			<Color Self="Color/Black" Name="Black" Model="Process" Space="CMYK" ColorValue="0 0 0 100" ColorOverride="Specialblack"/>
			${[...swatches.values()].join('\n')}`),
		part('Fonts', 'Resources/Fonts.xml', fontsXML(families)),
		part('Styles', 'Resources/Styles.xml', styles),
		// InDesign creates these pages before loading the spreads. Start with one
		// so the imported spreads determine the page count without leading blanks.
		part('Preferences', 'Resources/Preferences.xml', `<DocumentPreference FacingPages="false" PagesPerDocument="1"
			PageWidth="${pt(first.width)}" PageHeight="${pt(first.height)}"/>`),
		part('Tags', 'XML/Tags.xml', '<XMLTag Self="XMLTag/$ID/Root" Name="Root"/>')
	];
	const master = component('MasterSpread', 1, `
		<MasterSpread Self="uMaster" Name="A-Master" NamePrefix="A" BaseName="Master" PageCount="1" ItemTransform="${identity}">
			<Page Self="uMasterPage" AppliedMaster="n" GeometricBounds="${bounds(first)}" ItemTransform="${identity}"/>
		</MasterSpread>`);
	const backing = part('BackingStory', 'XML/BackingStory.xml', '<XmlStory Self="BackingStory" AppliedXMLTag="XMLTag/$ID/Root"/>');
	parts.set('designmap.xml', `${declaration}
<?aid style="50" type="document" readerVersion="6.0" featureSet="257" product="17.0(0)"?>
<Document ${namespace} Self="d" StoryList="${storyIds.join(' ')}" ActiveLayer="uLayer">
	${resources.join('\n')}
	<Layer Self="uLayer" Name="Invoice" Visible="true" Locked="false" Printable="true"/>
	${master}
	${spreads.join('\n')}
	${backing}
	${stories.join('\n')}
</Document>`);
	return {blob: zip(parts), omissions};
}

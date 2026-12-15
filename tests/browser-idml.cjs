const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFile} = require('node:fs/promises');
const {join} = require('node:path');
const {chromium} = require('playwright');

const sampleDir = process.env.IDML_SAMPLE_DIR;
const studioURL = process.env.STUDIO_URL || 'http://127.0.0.1:4173/';

async function download(page, selector) {
	await page.click('.menu summary');
	const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
	assert.equal(await page.locator('.menu').evaluate(menu => menu.open), false);
	return file;
}

async function unpack(page, sample) {
	const file = await download(page, '#export-idml');
	assert.match(file.suggestedFilename(), /\.idml$/);
	const report = await page.innerText('#export-result');
	await page.click('#export-dialog [data-close]');
	if (sampleDir) await file.saveAs(join(sampleDir, sample + '.idml'));
	const path = await file.path();
	const unzip = (...args) => execFileSync('unzip', args, {encoding: 'utf8'});
	unzip('-t', path);
	const files = unzip('-Z1', path).trim().split('\n');
	const components = files.filter(path => /^(Spreads|MasterSpreads|Stories)\//.test(path));
	const names = components.map(path => path.split('/').pop());
	assert.equal(new Set(names).size, names.length);
	for (const name of names) {
		assert.doesNotMatch(name, /^(Spread|MasterSpread|Story)_u[0-9a-f]+\.xml$/i, 'Reserved IDML component name: ' + name);
	}
	assert.equal(files[0], 'mimetype');
	assert.equal(unzip('-p', path, 'mimetype'), 'application/vnd.adobe.indesign-idml-package');
	assert.equal((await readFile(path)).readUInt16LE(8), 0);
	const xml = Object.fromEntries(files.slice(1).map(name => [name, unzip('-p', path, name)]));
	const pages = await page.evaluate(xml => {
		const parts = {};
		for (const [name, source] of Object.entries(xml)) {
			const doc = new DOMParser().parseFromString(source, 'application/xml');
			if (doc.querySelector('parsererror')) throw Error('Invalid XML in ' + name);
			parts[name] = doc;
		}
		const root = parts['META-INF/container.xml'].querySelector('rootfile').getAttribute('full-path');
		const map = parts[root];
		const prefs = parts['Resources/Preferences.xml'].querySelector('DocumentPreference');
		if (prefs.getAttribute('PagesPerDocument') !== '1' || prefs.getAttribute('FacingPages') !== 'false') {
			throw Error('InDesign must start with one non-facing page before importing the spreads.');
		}
		const spreads = [], stories = new Map();
		for (const ref of map.querySelectorAll('[src]')) {
			const doc = parts[ref.getAttribute('src')];
			if (doc.documentElement.localName !== ref.localName) throw Error('Incorrect part: ' + ref.outerHTML);
			if (ref.localName === 'Spread') spreads.push(doc.documentElement.firstElementChild);
			if (ref.localName === 'Story') {
				const story = doc.documentElement.firstElementChild;
				stories.set(story.getAttribute('Self'), story);
			}
		}
		const numbers = (node, attr) => node.getAttribute(attr).split(' ').map(Number);
		const swatches = new Map(
			[...parts['Resources/Graphic.xml'].querySelectorAll('Color[Space="RGB"]')].map(color =>
				[color.getAttribute('Self'), numbers(color, 'ColorValue')]
			)
		);
		const text = node => [...node.querySelectorAll('Content, Br')].map(run =>
			run.localName === 'Br' ? '\n' : run.textContent).join('');
		return spreads.map((spread, index) => {
			const sheet = spread.querySelector('Page');
			if (spread.getAttribute('PageCount') !== '1' || spread.querySelectorAll('Page').length !== 1 ||
				sheet.getAttribute('Name') !== String(index + 1)) {
				throw Error('Expected one invoice page per spread in document order.');
			}
			const frames = [...spread.querySelectorAll('TextFrame, Rectangle')].map(item => {
				const story = stories.get(item.getAttribute('ParentStory'));
				if (item.localName === 'TextFrame' && !story) throw Error('Missing story');
				const table = story?.querySelector('Table');
				const cells = {};
				if (table) {
					for (const cell of table.querySelectorAll('Cell')) cells[cell.getAttribute('Name')] = text(cell);
				}
				const origin = numbers(sheet, 'ItemTransform');
				const position = numbers(item, 'ItemTransform');
				const points = [...item.querySelectorAll('PathPointType')].map(p => numbers(p, 'Anchor'));
				return {
					name: item.getAttribute('Name'), type: item.localName,
					fill: swatches.get(item.getAttribute('FillColor')),
					ink: swatches.get(story?.querySelector('CharacterStyleRange')?.getAttribute('FillColor')),
					inset: Number(item.querySelector('TextFramePreference InsetSpacing')?.textContent ?? 0),
					rect: [position[4] - origin[4], position[5] - origin[5], ...points[2]],
					text: story ? text(story) : '', cells,
					headers: table?.getAttribute('HeaderRowCount'),
					widths: table && [...table.querySelectorAll('Column')].map(c => Number(c.getAttribute('SingleColumnWidth')))
				};
			});
			return {size: numbers(sheet, 'GeometricBounds').slice(2), frames};
		});
	}, xml);
	return {pages, report};
}

function checkLayout(pages, project) {
	const mm = points => Math.round(points * 25.4 / 72 * 1000) / 1000;
	assert.equal(pages.length, project.pages.length);
	pages.forEach(({size, frames}, index) => {
		const page = project.pages[index];
		assert.deepEqual(size.map(mm), [page.height, page.width]);
		assert.equal(frames.length, page.frames.length);
		frames.forEach((frame, i) => {
			const source = page.frames[i];
			assert.deepEqual(frame.rect.map(mm), [source.x, source.y, source.w, source.h]);
			assert.equal(frame.type, source.type === 'girocode' ? 'Rectangle' : 'TextFrame');
			if (source.type === 'table') {
				const headers = source.showHeader === false ? 0 : 1;
				assert.equal(Number(frame.headers), headers);
				assert.equal(frame.widths.length, source.columns.length);
				assert.equal(mm(frame.widths.reduce((a, b) => a + b)), source.w);
				assert.equal(Object.keys(frame.cells).length, source.columns.length * (source.rows.length + headers));
			}
		});
	});
}

// Normalize decimal punctuation as strings. No floating point tolerance or
// second rounding pass can hide a one-cent difference between the three files.
function amount(value) {
	const number = value.replace(/[\s€]/g, '');
	const decimal = number.includes(',') ? number.replaceAll('.', '').replace(',', '.') : number;
	assert.match(decimal, /^\d+(?:\.\d{1,2})?$/);
	const [whole, fraction = ''] = decimal.split('.');
	return whole + '.' + fraction.padEnd(2, '0');
}

async function parity(page, project, sample) {
	const {pages, report} = await unpack(page, sample);
	checkLayout(pages, project);
	assert.match(report, /displayed values/);
	const frames = pages[0].frames;
	const rates = frames.find(f => f.name === 'Rates');
	const items = frames.find(f => f.name === 'Items');
	const idml = [rates.cells['2:0'], ...Array.from({length: 9}, (_, y) => items.cells['2:' + y])].map(amount);
	assert.doesNotMatch(items.text, /ROUND|Rates!|SUM\(|\{\{/);
	const xml = await readFile(await (await download(page, '#export-xml')).path(), 'utf8');
	const invoice = await page.evaluate(source => {
		const doc = new DOMParser().parseFromString(source, 'application/xml');
		const find = (node, tag) => node.getElementsByTagNameNS('*', tag)[0].textContent;
		const lines = [...doc.getElementsByTagNameNS('*', 'InvoiceLine')];
		return [
			find(lines[0], 'PriceAmount'), ...lines.map(line => find(line, 'LineExtensionAmount')),
			find(doc, 'TaxExclusiveAmount'), find(doc, 'TaxAmount'), find(doc, 'PayableAmount')
		];
	}, xml);
	const pdf = await page.pdf({preferCSSPageSize: true, printBackground: true,
		path: sampleDir && join(sampleDir, sample + '.pdf')});
	const printed = execFileSync('pdftotext', ['-layout', '-', '-'], {input: pdf, encoding: 'utf8'});
	const pdfAmounts = [...printed.matchAll(/[\d.]+,\d{2}\s*€/g)].map(match => amount(match[0]));
	assert.deepEqual(idml, invoice.map(amount));
	assert.deepEqual(pdfAmounts, idml, printed);
	console.log(sample, 'IDML = PDF = XRechnung (rate, lines, net, VAT, due):', idml.join(', '));
	return idml;
}

(async () => {
	const {createProject, makeFrame, makePage, makeTable, makeText} = await import('../src/model.js');
	const project = createProject(true);
	const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox']});
	try {
		const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
		page.setDefaultTimeout(7000);
		const errors = [], requests = [];
		page.on('pageerror', error => errors.push(error.message));
		page.on('request', request => requests.push(request.url()));
		await page.addInitScript(project => {
			const key = 'invoice-studio:projects:v1';
			if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([project]));
		}, project);
		await page.goto(studioURL);
		await page.click('.menu summary');
		await page.click('#project-name');
		assert.equal(await page.locator('.menu').evaluate(menu => menu.open), false);
		const imports = () => requests.filter(url => url.endsWith('/idml.js')).length;
		assert.equal(imports(), 0);
		const normal = await parity(page, project, 'invoice');
		assert.deepEqual(normal.slice(-3), ['420.00', '79.80', '499.80']);
		assert.equal(imports(), 1);
		const edit = async (table, index, value) => {
			await page.locator('table[aria-label="' + table + '"] tbody td').nth(index).click();
			await page.fill('#cell-entry', value);
			await page.press('#cell-entry', 'Enter');
		};
		await edit('Rates', 2, '999.99');
		await edit('Items', 1, '0h 1m');
		await edit('Items', 4, '0:30h');
		const rounded = await parity(page, project, 'rounding');
		assert.deepEqual(rounded.slice(1, 3), ['16.67', '500.00']);

		const second = makePage('A5');
		const text = makeText('Text & "test"', '**{{seller.name}}**\n\nPage {{pages.current}}/{{pages.total}} · {{=Items!C9}}', 15.5, 12.25, 115, 32);
		const table = makeTable('Notes', 15, 50, 115, 45, ['A & B', 'C'], [['<test>\n\n{{buyer.name}}', '']]);
		const qr = makeFrame('girocode', 'Payment');
		Object.assign(qr, {x: 40, y: 120, w: 38, h: 38});
		Object.assign(text.style, {textColor: '#ffffff', backgroundColor: '#13579b', padding: 2.5});
		const block = makeText('Color block', '', 15, 103, 115, 6, {backgroundColor: '#13579b'});
		second.frames.push(text, table, qr, block);
		project.pages.push(second);
		await page.evaluate(project => localStorage.setItem('invoice-studio:projects:v1', JSON.stringify([project])), project);
		await page.reload();
		await page.selectOption('#zoom', '1.25');
		const {pages, report} = await unpack(page, 'mixed-pages');
		checkLayout(pages, project);
		const [title, notes, placeholder, empty] = pages[1].frames;
		assert.deepEqual(title.fill, [19, 87, 155]);
		assert.deepEqual(title.ink, [255, 255, 255]);
		assert.ok(Math.abs(title.inset * 25.4 / 72 - 2.5) < 0.001);
		assert.equal(empty.text, '');
		assert.deepEqual(empty.fill, title.fill);
		assert.equal(empty.inset, 0);
		assert.equal(title.name, text.name);
		assert.equal(title.text, 'Studio Linden\n\nPage 2/2 · 499.80');
		assert.equal(notes.cells['0:0'], 'A & B');
		assert.equal(notes.cells['0:1'], '<test>\n\nNordlicht Design');
		assert.equal(notes.cells['1:1'], '');
		assert.equal(placeholder.text, '');
		assert.match(report, /Page 2.*Payment.*empty graphic frame/);
		assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('invoice-studio:projects:v1'))), [project]);

		await page.click('#add-signature');
		const unsigned = await unpack(page, 'unsigned');
		assert.match(unsigned.report, /No verified signature/);
		assert.equal(unsigned.pages[0].frames.at(-1).text, '');
		await page.click('#keys-open');
		const panel = page.locator('#key-dialog');
		await panel.getByRole('button', {name: 'Generate new key'}).click();
		await panel.getByRole('button', {name: 'Sign invoice'}).click();
		const proof = await panel.getByLabel('Verification block', {exact: true}).inputValue();
		await panel.getByRole('button', {name: 'Close', exact: true}).click();
		const signed = await unpack(page, 'signed');
		assert.match(signed.report, /Signature text is static/);
		assert.match(proof, /^IS1\./);
		assert.equal(signed.pages[0].frames.at(-1).text, proof);
		assert.deepEqual(errors, []);
		console.log('IDML geometry, native tables, line breaks, escaping, placeholders and menu behavior passed.');
	} finally {
		await browser.close();
	}
})().catch(error => {console.error(error); process.exit(1);});

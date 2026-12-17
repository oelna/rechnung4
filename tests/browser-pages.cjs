const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
	const { createProject, makePage, makeText, makeTable } = await import('../src/model.js');
	const { compileFormula } = await import('../src/formulas.js');
	const project = createProject();
	const first = project.pages[0];
	const second = makePage();
	const third = makePage();
	const data = makeTable('Work', 20, 50, 70, 25, ['Hours'], [[8]]);
	const total = makeTable('Total', 100, 15, 50, 25, ['Total'], [['']]);
	total.rows[0].cells[total.columns[0].id].formula = compileFormula('=Work!A1 * 60', [data, total]);
	first.frames = [makeText('Heading', 'Page {{pages.current}}', 20, 15, 60, 20), total, data];
	second.frames = [makeText('Existing', 'Existing', 20, 84, 40, 10)];
	project.exportSources = [];
	project.pages = [first, second, third];
	for (const sheet of project.pages) sheet.height = 100;
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1250, height: 900 } });
		page.setDefaultTimeout(5000);
		const errors = [];
		const prompts = [];
		page.on('pageerror', error => errors.push(error.message));
		page.on('dialog', async dialog => {
			prompts.push(dialog.message());
			await dialog.dismiss();
		});
		const key = 'invoice-studio:projects:v1';
		await page.addInitScript(({ project, key }) => {
			if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([project]));
		}, { project, key });
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		const button = name => page.getByRole('button', { name, exact: true });
		const item = name => button('Select page item ' + name);
		const icon = n => button('Select page ' + n);
		const sheet = n => page.locator('.sheet').nth(n - 1);
		const frame = name => page.locator('.frame[data-frame="' + first.frames.find(f => f.name === name).id + '"]');
		const order = n => sheet(n).locator('.frame').evaluateAll(nodes => nodes.map(node => node.dataset.frame));
		const start = first.frames.map(f => f.id);
		const undo = () => page.keyboard.press('Meta+z');
		const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key))[0], key);

		for (const title of ['Pages', 'Page Items', 'Properties', 'Page size', 'Canvas']) {
			const content = page.locator('#' + await button(title).getAttribute('aria-controls'));
			await button(title).click();
			assert.ok(await content.isHidden());
			assert.equal(await button(title).getAttribute('aria-expanded'), 'false');
			await button(title).press('Enter');
			assert.ok(await content.isVisible());
		}
		await button('Properties').click();
		await item('Heading').click();
		assert.ok(await page.locator('#properties').isHidden());
		await button('Properties').click();
		assert.equal(await page.inputValue('#frame-text-entry'), 'Page {{pages.current}}');

		// A pending property edit must commit without losing the click to a redraw.
		const x = page.getByLabel('X · mm', { exact: true });
		await x.fill('21');
		await button('Font').click();
		assert.equal(await button('Font').getAttribute('aria-expanded'), 'false');
		assert.equal(await x.inputValue(), '21');
		await undo();
		assert.equal(await x.inputValue(), '20');
		await button('Page Items').click();
		await page.reload();
		assert.equal(await button('Page Items').getAttribute('aria-expanded'), 'false');
		await button('Page Items').click();
		await item('Heading').click();
		assert.equal(await button('Font').getAttribute('aria-expanded'), 'false');
		assert.ok(await page.locator('#font-family').isHidden());
		await button('Font').click();
		await item('Work').click({ modifiers: ['Shift'] });
		await item('Heading').dragTo(icon(2));
		assert.deepEqual(await order(1), [total.id]);
		assert.deepEqual(await order(2), [second.frames[0].id, start[0], data.id]);
		assert.equal(await sheet(2).locator('.frame.selected').count(), 2);
		assert.equal(await frame('Heading').innerText().then(text => text.split('\n')[0]), 'Page 2');
		assert.equal(await frame('Total').locator('td').innerText(), '480');
		assert.equal(await frame('Heading').evaluate(node => node.style.top), '15mm');
		await undo();
		assert.deepEqual(await order(1), start);
		assert.deepEqual(await order(2), [second.frames[0].id]);

		await item('Heading').click();
		const handle = frame('Heading').locator('.move');
		await handle.dragTo(icon(2));
		assert.equal(await sheet(2).locator('.frame.selected').count(), 1);
		assert.equal(await frame('Heading').evaluate(node => node.style.left), '20mm');
		await undo();

		assert.deepEqual(await page.locator('.sheet-title').allTextContents(), ['PAGE 1', 'PAGE 2', 'PAGE 3']);
		await icon(1).dragTo(icon(3));
		assert.deepEqual((await saved()).pages.map(p => p.id), [second.id, third.id, first.id]);
		assert.equal(await icon(3).getAttribute('aria-current'), 'true');
		assert.ok(await sheet(3).locator('.frame.selected .frame-text').isVisible());
		assert.equal(await frame('Heading').locator('.frame-text').innerText(), 'Page 3');
		assert.equal(await frame('Total').locator('td').innerText(), '480');
		await undo();
		assert.deepEqual((await saved()).pages.map(p => p.id), [first.id, second.id, third.id]);
		assert.equal(await frame('Heading').locator('.frame-text').innerText(), 'Page 1');

		const dragToSheet = async cancel => {
			const source = await handle.boundingBox();
			const target = await sheet(2).boundingBox();
			await page.mouse.move(source.x + 3, source.y + 3);
			await page.mouse.down();
			await page.mouse.move(target.x + 158, target.y + 95, { steps: 8 });
			assert.ok(await sheet(2).locator('.page-ghost').isVisible());
			const preview = await sheet(2).locator('.page-ghost').evaluate(node => [node.style.left, node.style.top]);
			if (cancel) await page.keyboard.press('Escape');
			await page.mouse.up();
			assert.equal(await page.locator('.page-ghost, .page-drop').count(), 0);
			return preview;
		};
		await dragToSheet(true);
		assert.deepEqual(await order(1), start);
		const preview = await dragToSheet(false);
		assert.deepEqual(await order(2), [second.frames[0].id, start[0]]);
		assert.deepEqual(await frame('Heading').evaluate(node => [node.style.left, node.style.top]), preview);
		assert.notEqual(preview[0], '20mm');
		await page.reload();
		assert.deepEqual(await order(2), [second.frames[0].id, start[0]]);

		await icon(3).click();
		await button('Delete page').click();
		assert.equal((await saved()).pages.length, 2);
		assert.deepEqual(prompts, []);
		await button('Delete page').click();
		assert.deepEqual(prompts, ['Delete this page and its frames?']);
		assert.equal((await saved()).pages.length, 2);

		project.pages.push(...Array.from({ length: 42 }, () => makePage()));
		await page.evaluate(({ project, key }) => localStorage.setItem(key, JSON.stringify([project])), { project, key });
		await page.reload();
		await page.setViewportSize({ width: 1050, height: 630 });
		const panel = page.locator('.pages-section');
		assert.ok((await panel.boundingBox()).height <= 210);
		assert.ok(await page.locator('#pages').evaluate(node => node.scrollHeight > node.clientHeight));
		assert.equal(await icon(1).innerText(), '1');
		const a = await icon(1).boundingBox();
		const b = await icon(2).boundingBox();
		assert.ok(b.x > a.x && b.y === a.y);
		assert.ok((await icon(10).boundingBox()).y > a.y);
		await icon(10).dragTo(icon(1));
		await page.reload();
		assert.equal(await page.locator('.slot').first().getAttribute('id'), 'slot-' + project.pages[9].id);
		await icon(1).dragTo(icon(10), { targetPosition: { x: 4, y: 12 } });
		assert.equal((await saved()).pages[8].id, project.pages[9].id);
		await page.click('#add-page');
		assert.ok(await page.locator('#pages').evaluate(node => node.scrollTop > 0));
		assert.equal(await icon(46).getAttribute('aria-current'), 'true');
		assert.deepEqual(errors, []);
		console.log('Panel persistence, wrapped page sorting, page transfers, undo, references and page deletion passed.');
	} finally {
		await browser.close();
	}
})().catch(error => {
	console.error(error);
	process.exitCode = 1;
});

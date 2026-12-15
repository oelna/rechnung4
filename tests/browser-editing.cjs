const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
	const { createProject, makeText, makeTable } = await import('../src/model.js');
	const project = createProject();
	project.pages[0].frames = [
		makeText('Title', 'Hello', 20, 20, 120, 25),
		makeTable('Notes', 20, 60, 120, 80, ['Work', 'Hours'], [
			['Design', '1'],
			['Review', '']
		])
	];
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1250, height: 800 } });
		page.setDefaultTimeout(5000);
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.addInitScript((project) => {
			const key = 'invoice-studio:projects:v1';
			if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([project]));
		}, project);
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		const text = page.locator('.frame-text');
		const cells = page.locator('.sheet tbody td');
		const entry = page.locator('#cell-entry');
		const focused = () => page.evaluate(() => document.activeElement.id);
		const checkCell = async (address, value) => {
			assert.equal(await focused(), 'cell-entry');
			assert.equal(await page.getByLabel('Cell ' + address, { exact: true }).inputValue(), value);
			assert.ok((await page.locator('td[data-selected="true"]').getAttribute('title')).startsWith(address));
		};

		await text.click();
		assert.equal(await focused(), 'frame-text-entry');
		await page.keyboard.press('Escape');
		await page.keyboard.press('ArrowRight');
		const titleX = () => text.evaluate((node) => node.parentElement.style.left);
		assert.equal(await titleX(), '21mm');
		await text.click();
		await page.keyboard.press('End');
		await page.keyboard.type('!');
		assert.equal(await text.innerText(), 'Hello!');
		await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
		assert.equal(await text.innerText(), 'Hello');
		assert.equal(await titleX(), '21mm');
		await page.keyboard.press('Escape');
		await page.keyboard.press('Meta+z');
		assert.equal(await titleX(), '20mm');

		assert.equal(await cells.nth(1).getAttribute('title'), 'B1 · 1');
		assert.equal(await cells.nth(3).getAttribute('title'), 'B2');
		await cells.first().click();
		await checkCell('A1', 'Design');
		await page.keyboard.type('Artwork');
		await page.keyboard.press('Tab');
		await checkCell('B1', '1');
		assert.equal(await cells.first().innerText(), 'Artwork');
		await page.keyboard.type('3');
		await page.keyboard.press('Tab');
		await checkCell('A2', 'Review');
		await page.keyboard.press('Shift+Tab');
		await checkCell('B1', '3');
		await entry.fill('=2+');
		await page.keyboard.press('Tab');
		await checkCell('B1', '=2+');
		assert.equal(await cells.nth(1).innerText(), '3');
		await entry.fill('=2+3');
		await page.keyboard.press('Tab');
		await checkCell('A2', 'Review');
		assert.equal(await cells.nth(1).getAttribute('title'), 'B1 · 5');

		await page.keyboard.type('Final');
		await page.keyboard.press('Shift+Enter');
		await page.keyboard.type('review');
		await cells.last().click();
		await checkCell('B2', '');
		assert.equal(await cells.nth(2).textContent(), 'Final\nreview');
		await entry.fill('=B1*2');
		await text.click();
		assert.equal(await focused(), 'frame-text-entry');
		await cells.last().click();
		await checkCell('B2', '=B1 * 2');
		assert.equal(await page.locator('#cell-references').innerText(), 'B1');
		await entry.fill('=B1*3');
		await page.keyboard.press('Tab');
		assert.equal(await focused(), 'column-heading');
		await cells.first().click();
		await page.keyboard.press('Shift+Tab');
		assert.notEqual(await focused(), 'cell-entry');
		await page.reload();
		assert.equal(await cells.last().innerText(), '15');
		assert.equal(await titleX(), '20mm');

		await text.click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('ArrowRight');
		assert.equal(await titleX(), '21mm');
		await page.click('#library-open');
		await page.click('#project-new');
		await page.keyboard.press('Meta+z');
		assert.equal(await page.locator('.frame.selected').count(), 0);
		assert.equal(await page.locator('table[aria-label="Notes"]').count(), 0);
		assert.deepEqual(errors, []);
		console.log('Frame focus, text undo, cell edits, Tab navigation and coordinate tooltips passed.');
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});

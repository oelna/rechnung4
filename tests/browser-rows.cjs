const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
		page.setDefaultTimeout(5000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		const items = page.locator('.frame:has(table[aria-label="Items"])');
		const cell = (y, x) => items.locator('tbody tr').nth(y).locator('td').nth(x);
		const handle = index => items.locator('.row-handles button').nth(index);
		const entry = page.locator('#cell-entry');
		const preview = () => page.getAttribute('#preview', 'aria-pressed');
		const drag = async (from, to, cancel = false) => {
			// A redraw creates all buttons at the top until ResizeObserver
			// has measured the new rows. Wait before reading drag coordinates.
			await page.waitForFunction(() => {
				const table = document.querySelector('table[aria-label="Items"]');
				const handles = table.closest('.frame').querySelector('.row-handles');
				return [...table.tBodies[0].rows].every((row, i) => {
					const handle = handles.children[i];
					return handle.offsetTop === row.offsetTop && handle.offsetHeight === row.offsetHeight;
				});
			});
			const start = await handle(from).boundingBox();
			const end = await handle(to).boundingBox();
			const x = start.x + start.width / 2;
			await page.mouse.move(x, start.y + start.height / 2);
			await page.mouse.down();
			await page.mouse.move(x, end.y + end.height * (to > from ? 0.8 : 0.2), { steps: 6 });
			assert.ok(await items.locator('.row-marker').isVisible());
			if (cancel) await page.keyboard.press('Escape');
			await page.mouse.up();
			assert.ok(await items.locator('.row-marker').isHidden());
		};

		await page.keyboard.down('w');
		await page.keyboard.down('w');
		await page.keyboard.up('w');
		assert.equal(await preview(), 'true');
		assert.ok(await handle(0).isHidden());
		await page.keyboard.press('w');
		assert.equal(await preview(), 'false');
		await page.focus('#project-name');
		await page.keyboard.press('w');
		assert.equal(await preview(), 'false');
		await page.locator('#project-name').blur();
		await cell(0, 0).click();
		await page.keyboard.type('New work');
		assert.equal(await preview(), 'false');
		await page.keyboard.press('Shift+Enter');
		await page.keyboard.type('Part two');
		await page.keyboard.press('Enter');
		await cell(0, 2).click();
		for (const zoom of ['.55', '1.25', '.7']) {
			await page.selectOption('#zoom', zoom);
			await items.scrollIntoViewIfNeeded();
			for (const i of [0, 1, 5]) {
				const box = await handle(i).boundingBox();
				const target = await cell(i, 0).boundingBox();
				assert.ok(Math.abs(box.y - target.y) < 1, 'Row alignment at ' + zoom);
				assert.ok(Math.abs(box.height - target.height) < 1);
				assert.ok(box.x + box.width <= target.x + 1);
			}
		}
		if (process.env.UI_PREVIEW) {
			await page.screenshot({ path: process.env.UI_PREVIEW + '-rows.png' });
		}
		await drag(0, 5, true);
		assert.equal(await cell(0, 0).textContent(), 'New work\nPart two');
		await drag(0, 5);
		assert.equal(await cell(5, 0).textContent(), 'New work\nPart two');
		assert.equal(await entry.inputValue(), '=ROUND(B6 * Rates!C1, 2)');
		assert.deepEqual(await page.locator('#cell-references span').allTextContents(), ['B6', 'Rates!C1']);
		assert.equal(await cell(8, 2).innerText(), '499,80 €');
		await page.reload();
		assert.equal(await cell(5, 0).textContent(), 'New work\nPart two');
		await cell(5, 0).click();
		await entry.fill('Edited while focused');
		await drag(5, 0);
		assert.equal(await cell(0, 0).textContent(), 'Edited while focused');
		await handle(0).press('Alt+ArrowDown');
		assert.equal(await cell(1, 0).textContent(), 'Edited while focused');
		await drag(6, 2);
		assert.match(await page.innerText('#status'), /Keep rows in each XRechnung range together/);
		assert.equal(await cell(8, 2).innerText(), '499,80 €');
		const x = page.getByLabel('X · mm', { exact: true });
		await x.fill('0');
		await x.blur();
		await page.getByLabel('Show column headings').check();
		await items.locator('.row-handles.right').waitFor();
		const rightHandle = await handle(0).boundingBox();
		const firstRow = await cell(0, 0).boundingBox();
		assert.ok(Math.abs(rightHandle.y - firstRow.y) < 1);
		assert.ok(rightHandle.x > firstRow.x + firstRow.width);
		await drag(1, 0);
		assert.equal(await cell(0, 0).textContent(), 'Edited while focused');
		await page.keyboard.press('w');
		assert.ok(await handle(0).isHidden());
		await page.keyboard.press('w');
		await page.emulateMedia({ media: 'print' });
		assert.ok(await handle(0).isHidden());
		assert.deepEqual(errors, []);
		console.log('W shortcut, row handles, edits, drag, cancellation, keyboard and print passed.');
	} finally {
		await browser.close();
	}
})().catch(error => {
	console.error(error);
	process.exitCode = 1;
});

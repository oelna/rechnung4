const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1250, height: 940 } });
		page.setDefaultTimeout(5000);
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		// Preferences saved before margin guides were configurable have only these two values.
		await page.addInitScript(() => {
			const key = 'invoice-studio:settings:v1';
			if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ gridSize: 5, snapSize: 1 }));
		});
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		const gear = page.locator('.statusbar').getByRole('button', { name: 'Settings', exact: true });
		const panel = page.locator('#settings-dialog');
		const grid = panel.getByLabel('Grid size · mm', { exact: true });
		const snap = panel.getByLabel('Snap size · mm', { exact: true });
		const margins = ['Top', 'Bottom', 'Left', 'Right'].map((side) =>
			panel.getByLabel(side + ' · mm', { exact: true })
		);
		const defaults = [45, 25, 20, 20],
			custom = [0, 12.5, 17, 22];
		const checkFields = async (expected) =>
			assert.deepEqual(await Promise.all(margins.map((m) => m.inputValue())), expected.map(String));
		const checkGuides = async (expected) => {
			const guides = await page.locator('.page-guides').evaluateAll((layers) =>
				layers.map((layer) => {
					const horizontal = layer.querySelector('.page-margin.horizontal');
					const vertical = layer.querySelector('.page-margin.vertical');
					if (!horizontal || getComputedStyle(layer).display === 'none') return null;

					const { width, height } = layer.viewBox.baseVal;
					const box = horizontal.getBBox();
					return {
						offsets: [box.y, height - box.y - box.height, box.x, width - box.x - box.width],
						colors: [getComputedStyle(horizontal).stroke, getComputedStyle(vertical).stroke]
					};
				})
			);
			assert.ok(guides.length);
			for (const guide of guides) {
				if (!expected) {
					assert.equal(guide, null);
					continue;
				}
				assert.deepEqual(guide.offsets, expected);
				assert.deepEqual(guide.colors, ['rgb(255, 56, 255)', 'rgb(166, 40, 255)']);
			}
		};
		const save = () => panel.getByRole('button', { name: 'Save settings' }).click();
		const gridSize = () =>
			page
				.locator('.page-grid')
				.first()
				.evaluate((path) => path.getPointAtLength(0).x);
		assert.equal(await page.locator('.doc-label,.filename-icon').count(), 0);
		assert.equal(await gridSize(), 5);
		await checkGuides(defaults);
		if (process.env.UI_PREVIEW) await page.screenshot({ path: process.env.UI_PREVIEW + '-guides.png' });
		await gear.click();
		assert.equal(await grid.inputValue(), '5');
		assert.equal(await snap.inputValue(), '1');
		await checkFields(defaults);
		if (process.env.UI_PREVIEW) await page.screenshot({ path: process.env.UI_PREVIEW + '-settings.png' });
		await grid.press('Shift+ArrowUp');
		assert.equal(await grid.inputValue(), '15');
		await grid.fill('7.5');
		await grid.press('Tab');
		assert.ok(await snap.evaluate((field) => field === document.activeElement));
		await snap.fill('0');
		await save();
		assert.ok(await panel.isVisible());
		await snap.fill('2.5');
		await margins[0].fill('-1');
		await save();
		assert.ok(await panel.isVisible());
		for (const [i, field] of margins.entries()) await field.fill(String(custom[i]));
		await panel.locator('.dialog-toggle').click();
		await panel.locator('.dialog-toggle').click();
		assert.equal(await snap.inputValue(), '2.5');
		await save();
		await panel.waitFor({ state: 'hidden' });
		await checkGuides(custom);
		assert.equal(await gridSize(), 7.5);
		await page.reload();
		await page.click('#library-open');
		await page.click('#project-new');
		await checkGuides(custom);
		await page.uncheck('#grid');
		await checkGuides(null);
		await page.check('#grid');
		await page.click('#preview');
		await checkGuides(null);
		await page.click('#preview');
		await page.emulateMedia({ media: 'print' });
		await checkGuides(null);
		await page.emulateMedia({ media: 'screen' });
		await checkGuides(custom);
		assert.equal(await gridSize(), 7.5);
		await gear.click();
		assert.equal(await snap.inputValue(), '2.5');
		await checkFields(custom);
		await page.click('#settings-reset');
		await checkFields(defaults);
		assert.equal(await snap.inputValue(), '1');
		await panel.locator('[data-close]').click();
		await checkGuides(custom);
		await page.click('#add-text');
		const frame = page.locator('.frame.selected');
		const drag = async (selector, dx, dy) => {
			const box = await frame.locator(selector).boundingBox();
			const x = box.x + box.width / 2,
				y = box.y + box.height / 2;
			await page.mouse.move(x, y);
			await page.mouse.down();
			await page.mouse.move(x + dx, y + dy, { steps: 5 });
			await page.mouse.up();
		};
		const get = (key) => frame.evaluate((f, key) => parseFloat(f.style[key]), key);
		const shiftDrag = async (horizontal, selector = '.move') => {
			const [xKey, yKey] = selector === '.grip' ? ['width', 'height'] : ['left', 'top'];
			const moving = horizontal ? xKey : yKey;
			const fixed = horizontal ? yKey : xKey;
			const start = await get(moving),
				locked = await get(fixed);
			const box = await frame.locator(selector).boundingBox();
			const x = box.x + box.width / 2,
				y = box.y + box.height / 2;
			const move = (along, across) =>
				page.mouse.move(x + (horizontal ? along : across), y + (horizontal ? across : along));
			await move(0, 0);
			await page.keyboard.down('Shift');
			await page.mouse.down();
			await move(12, 1);
			await move(20, 70);
			assert.ok((await get(moving)) > start);
			assert.equal(await get(fixed), locked);
			await page.keyboard.up('Shift');
			await move(22, 75);
			assert.ok((await get(fixed)) > locked);
			await page.keyboard.down('Shift');
			await move(24, 80);
			await page.mouse.up();
			await page.keyboard.up('Shift');
			assert.equal(await get(fixed), locked);
		};
		await shiftDrag(true);
		assert.equal((await get('left')) % 2.5, 0);
		await shiftDrag(true, '.grip');
		await shiftDrag(false, '.grip');
		await page.keyboard.press('Meta+z');
		assert.equal(await get('height'), 27);
		assert.notEqual(await get('width'), 82);
		await page.keyboard.press('Meta+z');
		assert.equal(await get('width'), 82);
		assert.notEqual(await get('left'), 16);
		await page.keyboard.press('Meta+z');
		assert.equal(await get('left'), 16);
		await page.keyboard.press('Shift+ArrowDown');
		assert.equal(await get('top'), 36);
		await page.keyboard.press('Control+z');
		assert.equal(await get('top'), 26);
		await page.getByLabel('X · mm', { exact: true }).press('ArrowUp');
		assert.equal(await get('left'), 17);
		await page.keyboard.press('Meta+z');
		assert.equal(await get('left'), 16);
		await drag('.move', 24, 18);
		for (const key of ['left', 'top']) assert.equal((await get(key)) % 2.5, 0);
		await drag('.grip', 25, 20);
		for (const key of ['width', 'height']) assert.equal((await get(key)) % 2.5, 0);
		await page.uncheck('#snap');
		await drag('.move', 3, 4);
		assert.notEqual((await get('left')) % 2.5, 0);
		await shiftDrag(false);
		await gear.click();
		await page.click('#settings-reset');
		await save();
		await page.reload();
		await checkGuides(defaults);
		assert.equal(await gridSize(), 5);
		assert.deepEqual(errors, []);
		console.log(
			'Settings defaults, validation, cancellation, persistence, grid, margin guides, frame snapping and Shift-drag passed.'
		);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exit(1);
});

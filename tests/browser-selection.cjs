const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
	const { createProject, makeText, makeTable } = await import('../src/model.js');
	const project = createProject();
	project.pages[0].frames = [
		makeText('First', 'Hello', 20, 10, 40, 15),
		makeTable('Work', 50, 50, 30, 45, ['Item'], [['Draft']]),
		makeText('Last', 'Goodbye', 150, 126, 44, 20)
	];
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1250, height: 900 } });
		page.setDefaultTimeout(5000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		await page.addInitScript(project => {
			const key = 'invoice-studio:projects:v1';
			if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([project]));
		}, project);
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		const frames = page.locator('.sheet .frame');
		const button = name => page.getByRole('button', { name, exact: true });
		const toggle = target => target.click({ modifiers: ['Shift'] });
		const positions = () => frames.evaluateAll(nodes => nodes.map(node =>
			[parseFloat(node.style.left), parseFloat(node.style.top)]
		));
		const count = async n => {
			assert.equal(await page.locator('.frame.selected').count(), n);
			assert.equal(await page.locator('.frame-guide.selected').count(), n);
			assert.equal(await page.locator('#layers [aria-pressed=true]').count(), n);
			assert.equal(await page.locator('.grip').count(), n === 1 ? 1 : 0);
		};

		await frames.first().click();
		await toggle(page.locator('.frame th'));
		await count(2);
		assert.ok(await button('Distribute horizontally').isDisabled());
		assert.equal(await page.locator('#column-heading').count(), 0);
		await toggle(page.locator('.frame td'));
		await count(1);
		await page.getByLabel('Name', { exact: true }).fill('Renamed');
		await toggle(frames.last());
		await count(2);
		assert.ok(await button('Select page item Renamed').isVisible());
		await page.locator('.frame td').click();
		await page.fill('#cell-entry', 'Updated');
		await toggle(button('Select page item Last'));
		await count(2);
		assert.equal(await page.innerText('.frame td'), 'Updated');
		await toggle(frames.first());
		await count(3);
		assert.equal(await page.innerText('#selection-count'), '3 selected');
		const original = await positions();
		for (const [command, index, coordinates] of [
			['Align left', 0, [20, 20, 20]],
			['Align horizontal centers', 0, [87, 92, 85]],
			['Align right', 0, [154, 164, 150]],
			['Align top', 1, [10, 10, 10]],
			['Align vertical centers', 1, [70.5, 55.5, 68]],
			['Align bottom', 1, [131, 101, 126]],
			['Distribute horizontally', 0, [20, 91, 150]],
			['Distribute vertically', 1, [10, 54.25, 126]]
		]) {
			await button(command).click();
			assert.deepEqual((await positions()).map(point => point[index]), coordinates);
			await page.keyboard.press('Meta+z');
			assert.deepEqual(await positions(), original);
			await count(3);
		}

		await page.keyboard.press('Shift+ArrowRight');
		assert.deepEqual(await positions(), [[30, 10], [60, 50], [160, 126]]);
		await page.keyboard.press('Control+z');
		const handle = await frames.first().locator('.move').boundingBox();
		const x = handle.x + handle.width / 2;
		const y = handle.y + handle.height / 2;
		await page.mouse.move(x, y);
		await page.keyboard.down('Shift');
		await page.mouse.down();
		await page.mouse.move(x + 120, y + 10, { steps: 4 });
		await page.mouse.up();
		await page.keyboard.up('Shift');
		await count(3);
		assert.deepEqual(await positions(), [[36, 10], [66, 50], [166, 126]]);
		await page.keyboard.press('Meta+z');
		assert.deepEqual(await positions(), original);

		const palettes = [];
		for (const colorScheme of ['light', 'dark']) {
			await page.emulateMedia({ colorScheme });
			const palette = await page.evaluate(() => {
				const style = selector => getComputedStyle(document.querySelector(selector));
				return {
					scheme: style(':root').colorScheme,
					panel: style('.inspector').backgroundColor,
					header: style('.panel-title').backgroundColor,
					title: style('.panel-title h2').backgroundColor,
					paper: style('.slot').backgroundColor,
					ink: style('.frame-text').color
				};
			});
			assert.equal(palette.scheme, colorScheme);
			assert.equal(palette.title, palette.panel);
			assert.notEqual(palette.header, palette.panel);
			palettes.push(palette);
		}
		assert.notEqual(palettes[0].panel, palettes[1].panel);
		assert.equal(palettes[0].paper, palettes[1].paper);
		assert.equal(palettes[0].ink, palettes[1].ink);

		await page.keyboard.press('w');
		assert.equal(await page.locator('.move:visible').count(), 0);
		await page.keyboard.press('w');
		await count(3);
		await button('Distribute vertically').click();
		await page.locator('.sheet').click({ position: { x: 8, y: 8 } });
		await count(0);
		await page.reload();
		assert.deepEqual(await positions(), [[20, 10], [50, 54.25], [150, 126]]);
		await frames.first().click();
		await toggle(frames.last());
		await frames.first().click();
		await count(1);
		assert.ok(await page.locator('#frame-text-entry').evaluate(node => node === document.activeElement));
		await page.click('#add-page');
		await page.click('#add-text');
		await toggle(frames.first());
		await count(1);
		assert.deepEqual(errors, []);
		console.log('Shift selection, alignment, distribution, group moves, undo, themes and persistence passed.');
	} finally {
		await browser.close();
	}
})().catch(error => {
	console.error(error);
	process.exitCode = 1;
});

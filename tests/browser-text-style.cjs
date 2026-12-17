const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function appearance(frame) {
	return frame.evaluate((node) => {
		const style = getComputedStyle(node);
		return {
			ink: style.color,
			fill: style.backgroundColor,
			padding: style.padding,
			width: style.width,
			height: style.height
		};
	});
}

(async () => {
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1250, height: 940 } });
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		await page.click('#add-page');
		await page.click('#add-text');
		const text = page.locator('.sheet').last().locator('.frame-text');
		const original = await appearance(text);
		assert.equal(original.fill, 'rgba(0, 0, 0, 0)');
		assert.equal(original.padding, '0px');

		const transparent = page.getByLabel('Transparent background');
		const ink = page.getByLabel('Text color hex');
		const padding = page.getByLabel('Padding · mm', { exact: true });
		assert.ok(await transparent.isChecked());
		await page.fill('#frame-backgroundColor', '#13579b');
		assert.equal(await page.getByLabel('Background color hex').inputValue(), '#13579b');
		assert.ok(!(await transparent.isChecked()));
		await transparent.check();
		assert.equal((await appearance(text)).fill, original.fill);
		await transparent.uncheck();
		await ink.fill('FFDDAA');
		await ink.press('Enter');
		assert.equal(await page.inputValue('#frame-textColor'), '#ffddaa');
		await ink.fill('invalid');
		await ink.blur();
		assert.equal(await ink.inputValue(), '#ffddaa');

		await padding.fill('2.5');
		await padding.blur();
		await padding.press('ArrowUp');
		assert.equal(await padding.inputValue(), '3');
		await padding.press('ArrowDown');
		assert.equal(await padding.inputValue(), '2');
		await padding.fill('2.5');
		await padding.blur();
		const styled = await appearance(text);
		assert.equal(styled.width, original.width);
		assert.equal(styled.height, original.height);
		assert.equal(styled.ink, 'rgb(255, 221, 170)');
		assert.equal(styled.fill, 'rgb(19, 87, 155)');
		assert.ok(Math.abs(parseFloat(styled.padding) - 2.5 * 96 / 25.4) < 0.01);
		if (process.env.UI_PREVIEW) {
			await page.screenshot({ path: process.env.UI_PREVIEW + '-appearance.png' });
		}

		await page.fill('#frame-text-entry', '');
		await page.reload();
		assert.equal(await text.textContent(), '');
		assert.deepEqual(await appearance(text), styled);
		await page.click('#preview');
		assert.deepEqual(await appearance(text), styled);
		await page.emulateMedia({ media: 'print' });
		assert.deepEqual(await appearance(text), styled);
		if (process.env.UI_PREVIEW) {
			await page.pdf({ path: process.env.UI_PREVIEW + '-block.pdf', preferCSSPageSize: true });
		}
		console.log('Text colors, transparency, padding, empty frames, reload, preview and print passed.');
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});

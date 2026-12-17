const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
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
		page.on('pageerror', error => errors.push(error.message));
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		const viewport = page.locator('#viewport');
		const position = () => viewport.evaluate(view => [view.scrollLeft, view.scrollTop]);
		const title = await page.title();

		// Chromium normally retains the scroll position. Simulate WebKit losing
		// both offsets after the editor has received beforeprint.
		await page.evaluate(() => {
			window.addEventListener('beforeprint', () => {
				document.querySelector('#viewport').scrollTo(0, 0);
			});
		});
		const printPages = async () => {
			const before = await position();
			const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
			assert.deepEqual(await position(), before);
			assert.equal(await page.title(), title);
			const text = execFileSync('pdftotext', ['-', '-'], { input: pdf, encoding: 'utf8' });
			return text.split('\f').slice(0, -1);
		};

		const single = await printPages();
		assert.equal(single.length, 1);
		assert.match(single[0], /Rechnung/);
		await page.click('#add-page');
		await page.click('#add-text');
		await page.fill('#frame-text-entry', 'Second page marker');
		await viewport.evaluate(view => view.scrollTo(220, 670));
		assert.deepEqual(await position(), [220, 670]);
		const multiple = await printPages();
		assert.equal(multiple.length, 2);
		assert.match(multiple[0], /Rechnung/);
		assert.match(multiple[1], /Second page marker/);

		// The A4 print wrapper fits a whole-pixel page without rescaling its contents.
		await page.emulateMedia({ media: 'print' });
		const sizes = await page.locator('.slot').evaluateAll(slots => slots.map(slot => ({
			height: slot.getBoundingClientRect().height,
			sheet: slot.querySelector('.sheet').getBoundingClientRect().height
		})));
		for (const { height, sheet } of sizes) {
			assert.ok(Math.abs(sheet - 297 * 96 / 25.4) < 0.02);
			assert.equal(height, Math.floor(sheet));
		}
		await page.emulateMedia({ media: 'screen' });

		// Closing the dialog without saving must restore the title and pan too.
		await page.evaluate(() => {
			window.printTitles = [];
			window.print = () => {
				window.dispatchEvent(new Event('beforeprint'));
				window.printTitles.push(document.title);
				window.dispatchEvent(new Event('afterprint'));
			};
		});
		await page.click('#preview');
		await viewport.evaluate(view => view.scrollTo(133, 345));
		for (const button of ['#print', '#export-print']) {
			if (button === '#export-print') await page.click('.menu summary');
			await page.click(button);
			assert.deepEqual(await position(), [133, 345]);
			assert.equal(await page.title(), title);
		}
		const titles = await page.evaluate(() => window.printTitles);
		assert.equal(titles.length, 2);
		assert.notEqual(titles[0], title);
		assert.equal(titles[0], titles[1]);
		assert.deepEqual(errors, []);
		console.log('Print page counts, paper dimensions, viewport position and dialog cancellation passed.');
	} finally {
		await browser.close();
	}
})().catch(error => {
	console.error(error);
	process.exitCode = 1;
});

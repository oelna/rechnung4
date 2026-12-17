const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
	try {
		const page = await browser.newPage({ viewport: { width: 1250, height: 940 }, colorScheme: 'dark' });
		page.setDefaultTimeout(5000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');

		const field = name => page.getByLabel(name, { exact: true });
		const checkValue = async (name, value) => {
			assert.equal(await field(name).inputValue(), String(value), name);
		};
		const click = async (name, shift = false) => {
			const button = page.getByRole('button', { name, exact: true });
			await button.click({ modifiers: shift ? ['Shift'] : [] });
		};
		const tabTo = async (name, backwards = false) => {
			await page.keyboard.press(backwards ? 'Shift+Tab' : 'Tab');
			assert.ok(await field(name).evaluate(node => document.activeElement === node), name);
		};
		const checkLayout = async () => {
			const fields = page.locator('input[type="number"]:visible');
			assert.ok(await fields.count());
			assert.deepEqual(await fields.evaluateAll(nodes => nodes.filter(input => {
				const buttons = input.closest('.number-control')?.querySelectorAll('button');
				return buttons?.length !== 2 || [...buttons].some(button =>
					button.tabIndex !== -1 || button.getBoundingClientRect().right > input.getBoundingClientRect().left
				);
			}).map(node => node.id)), []);
		};

		await checkLayout();
		await field('Width · mm').fill('210.25');
		await tabTo('Height · mm');
		await page.reload();
		await checkValue('Width · mm', 210.25);
		await click('Decrease Width · mm');
		await checkValue('Width · mm', 210);

		await page.click('#settings-open');
		await checkLayout();
		if (process.env.UI_PREVIEW) {
			await page.locator('#settings-dialog').screenshot({ path: process.env.UI_PREVIEW + '-steppers.png' });
		}
		await click('Increase Number of columns');
		await checkValue('Number of columns', 2);
		assert.match(await page.locator('#column-width').innerText(), /82\.5 mm/);
		await click('Increase Number of columns', true);
		await checkValue('Number of columns', 10);
		await tabTo('Gap · mm');
		await tabTo('Number of columns', true);
		await click('Decrease Number of columns', true);
		await checkValue('Number of columns', 1);
		await click('Save settings');

		await page.click('#add-text');
		await checkLayout();
		await page.setViewportSize({ width: 620, height: 840 });
		await field('X · mm').fill('12.375');
		await tabTo('Y · mm');
		await checkValue('X · mm', 12.375);
		assert.ok(await field('X · mm').evaluate(input => input.scrollWidth <= input.clientWidth));
		await tabTo('Width · mm');
		await tabTo('Height · mm');
		await tabTo('Width · mm', true);
		await page.setViewportSize({ width: 1250, height: 940 });
		await click('Increase X · mm');
		await checkValue('X · mm', 13);
		await page.keyboard.press('Shift+ArrowUp');
		await checkValue('X · mm', 20);
		await page.keyboard.press('Shift+ArrowDown');
		await checkValue('X · mm', 10);
		await field('X · mm').fill('13.25');
		await field('Y · mm').click();
		await checkValue('X · mm', 13.25);
		await tabTo('X · mm', true);

		await field('Size · pt').fill('11.125');
		assert.ok(await field('Size · pt').evaluate(input => input.checkValidity()));
		await tabTo('Line height');
		await checkValue('Size · pt', 11.125);
		await field('Line height').fill('1.19');
		for (const expected of [1.2, 1.3, 1.4]) {
			await click('Increase Line height', true);
			await checkValue('Line height', expected);
		}
		await field('Line height').fill('1.235');
		await page.keyboard.press('Enter');
		await checkValue('Line height', 1.235);
		await page.keyboard.press('ArrowDown');
		await checkValue('Line height', 1.23);
		await page.keyboard.press('ArrowUp');
		await checkValue('Line height', 1.24);
		await field('Line height').fill('1.317');
		await click('Increase Size · pt');
		await checkValue('Line height', 1.317);
		await checkValue('Size · pt', 11.5);
		await click('Decrease Size · pt', true);
		await checkValue('Size · pt', 10);

		await page.locator('table[aria-label="Items"] td').first().click();
		await checkLayout();
		await field('Column width weight').fill('24.75');
		await click('Increase Column width weight');
		await checkValue('Column width weight', 25);
		await page.keyboard.press('Shift+ArrowDown');
		await checkValue('Column width weight', 20);
		await field('Line width · pt').fill('0.29');
		await click('Increase Line width · pt');
		await checkValue('Line width · pt', 0.3);
		await page.keyboard.press('ArrowUp');
		await checkValue('Line width · pt', 0.35);
		await page.keyboard.press('Shift+ArrowUp');
		await checkValue('Line width · pt', 0.5);
		await tabTo('Space after · mm');
		await field('Space after · mm').fill('2.01');
		await click('Decrease Space after · mm');
		await checkValue('Space after · mm', 2);
		assert.deepEqual(errors, []);
		console.log('Numeric fields, left steppers, fractions, increments, Shift and Tab navigation passed.');
	} finally {
		await browser.close();
	}
})().catch(error => {
	console.error(error);
	process.exitCode = 1;
});

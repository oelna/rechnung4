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
		page.on('pageerror', error => errors.push(error.message));
		await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
		const panel = page.locator('#key-dialog');
		const editor = panel.locator('#payload-template');
		const preview = panel.getByLabel('Live preview', { exact: true });
		const button = name => panel.getByRole('button', { name, exact: true });
		const expand = () => panel.getByText('Payload template', { exact: true }).click();
		const open = async () => {
			await page.click('#keys-open');
			await expand();
		};
		const snapshot = () => page.evaluate(() =>
			JSON.parse(localStorage.getItem('invoice-studio:projects:v1'))[0]
		);
		await page.click('#add-text');
		await page.fill('#frame-text-entry', 'Due {{total}} EUR');
		assert.equal(await page.innerText('.selected .frame-text'), 'Due 499.80 EUR');
		await page.click('#add-table');
		const cell = page.locator('.selected td').first();
		await cell.click();
		await page.fill('#cell-entry', '{{total}}');
		await page.press('#cell-entry', 'Enter');
		assert.equal(await cell.innerText(), '499.80');
		await open();
		const initial = await editor.inputValue();
		const compact = await preview.inputValue();
		assert.equal(compact, 'INV-2026-001\n2026-12-06\nStudio Linden\nNordlicht Design\n499.80 EUR');
		if (process.env.UI_PREVIEW) {
			await panel.screenshot({ path: process.env.UI_PREVIEW + '-template.png' });
		}
		await editor.fill('{{=Items!Z100}}');
		assert.equal(await preview.inputValue(), '');
		assert.match(await panel.innerText('.payload-info'), /#REF!/);
		const custom = '{{number}} · {{=Items!A1}}\n=Rates!C1\n{{total}} EUR';
		const resolved = 'INV-2026-001 · Konzept Saison 2022/23\n60\n499.80 EUR';
		await editor.fill(custom);
		assert.equal(await preview.inputValue(), resolved);
		await button('Close').click();
		await page.reload();
		await open();
		assert.equal(await editor.inputValue(), custom);
		await button('Generate new key').click();
		await button('Sign invoice').click();
		assert.equal(await panel.getByLabel('Signed payload', { exact: true }).inputValue(), resolved);
		await expand();
		await button('Reset to default').click();
		assert.equal(await editor.inputValue(), initial);
		assert.equal(await preview.inputValue(), compact);
		await panel.getByText(/needs verification or re-signing/).waitFor();
		assert.equal((await snapshot()).signature.payload, resolved);
		await button('Sign invoice').click();
		await panel.getByText('Verified against the current payload.').waitFor();
		assert.equal((await snapshot()).signature.payload, compact);
		await page.reload();
		await open();
		assert.equal(await editor.inputValue(), initial);
		await panel.getByText('Verified', { exact: true }).waitFor();
		assert.deepEqual(errors, []);
		console.log('Template edits, reset, mapped totals, signing, invalidation and reload passed.');
	} finally {
		await browser.close();
	}
})().catch(error => {
	console.error(error);
	process.exitCode = 1;
});

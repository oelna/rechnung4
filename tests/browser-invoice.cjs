const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {chromium} = require('playwright');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1250,height:940}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(process.env.STUDIO_URL||'http://127.0.0.1:4173/');
    await page.click('#invoice-open');
    const party=(name,key)=>page.locator('#invoice-fields').getByRole('group',{name}).locator('[data-key='+key+']');
    const seller=key=>party('Seller',key);
    const buyer=key=>party('Buyer',key);
    const dot=key=>seller(key).locator('..').locator('.dot');
    assert.equal(await dot('vatId').isVisible(),true);
    assert.equal(await dot('identifier').isVisible(),false);
    await seller('vatId').fill('');
    assert.match(await dot('identifier').getAttribute('class'),/missing/);
    await seller('identifier').fill('SUP-7');
    await seller('taxId').fill('123/456/78901');
    assert.equal(await dot('vatId').isVisible(),false);
    assert.match(await dot('identifier').getAttribute('class'),/filled/);
    await seller('endpointScheme').selectOption('0088');
    await seller('endpoint').fill('4000001000005');
    await buyer('endpointScheme').selectOption('0204');
    await buyer('endpoint').fill('04011000-12350-85');
    if(process.env.UI_PREVIEW)await page.screenshot({path:process.env.UI_PREVIEW+'-form.png'});
		assert.equal(await page.innerText('#invoice-title'), 'Invoice Data');
		assert.equal(await page.locator('#invoice-dialog #invoice-mapping, .menu #mapping-open').count(), 0);
		assert.equal(await page.locator('#invoice-open + #mapping-open + #keys-open').count(), 1);
		await page.click('#invoice-form [type=submit]');
		await page.click('#mapping-open');
		assert.equal(await page.innerText('#mapping-title'), 'XRechnung Settings');
    await page.locator('#mapping-dialog').waitFor();
    assert.match(await page.innerText('[data-hint=subtotal]'),/420,00/);
    assert.match(await page.innerText('[data-hint=vat]'),/79,80/);
    await page.click('#mapping-form [type=submit]');
		await page.click('#invoice-open');
		assert.equal(await seller('identifier').inputValue(), 'SUP-7');
		await page.click('#invoice-dialog [data-close]');
    await page.reload();
		await page.evaluate(() => {
			window.print = () => {
				window.printCalled = !document.querySelector('.menu').open;
			};
		});
		await page.click('.menu summary');
		await page.getByRole('button', { name: 'Print', exact: true }).click();
		assert.equal(await page.evaluate(() => window.printCalled), true);
    await page.click('.menu summary');
    const download=page.waitForEvent('download');
    await page.click('#export-xml');
    const xml=await readFile(await (await download).path(),'utf8');
    assert.match(xml,/<cac:PartyIdentification><cbc:ID>SUP-7</);
    assert.match(xml,/schemeID="0204">04011000-12350-85/);
    assert.match(xml,/schemeID="0088">4000001000005/);
    const addText=async()=>{
      await page.click('#add-text');
      await page.fill('#frame-text-entry','{{seller.identifier}} · {{pages.current}} of {{pages.total}}');
    };
    await addText();
    await page.click('#add-page');
    await addText();
    await page.getByText('SUP-7 · 1 of 2',{exact:true}).waitFor();
    await page.getByText('SUP-7 · 2 of 2',{exact:true}).waitFor();
    await page.click('#add-table');
    const cell=page.locator('.selected td').first();
    await cell.click();
    await page.fill('#cell-entry','Page {{pages.current}} / {{pages.total}}');
    await page.press('#cell-entry','Enter');
    assert.equal(await cell.innerText(),'Page 2 / 2');
    assert.equal(await cell.evaluate(td=>getComputedStyle(td).verticalAlign),'top');
    assert.deepEqual(errors,[]);
    console.log('Invoice field indicators, mappings, seller ID, address schemes, page shortcodes and table alignment passed.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});

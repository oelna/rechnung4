const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {chromium} = require('playwright');

(async()=>{
	const { createProject, makeTable, tableFrames } = await import('../src/model.js');
	const { compileFormula } = await import('../src/formulas.js');
  const project=createProject(true);
  project.pages[0].frames.push(
    makeTable('Other work',20,30,100,30,['Name','Amount'],[['Research',30],['Layout',70]]),
    makeTable('Summary',20,60,100,30,['Sum'],[[100],[7],[107]])
  );
	const tables = tableFrames(project);
	const summary = tables.at(-1);
	const amount = summary.columns[0].id;
	summary.rows[1].cells[amount] = {
		value: '',
		formula: compileFormula('=ROUND(A1 * {{vatRate}}%, 2)', tables, summary.id)
	};
	summary.rows[2].cells[amount] = {
		value: '',
		formula: compileFormula('=A1 + A2', tables, summary.id)
	};
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
		args: ['--no-sandbox']
	});
  try {
    const page=await browser.newPage({viewport:{width:1250,height:940}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(project=>{
      const key='invoice-studio:projects:v1';
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify([project]));
    },project);
    await page.goto(process.env.STUDIO_URL||'http://127.0.0.1:4173/');
		const open = () => page.click('#mapping-open');
    const field=key=>page.locator('#mapping-form input[name="'+key+'"]');
    const apply=()=>page.getByRole('button',{name:'Apply mapping'}).click();
    await open();
    assert.equal(await field('amount').inputValue(),'Items!C1:C6');
    assert.match(await page.innerText('[data-hint=total]'),/499,80/);
    assert.match(await page.innerText('[data-hint=hourlyRate]'),/60,00/);
    if(process.env.MAPPING_SCREEN)await page.screenshot({path:process.env.MAPPING_SCREEN});
    await field('description').fill("'Other work'!A1:A2");
    await apply();
    assert.match(await page.innerText('.mapping-error'),/same number/);
    await field('amount').fill("='Other work'!B1:B2");
    await field('duration').fill('');
    await field('taxColumn').fill('7');
    await field('subtotal').fill('Summary!A1');
    await field('vat').fill('Summary!A2');
    assert.match(await page.innerText('.mapping-error'),/Check the total/);
    await field('total').fill('Summary!A3');
		assert.match(await page.innerText('[data-hint=vat]'), /7,00/);
		await field('taxColumn').fill('19%');
		assert.match(await page.innerText('[data-hint=total]'), /119,00/);
		await field('taxColumn').fill('7%');
		assert.match(await page.innerText('[data-hint=total]'), /107,00/);
    assert.match(await page.innerText('#mapping-groups legend'),/2 items/);
    await apply();
    await page.reload();
		await page.click('#add-text');
		await page.fill('#frame-text-entry', 'VAT {{vatRate}}% · Group 1 {{vatRate1}}%');
		assert.equal(await page.innerText('.selected .frame-text'), 'VAT 7% · Group 1 7%');
		assert.equal(await page.locator('table[aria-label="Summary"] td').last().innerText(), '107');
    await page.click('summary');
    const download=page.waitForEvent('download');
    await page.click('#export-xml');
    const xml=await readFile(await (await download).path(),'utf8');
    assert.match(xml,/Research/);
    assert.match(xml,/<cbc:PayableAmount currencyID="EUR">107.00</);
    await page.click('#keys-open');
    const panel=page.locator('#key-dialog');
    const button=name=>panel.getByRole('button',{name,exact:true});
    await button('Generate new key').click();
    await button('Sign invoice').click();
    const payload=JSON.parse(await panel.getByLabel('Signed payload',{exact:true}).inputValue());
    assert.equal(payload[7][0][0],'Research');
    assert.deepEqual(payload[8],['100','7','107','107']);
		assert.equal(await button('XRechnung Settings').count(), 0);
    await button('Close').click();
    await open();
    assert.equal(await field('total').inputValue(),'Summary!A3');
    await field('total').fill('');
    await field('vat').fill('');
    await field('taxColumn').fill('19');
    await apply();
		assert.equal(await page.innerText('.selected .frame-text'), 'VAT 19% · Group 1 19%');
    await page.click('#keys-open');
    await panel.getByText('Invoice signature',{exact:true}).click();
    await panel.getByText(/needs verification or re-signing/).waitFor();
    assert.deepEqual(errors,[]);
    console.log('Custom mapping, validation, persistence, XML, signing and signature invalidation passed.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});

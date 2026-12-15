const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:840}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(process.env.STUDIO_URL||'http://127.0.0.1:4173/');
    await page.click('#add-page');
    await page.locator('#viewport').evaluate(v=>v.scrollTop=0);
    const mapping=page.locator('#mapping-dialog');
    const invoice=page.locator('#invoice-dialog');
    const toggle=dialog=>dialog.locator('.dialog-toggle');
    const drag=async(dialog,dx,dy)=>{
      const rect=await dialog.locator('header h2').boundingBox();
      const x=rect.x+20,y=rect.y+rect.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+dx,y+dy,{steps:10});
      await page.mouse.up();
    };
    await page.click('#invoice-open');
    const number=invoice.locator('[data-key=number]');
    await number.fill('Draft 77');
    const body=invoice.locator('form');
    await body.evaluate(d=>d.scrollTop=310);
    const scroll=await body.evaluate(d=>d.scrollTop);
    assert.ok(scroll>100);
    await toggle(invoice).click();
    assert.ok((await invoice.boundingBox()).height<60);
    await toggle(invoice).click();
    assert.equal(await body.evaluate(d=>d.scrollTop),scroll);
		assert.equal(await number.inputValue(), 'Draft 77');
		await invoice.locator('[type=submit]').click();
		await page.click('#mapping-open');
    const field=mapping.locator('input[name=taxColumn]');
    await field.fill('19');
    const start=await mapping.boundingBox();
    await drag(mapping,145,30);
    const moved=await mapping.boundingBox();
    assert.ok(Math.abs(moved.x-start.x-145)<2);
    assert.ok(Math.abs(moved.y-start.y-30)<2);
		await mapping.getByRole('button', { name: 'Collapse XRechnung Settings' }).click();
    const bar=await mapping.boundingBox();
    assert.ok(bar.height<60 && bar.width<360);
		assert.equal(await invoice.isVisible(), false);
    assert.equal(await field.isVisible(),false);
    assert.equal(await toggle(mapping).getAttribute('aria-expanded'),'false');
		// Let Chrome paint the collapsed dialog before scrolling its backdrop.
		await page.evaluate(() => new Promise(resolve => {
			requestAnimationFrame(() => requestAnimationFrame(resolve));
		}));
		await page.mouse.move(600, 450);
    await page.mouse.wheel(0,320);
    await page.waitForFunction(()=>document.querySelector('#viewport').scrollTop>100);
    await drag(mapping,400,550);
    const small=await mapping.boundingBox();
    assert.ok(small.x>moved.x+100 && small.y>moved.y+300);
    if(process.env.DIALOG_SCREEN)await page.screenshot({path:process.env.DIALOG_SCREEN});
    await mapping.locator('header h2').dblclick();
    await field.waitFor();
    assert.equal(await field.inputValue(),'19');
    const restored=await mapping.boundingBox();
    assert.ok(restored.x+restored.width<=1281 && restored.y+restored.height<=841);
    await page.setViewportSize({width:840,height:600});
    await page.waitForFunction(()=>{
      const r=document.querySelector('#mapping-dialog').getBoundingClientRect();
      return r.right<=841 && r.bottom<=601;
    });
    await toggle(mapping).focus();
    await page.keyboard.press('Alt+ArrowLeft');
    await page.keyboard.press('Enter');
    assert.equal(await field.isVisible(),false);
    await page.keyboard.press('Space');
    await mapping.getByRole('button',{name:'Apply mapping'}).click();
		await page.click('#invoice-open');
		assert.equal(await number.inputValue(), 'Draft 77');
		await invoice.locator('[data-close]').click();
    await page.click('#mapping-open');
    await field.waitFor();
    assert.equal(await mapping.evaluate(d=>d.classList.contains('positioned')),false);
    await toggle(mapping).click();
    await page.keyboard.press('Escape');
    await mapping.waitFor({state:'hidden'});
    for(const [selector,opener] of [['#library','#library-open'],['#key-dialog','#keys-open']]){
      await page.click(opener);
      const dialog=page.locator(selector);
      await toggle(dialog).click();
      assert.ok((await dialog.boundingBox()).height<60);
      await dialog.locator('[data-close]').click();
      await page.click(opener);
      assert.equal(await toggle(dialog).getAttribute('aria-expanded'),'true');
      await dialog.locator('[data-close]').click();
    }
    // A missing buyer reference opens the export validation dialog.
    await page.click('#invoice-open');
    await invoice.locator('[data-key=buyerReference]').fill('');
    await invoice.locator('[type=submit]').click();
    await page.click('.menu summary');
    await page.click('#export-xml');
    const validation=page.locator('#export-dialog');
    await toggle(validation).click();
    assert.equal(await validation.locator('#export-result').isVisible(),false);
    await toggle(validation).click();
		await validation.getByRole('button', { name: 'Open Invoice Data' }).click();
    await invoice.waitFor();
    await invoice.locator('[data-close]').click();
    assert.deepEqual(errors,[]);
		console.log('Dialog dragging, collapse, scrolling, draft retention and viewport bounds passed.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});

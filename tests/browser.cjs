const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
    page.setDefaultTimeout(10000);
    const legacy=JSON.parse(await fs.readFile(require('node:path').join(__dirname,'fixtures/legacy-project.json'),'utf8'));
    await page.addInitScript(project=>{
      if(!localStorage.getItem('invoice-studio:projects:v1'))localStorage.setItem('invoice-studio:projects:v1',JSON.stringify([project]));
    },legacy);
    if(process.env.STUDIO_NO_RANDOM_UUID==='1'){
      await page.addInitScript(()=>Object.defineProperty(crypto,'randomUUID',{configurable:true,value:undefined}));
    }
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
    await page.getByText('Visual identity and layout',{exact:true}).waitFor();
    if(process.env.STUDIO_NO_RANDOM_UUID==='1')assert.equal(await page.evaluate(()=>typeof crypto.randomUUID),'undefined');
    const table = page.locator('table[aria-label=Items]');
    const data = table.locator('tbody tr');
    assert.match(await page.locator('#artboards').innerText(),/952.00/);
    const save = async name => {
      const [d] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name,exact:true}).click()]);
      const path=await d.path();
      return fs.readFile(path,'utf8');
    };
    await page.locator('summary').click();
    assert.match(await save('XRechnung XML'),/<cbc:PayableAmount currencyID="EUR">952.00</);
    assert.equal(await page.locator('.topbar .docbar').count(),1);
    assert.equal(await page.locator('.topbar .controlbar').count(),1);
    assert.equal(await page.locator('.brand,.wordmark').count(),0);
    for(const width of [1440,980,800]){
      await page.setViewportSize({width,height:1000});
      const topbar=await page.locator('.topbar').boundingBox(),canvas=await page.locator('#viewport').boundingBox();
      assert.equal(canvas.y,topbar.y+topbar.height);
      assert.ok(await page.locator('.topbar').evaluate(n=>n.scrollWidth<=n.clientWidth));
    }
    await page.setViewportSize({width:1440,height:1000});
    const heading=table.locator('thead th').first();
    await heading.click();
    assert.equal(await page.getByLabel('Column heading',{exact:true}).inputValue(),'Description');
    await page.getByLabel('Column heading',{exact:true}).fill('Services & design');
    await page.getByLabel('Column heading',{exact:true}).press('Enter');
    assert.equal(await heading.innerText(),'Services & design');
    await heading.focus();await heading.press('Enter');
    assert.equal(await page.getByLabel('Column heading',{exact:true}).evaluate(n=>n===document.activeElement),true);
    await page.getByLabel('Font preset',{exact:true}).selectOption('Georgia, serif');
    assert.equal(await heading.evaluate(n=>getComputedStyle(n).fontFamily),'Georgia, serif');
    await data.nth(0).locator('td').first().click();
    await page.getByLabel('Divider on bottom',{exact:true}).uncheck();
    await page.getByLabel('Divider on top',{exact:true}).check();
    await page.getByLabel('Line width · pt',{exact:true}).fill('3');
    await page.getByLabel('Line width · pt',{exact:true}).press('Tab');
    const borderStyles=()=>data.nth(0).locator('td').first().evaluate(n=>{
      const style=getComputedStyle(n);return [style.borderTopWidth,style.borderBottomStyle];
    });
    assert.deepEqual(await borderStyles(),['4px','none']);
    assert.equal(await data.nth(1).locator('td').first().evaluate(n=>getComputedStyle(n).borderTopStyle),'none');
    await page.emulateMedia({media:'print'});
    assert.deepEqual(await borderStyles(),['4px','none']);
    await page.emulateMedia({media:'screen'});
    await data.nth(0).locator('td').nth(4).click();
    await page.getByLabel('Cell E1').fill('=B1*C1');
    await page.getByLabel('Cell E1').press('Enter');
    assert.equal((await data.nth(0).locator('td').nth(4).innerText()).trim(),'620');
    await page.getByRole('button',{name:'Insert column before',exact:true}).click();
    assert.equal((await data.nth(0).locator('td').nth(5).innerText()).trim(),'620');
    await page.getByRole('button',{name:'Add table frame',exact:true}).click();
    await page.getByLabel('Name',{exact:true}).fill('Cross check');
    await page.getByLabel('Name',{exact:true}).press('Tab');
    const other=page.locator('table[aria-label="Cross check"] tbody td').first();
    await other.click();
    await page.getByLabel('Cell A1').fill('=Items!F1*90%');
    await page.getByLabel('Cell A1').press('Enter');
    assert.equal((await other.innerText()).trim(),'558');
    await page.getByRole('button',{name:'Add Girocode frame',exact:true}).click();
    await page.getByAltText('SEPA bank transfer QR code').waitFor();
    await page.getByRole('button',{name:'Add signature frame',exact:true}).click();
    await page.getByRole('button',{name:'Signing keys',exact:true}).filter({visible:true}).click();
    await page.getByRole('button',{name:'Generate new key'}).click();
    await page.getByText('A key is unlocked in this tab. It is not stored in your project.').waitFor();
    await page.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).click();
    await page.getByRole('button',{name:'Sign invoice',exact:true}).click();
    await page.locator('.signature').getByText(/Ed25519/).waitFor();
    await data.nth(0).locator('td').nth(2).click();
    await page.getByLabel('Cell C1').fill('621');
    await page.getByLabel('Cell C1').press('Enter');
    await page.getByText('Signature needs verification or re-signing.').waitFor();
    await page.getByRole('button',{name:'Add text frame',exact:true}).click();
    await page.getByLabel('Content',{exact:true}).fill('Print smoke test');
    await page.getByLabel('Font family',{exact:true}).fill('"Menlo", monospace');
    await page.getByLabel('Font family',{exact:true}).press('Tab');
    assert.match(await page.locator('.frame.selected .frame-text').evaluate(n=>getComputedStyle(n).fontFamily),/Menlo/);
    assert.equal(await heading.evaluate(n=>getComputedStyle(n).fontFamily),'Georgia, serif');
    const frame=page.locator('.frame.selected');
    const start=await frame.evaluate(n=>parseFloat(n.style.left));
    const grip=await frame.locator('.move').boundingBox();
    await page.mouse.move(grip.x+8,grip.y+7);await page.mouse.down();await page.mouse.move(grip.x+37,grip.y+24,{steps:6});await page.mouse.up();
    assert.ok(await frame.evaluate(n=>parseFloat(n.style.left))>start);
    const startWidth=await frame.evaluate(n=>parseFloat(n.style.width));
    const resize=await frame.locator('.grip').boundingBox();
    await page.mouse.move(resize.x+4,resize.y+4);await page.mouse.down();await page.mouse.move(resize.x+27,resize.y+25,{steps:6});await page.mouse.up();
    assert.ok(await frame.evaluate(n=>parseFloat(n.style.width))>startWidth);
    await page.reload();await page.getByText('Print smoke test',{exact:true}).waitFor();
    await page.locator('summary').click();
    const json=await save('Native project JSON');
    assert.equal(JSON.parse(json).version,1);assert.ok(!json.includes('ciphertext'));
    const savedFrames=JSON.parse(json).pages[0].frames,savedTable=savedFrames.find(f=>f.name==='Items');
    assert.equal(savedTable.columns[0].label,'Services & design');
    assert.equal(savedTable.style.fontFamily,'Georgia, serif');
    assert.deepEqual(savedTable.rows[0].divider,{top:true,bottom:false,width:3});
    assert.equal(savedFrames.find(f=>f.text==='Print smoke test').style.fontFamily,'"Menlo", monospace');
    assert.deepEqual(await borderStyles(),['4px','none']);
    await page.getByRole('button',{name:'Add page'}).click();
    await page.getByLabel('Preset').selectOption('A5');
    await page.pdf({path:'/tmp/invoice-studio-smoke.pdf',preferCSSPageSize:true,printBackground:true});
    await page.getByRole('button',{name:'Projects',exact:true}).click();
    const [chooser]=await Promise.all([
      page.waitForEvent('filechooser'),page.getByRole('button',{name:'Import JSON',exact:true}).click()
    ]);
    await chooser.setFiles({name:'edited.json',mimeType:'application/json',buffer:Buffer.from(json)});
    await page.waitForFunction(()=>document.querySelector('#project-name').value.includes('imported copy'));
    assert.match(await page.getByLabel('Project name',{exact:true}).inputValue(),/imported copy/);
    const demo=await browser.newPage({viewport:{width:1440,height:1000}});
    await demo.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
    await demo.getByText('Konzept Saison 2022/23',{exact:true}).waitFor();
    await demo.screenshot({path:'/tmp/invoice-studio-desktop.png'});
    assert.deepEqual(errors,[]);
    assert.equal(await heading.innerText(),'Services & design');
    assert.deepEqual(await borderStyles(),['4px','none']);
    console.log('Browser smoke: editable headers, frame fonts, row dividers, compact toolbar, XML/JSON exports, stable formulas, Girocode, signing/invalidation, drag/resize, persistence, mixed-size print, import.');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exit(1);});

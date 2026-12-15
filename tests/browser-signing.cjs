const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // Keep the disposable key inside the test tab, away from the system clipboard.
    await page.addInitScript(() => Object.defineProperty(navigator,'clipboard',{value:{
      writeText:async text=>{window.testClipboard=text;}
    }}));
    await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
    const panel=page.locator('#key-dialog');
    const signing=page.getByRole('button',{name:'Signing',exact:true});
		assert.ok(await signing.evaluate(button =>
			button.previousElementSibling.id === 'mapping-open' && !button.closest('details')
		));
    const open=async()=>{await signing.click();await panel.waitFor();};
    const button=name=>panel.getByRole('button',{name,exact:true});
    const publicKey=panel.getByLabel('Public key',{exact:true});
    const secret=panel.getByLabel('Private key',{exact:true});
    const reveal=panel.getByLabel('Show private key');
    const pasted=panel.locator('#key-paste');
    const waitKey=()=>page.waitForFunction(()=>document.querySelector('[aria-label="Public key"]')?.value?.length===43);
    const expand=async name=>{
      const summary=panel.getByText(name,{exact:true});
      if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
    };
    const replace=async (action,accept)=>{
      await expand('Import or generate a key');
      const warning=page.waitForEvent('dialog');
      const click=button(action).click();
      const dialog=await warning;
      assert.match(dialog.message(),/Replace the unlocked key/);
      if(accept)await dialog.accept();else await dialog.dismiss();
      await click;
    };
    await page.getByRole('button',{name:'Add text frame'}).click();
    const text=page.locator('#frame-text-entry');
    const rendered=page.locator('.selected .frame-text');
    await text.fill('Stamp {{signature.algo}}|{{signature.publicKey}}|{{signature.value}}|{{signature.privateKey}}');
    assert.equal(await rendered.textContent(),'Stamp |||');
    await open();
    await button('Generate new key').click();
    await waitKey();
    assert.equal(await secret.count(),0);
    const first=await publicKey.inputValue();
    await button('Copy public key').click();
    assert.equal(await page.evaluate(()=>window.testClipboard),first);
    await expand('Export current key');
    await reveal.check();
    await button('Copy private key').click();
    assert.ok(await page.evaluate(()=>window.testClipboard.startsWith('-----BEGIN PRIVATE KEY-----')));
    await reveal.uncheck();
    assert.equal(await secret.count(),0);
    await replace('Generate new key',true);
    await waitKey();
    const second=await publicKey.inputValue();
    assert.notEqual(first,second);
    await expand('Import or generate a key');
    await pasted.fill('invalid');
    await button('Use pasted key').click();
    await panel.getByRole('status').filter({hasText:'PKCS#8'}).waitFor();
    assert.equal(await publicKey.inputValue(),second);
    for(const accept of [false,true]){
      await pasted.evaluate(input=>{input.value=window.testClipboard;});
      await replace('Use pasted key',accept);
      await waitKey();
      assert.equal(await publicKey.inputValue(),accept?first:second);
      assert.equal(await pasted.inputValue(),'');
    }
    await button('Sign invoice').click();
    await panel.getByText('Verified against the current invoice data.').waitFor();
    const stamp=await rendered.textContent();
    assert.ok(stamp.startsWith('Stamp Ed25519|'+first+'|'));
    assert.match(stamp,/\|[a-zA-Z0-9_-]{86}\|$/);
    await replace('Generate new key',true);
    await waitKey();
    assert.equal(await rendered.textContent(),stamp);
    assert.equal(await panel.getByLabel('Invoice public key',{exact:true}).inputValue(),first);
    assert.equal(await panel.getByLabel('Signature value',{exact:true}).inputValue(),stamp.split('|')[2]);
    await expand('Export current key');
    await reveal.check();
    await secret.waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.querySelector('#key-panel').childElementCount);
    assert.equal(await secret.count(),0);
    await open();
    await expand('Export current key');
    assert.equal(await reveal.isChecked(),false);
    await button('Lock key').click();
    await button('Close').click();
    assert.equal(await rendered.textContent(),stamp);
    assert.ok(await page.evaluate(()=>{
      const body=window.testClipboard.split('\n')[1];
      return !JSON.stringify(localStorage).includes(body);
    }));
    await page.reload();
    await page.waitForFunction(stamp=>document.querySelector('#artboards')?.textContent.includes(stamp),stamp);
    const tableCell=page.locator('table[aria-label="Rates"] tbody td').nth(1);
    await tableCell.click();
    await page.locator('#cell-entry').fill('={{signature.algo}}');
    await page.locator('#cell-entry').press('Enter');
    await page.waitForFunction(()=>document.querySelector('table[aria-label="Rates"] tbody tr').cells[1].textContent==='Ed25519');
    await page.locator('#add-qr').click();
    await page.locator('#qr-reference').fill('Signed {{signature.publicKey}}');
    await page.locator('#qr-reference').blur();
    assert.equal(await page.locator('#qr-reference-preview').innerText(),'Signed '+first);
    const rate=page.locator('table[aria-label="Rates"] tbody td').nth(2);
    await rate.click();
    await page.locator('#cell-entry').fill('85');
    await page.locator('#cell-entry').press('Enter');
    await page.getByText('Stamp |||',{exact:true}).waitFor();
    assert.equal((await tableCell.textContent()).trim(),'');
    assert.deepEqual(errors,[]);
    console.log('Signing: copy and paste, replacement safeguards, locking, verification and shortcode invalidation.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});

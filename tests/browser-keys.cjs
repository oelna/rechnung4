const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1250,height:940}});
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(process.env.STUDIO_URL||'http://127.0.0.1:4173/');
    const panel=page.locator('#key-dialog');
    const button=name=>panel.getByRole('button',{name,exact:true});
    const field=name=>panel.getByLabel(name,{exact:true});
    const storedCount=()=>page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('invoice-studio:signing-key:')).length);
    const pass='Test only 123456';
    const save=async(note,password)=>{
      await button('Generate new key').click();
      const publicKey=await field('Public key').inputValue();
      await field('Show private key').check();
      const privatePart=(await field('Private key').inputValue()).split('\n')[1];
      await field('Show private key').uncheck();
      await panel.locator('summary').click();
      await field('Key note').fill(note);
      await field('New key password').fill(password);
      await field('Confirm key password').fill(password);
      await button('Save in browser').click();
      await panel.getByRole('status').filter({hasText:note}).waitFor();
      assert.ok(await page.evaluate(([secret,password])=>{
        const text=JSON.stringify(localStorage);
        return !text.includes(secret)&&!text.includes(password)&&!text.includes('BEGIN PRIVATE KEY')&&
          !localStorage.getItem('invoice-studio:projects:v1').includes('ciphertext');
      },[privatePart,password]));
      await button('Lock key').click();
      return publicKey;
    };
    await page.fill('#project-name','Test invoice');
    await page.click('#keys-open');
    assert.equal(await storedCount(),0);
    const first=await save('Client A',pass);
    const second=await save('Client B',pass+'B');
    assert.notEqual(first,second);
    await page.reload();
    await page.click('#keys-open');
    assert.equal(await field('Public key').count(),0);
    assert.equal(await storedCount(),2);
    await field('Saved key').selectOption(first);
    await field('Saved key password').fill('incorrect password');
    await button('Unlock saved key').click();
    await panel.getByRole('status').filter({hasText:'Could not unlock'}).waitFor();
    assert.equal(await field('Public key').count(),0);
    await field('Saved key password').fill(pass);
    await button('Unlock saved key').click();
    assert.equal(await field('Public key').inputValue(),first);
    await panel.getByRole('status').filter({hasText:'Client A'}).waitFor();
    if(process.env.UI_PREVIEW)await page.screenshot({path:process.env.UI_PREVIEW+'-keys.png'});
    await button('Sign invoice').click();
    assert.equal(await field('Invoice public key').inputValue(),first);
    await button('Lock key').click();
    await field('Saved key').selectOption(second);
    const downloaded=page.waitForEvent('download');
    await button('Download backup').click();
    const backupPath=await (await downloaded).path();
    for(const accept of [false,true]){
      page.once('dialog',dialog=>accept?dialog.accept():dialog.dismiss());
      await button('Delete saved key').click();
      assert.equal(await storedCount(),accept?1:2);
    }
    await panel.locator('#key-password').fill(pass+'B');
    const chooser=page.waitForEvent('filechooser');
    await button('Unlock backup').click();
    await (await chooser).setFiles(backupPath);
    assert.equal(await field('Public key').inputValue(),second);
    assert.equal(await storedCount(),1);
    assert.deepEqual(errors,[]);
    console.log('Optional browser keys, separate passwords, reload, unlocking, signing, deletion and storage isolation passed.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});

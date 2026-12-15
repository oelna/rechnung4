const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright');
const { gunzipSync, gzipSync } = require('node:zlib');
const { generateKeyPairSync, sign } = require('node:crypto');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4173/');
    await page.click('#add-signature');
    const include = page.getByLabel('Include signed data for verification');
    assert.equal(await include.isChecked(),true);
    await page.getByRole('button',{name:'Signing keys',exact:true}).click();
    const dialog = page.locator('#key-dialog');
    await dialog.getByRole('button',{name:'Generate new key'}).click();
    await dialog.getByRole('button',{name:'Sign invoice'}).click();
    const proof = await dialog.getByLabel('Verification block',{exact:true}).inputValue();
    const payload = await dialog.getByLabel('Signed payload',{exact:true}).inputValue();
    const [,algorithm,key,signature,compressed,end] = proof.split('.');
    assert.equal(algorithm,'Ed25519');
    assert.equal(end,'');
    assert.equal(gunzipSync(Buffer.from(compressed,'base64url')).toString(),payload);
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    await include.uncheck();
    await page.locator('.signature').getByText(/Public key/).waitFor();
    await include.check();
    await page.reload();
    await page.locator('.signature').getByText(/^IS1\./).waitFor();
    assert.equal(await page.locator('.signature').textContent(),proof);
    const pdf = await page.pdf({path:process.env.PROOF_PDF,preferCSSPageSize:true,printBackground:true});
    const extracted = execFileSync('pdftotext',['-','-'],{input:pdf,encoding:'utf8'});
    assert.ok(extracted.replace(/\s/g,'').includes(proof),'The complete proof must survive copying the printed page');
    await page.click('#add-text');
    const text = page.locator('#frame-text-entry');
    await text.fill('{{signature.payload}}|{{signature.payloadCompressed}}|{{signature.proof}}');
    assert.equal(await page.locator('.selected .frame-text').textContent(),[payload,compressed,proof].join('|'));
    const height = page.getByLabel('Height · mm',{exact:true});
    await height.fill('0');
    await height.blur();
    assert.equal(await height.inputValue(),'1');
    await text.fill('{{signature.proof}}');
    const warning = page.waitForEvent('dialog');
    const printing = page.click('#print');
    const message = await warning;
    await message.dismiss();
    await printing;
    assert.match(message.message(),/clipped verification block/);

    await page.context().setOffline(true);
    await page.goto(pathToFileURL(resolve(__dirname,'../verify.html')).href);
    const verify = async (block, trusted, expected) => {
      await page.fill('#proof',block);
      await page.fill('#trusted',trusted);
      await page.click('button');
      await page.locator('#status').filter({hasText:expected}).waitFor();
    };
    await verify(extracted,'','Sender identity is unconfirmed');
    assert.equal(await page.textContent('pre'),payload);
		assert.equal(payload, 'INV-2026-001\n2026-12-06\nStudio Linden\nNordlicht Design\n499.80 EUR');
		assert.equal(await page.isVisible('pre'), true);
    await verify(extracted,key,'matches your trusted key');
    await verify(extracted,'A'.repeat(43),'Key mismatch');
    await verify(proof.replace(signature,(signature[0]==='A'?'B':'A')+signature.slice(1)),key,'Invalid signature');
    assert.equal(await page.isVisible('section'),false);
    await verify(proof.slice(0,-1),key,'Copy one complete');
    await verify(proof+proof,key,'Copy one complete');
    await verify(proof.replace(compressed,gzipSync(payload+' ').toString('base64url')),key,'Invalid signature');

		// Invoices issued with the previous detailed format still show their summary.
		const { createProject } = await import('../src/model.js');
		const { resolvePayload } = await import('../src/payload.js');
		const { generateSigningKey, signPayload, printableSignature } = await import('../src/signing.js');
		const legacy = createProject(true);
		legacy.signingTemplate = { text: '{{invoicePayload}}' };
		const record = await signPayload(resolvePayload(legacy), await generateSigningKey());
		const detailed = await printableSignature(record);
		await verify(detailed.proof, record.publicKey, 'matches your trusted key');
		assert.match(await page.textContent('dl'), /499.8 EUR/);
		assert.ok(proof.length < detailed.proof.length);

    // A different producer and an entirely unfamiliar signing template.
    const future = 'Köln · 新\n  42.00 EUR  \n';
    const pair = generateKeyPairSync('ed25519');
    const raw = pair.publicKey.export({format:'jwk'}).x;
    const sig = sign(null,Buffer.from(future),pair.privateKey).toString('base64url');
    await verify(['IS1','Ed25519',raw,sig,gzipSync(future).toString('base64url'),''].join('.'),raw,'matches your trusted key');
    assert.equal(await page.textContent('pre'),future);
    assert.equal(await page.isVisible('pre'),true);
    assert.deepEqual(errors,[]);
    console.log('Verified printed PDF offline, including tamper checks and template independence.',
      Buffer.byteLength(payload),'bytes of signed data,',compressed.length,'encoded characters,',proof.length,'total characters.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exit(1);});

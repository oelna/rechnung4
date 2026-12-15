const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:960}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(process.env.STUDIO_URL||'http://127.0.0.1:4173/');
    const viewport=page.locator('#viewport');
    const measure=()=>viewport.evaluate(view=>{
      const canvas=view.getBoundingClientRect();
      const sheet=view.querySelector('.sheet').getBoundingClientRect();
      return {
        width:view.clientWidth,height:view.clientHeight,
        left:sheet.left-canvas.left,right:canvas.left+view.clientWidth-sheet.right,
        bottom:canvas.top+view.clientHeight-sheet.bottom,
        maxX:view.scrollWidth-view.clientWidth,maxY:view.scrollHeight-view.clientHeight,
        x:view.scrollLeft,y:view.scrollTop
      };
    });
    const center=async()=>{
      const v=await measure();
      assert.ok(Math.abs(v.left-v.right)<2,JSON.stringify(v));
    };
    await page.locator('.sheet').waitFor();
    await center();
    for(const zoom of ['.55','1.25','.7']){
      await page.selectOption('#zoom',zoom);
      await center();
    }
    await viewport.evaluate(v=>v.scrollTo(0,0));
    const left=await measure();
    assert.ok(left.left>=left.width/2-1,JSON.stringify(left));
    await viewport.evaluate(v=>v.scrollTo(v.scrollWidth,v.scrollHeight));
    const right=await measure();
    assert.ok(right.right>=right.width/2-1 && right.bottom>=right.height/2-1,JSON.stringify(right));
    await viewport.evaluate(v=>v.scrollTo((v.scrollWidth-v.clientWidth)*.65,120));
    const panned=await measure();
    await page.getByLabel('Grid',{exact:true}).uncheck();
    assert.deepEqual(await measure(),panned);
    await page.click('#preview');
    assert.equal((await measure()).x,panned.x);
    await page.click('#preview');
    await page.selectOption('#zoom','1');
    const zoomed=await measure();
    assert.ok(Math.abs(zoomed.x/zoomed.maxX-.65)<.005,JSON.stringify(zoomed));
    await page.click('#add-page');
    await center();
    await page.emulateMedia({media:'print'});
    const printStyles=await page.locator('#artboards').evaluate(el=>[getComputedStyle(el).padding,getComputedStyle(el).overflow]);
    assert.deepEqual(printStyles,['0px','visible']);
    await page.emulateMedia({media:'screen'});
    await center();
    // Load with a saved zoom and a previously panned document.
    await viewport.evaluate(v=>v.scrollLeft=0);
    await page.reload();
    await center();
    // Simulate an editor tab that only becomes visible after initialization.
    await page.addInitScript(()=>{
      document.addEventListener('readystatechange',()=>{
        if(document.readyState==='interactive')document.querySelector('.workbench').style.display='none';
      });
    });
    await page.reload();
    assert.equal((await measure()).width,0);
    await page.locator('.workbench').evaluate(el=>el.style.removeProperty('display'));
    await page.waitForFunction(()=>document.querySelector('#viewport').scrollLeft>0);
    await center();
    await viewport.evaluate(v=>v.scrollLeft=80);
    await page.setViewportSize({width:1100,height:840});
    assert.equal((await measure()).x,80);
    assert.deepEqual(errors,[]);
    console.log('Canvas centering, overscroll, zoom, preview, page navigation and print layout passed.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});

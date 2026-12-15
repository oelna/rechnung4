const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1250,height:940}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    // Preferences saved before margin guides were configurable have only these two values.
    await page.addInitScript(()=>{
      const key='invoice-studio:settings:v1';
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({gridSize:5,snapSize:1}));
    });
    await page.goto(process.env.STUDIO_URL||'http://127.0.0.1:4173/');
    const gear=page.locator('.statusbar').getByRole('button',{name:'Settings',exact:true});
    const panel=page.locator('#settings-dialog');
    const grid=panel.getByLabel('Grid size · mm',{exact:true});
    const snap=panel.getByLabel('Snap size · mm',{exact:true});
    const margins=['Top','Bottom','Left','Right'].map(side=>panel.getByLabel(side+' · mm',{exact:true}));
    const defaults=[45,25,20,20],custom=[0,12.5,17,22];
    const checkFields=async expected=>assert.deepEqual(await Promise.all(margins.map(m=>m.inputValue())),expected.map(String));
    const checkGuides=async expected=>{
      const guides=await page.locator('.sheet').evaluateAll(sheets=>sheets.map(sheet=>{
        const style=getComputedStyle(sheet,'::after');
        return {
          visible:style.content!=='none' && style.display!=='none',
          offsets:[style.top,style.bottom,style.left,style.right].map(value=>parseFloat(value)*25.4/96),
          colors:[style.borderTopColor,style.borderBottomColor,style.borderLeftColor,style.borderRightColor]
        };
      }));
      assert.ok(guides.length);
      for(const guide of guides){
        assert.equal(guide.visible,Boolean(expected));
        if(!expected)continue;
        expected.forEach((value,i)=>assert.ok(Math.abs(guide.offsets[i]-value)<.01,JSON.stringify(guide)));
        assert.deepEqual(guide.colors,['rgb(255, 0, 255)','rgb(255, 0, 255)','rgb(153, 51, 255)','rgb(153, 51, 255)']);
      }
    };
    const save=()=>panel.getByRole('button',{name:'Save settings'}).click();
    const gridPixels=()=>page.locator('.sheet').first().evaluate(s=>parseFloat(getComputedStyle(s,'::before').backgroundSize));
    assert.equal(await page.locator('.doc-label,.filename-icon').count(),0);
    assert.ok(Math.abs(await gridPixels()-5*96/25.4)<.01);
    await checkGuides(defaults);
    if(process.env.UI_PREVIEW)await page.screenshot({path:process.env.UI_PREVIEW+'-guides.png'});
    await gear.click();
    assert.equal(await grid.inputValue(),'5');
    assert.equal(await snap.inputValue(),'1');
    await checkFields(defaults);
    if(process.env.UI_PREVIEW)await page.screenshot({path:process.env.UI_PREVIEW+'-settings.png'});
    await grid.press('Shift+ArrowUp');
    assert.equal(await grid.inputValue(),'15');
    await grid.fill('7.5');
    await grid.press('Tab');
    assert.ok(await snap.evaluate(field=>field===document.activeElement));
    await snap.fill('0');
    await save();
    assert.ok(await panel.isVisible());
    await snap.fill('2.5');
    await margins[0].fill('-1');
    await save();
    assert.ok(await panel.isVisible());
    for(const [i,field] of margins.entries())await field.fill(String(custom[i]));
    await panel.locator('.dialog-toggle').click();
    await panel.locator('.dialog-toggle').click();
    assert.equal(await snap.inputValue(),'2.5');
    await save();
    await panel.waitFor({state:'hidden'});
    await checkGuides(custom);
    assert.ok(Math.abs(await gridPixels()-7.5*96/25.4)<.01);
    await page.reload();
    await page.click('#library-open');
    await page.click('#project-new');
    await checkGuides(custom);
    await page.uncheck('#grid');
    await checkGuides(null);
    await page.check('#grid');
    await page.click('#preview');
    await checkGuides(null);
    await page.click('#preview');
    await page.emulateMedia({media:'print'});
    await checkGuides(null);
    await page.emulateMedia({media:'screen'});
    await checkGuides(custom);
    assert.ok(Math.abs(await gridPixels()-7.5*96/25.4)<.01);
    await gear.click();
    assert.equal(await snap.inputValue(),'2.5');
    await checkFields(custom);
    await page.click('#settings-reset');
    await checkFields(defaults);
    assert.equal(await snap.inputValue(),'1');
    await panel.locator('[data-close]').click();
    await checkGuides(custom);
    await page.click('#add-text');
    const frame=page.locator('.frame.selected');
    const drag=async(selector,dx,dy)=>{
      const box=await frame.locator(selector).boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+dx,y+dy,{steps:5});
      await page.mouse.up();
    };
    const get=key=>frame.evaluate((f,key)=>parseFloat(f.style[key]),key);
		const shiftDrag = async horizontal => {
			const moving = horizontal ? 'left' : 'top';
			const fixed = horizontal ? 'top' : 'left';
			const start = await get(moving), locked = await get(fixed);
			const box = await frame.locator('.move').boundingBox();
			const x = box.x + box.width / 2, y = box.y + box.height / 2;
			const move = (along, across) => page.mouse.move(
				x + (horizontal ? along : across), y + (horizontal ? across : along)
			);
			await move(0, 0);
			await page.keyboard.down('Shift');
			await page.mouse.down();
			await move(12, 1);
			await move(20, 70);
			assert.ok(await get(moving) > start);
			assert.equal(await get(fixed), locked);
			await page.keyboard.up('Shift');
			await move(22, 75);
			assert.ok(await get(fixed) > locked);
			await page.keyboard.down('Shift');
			await move(24, 80);
			await page.mouse.up();
			await page.keyboard.up('Shift');
			assert.equal(await get(fixed), locked);
		};
		await shiftDrag(true);
		assert.equal((await get('left')) % 2.5, 0);
    await drag('.move',24,18);
    for(const key of ['left','top'])assert.equal((await get(key))%2.5,0);
    await drag('.grip',25,20);
    for(const key of ['width','height'])assert.equal((await get(key))%2.5,0);
    await page.uncheck('#snap');
    await drag('.move',3,4);
    assert.notEqual((await get('left'))%2.5,0);
		await shiftDrag(false);
    await gear.click();
    await page.click('#settings-reset');
    await save();
    await page.reload();
    await checkGuides(defaults);
    assert.ok(Math.abs(await gridPixels()-5*96/25.4)<.01);
    assert.deepEqual(errors,[]);
		console.log('Settings defaults, validation, cancellation, persistence, grid, margin guides, frame snapping and Shift-drag passed.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});

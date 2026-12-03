import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const require=createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1201-1055-0_26.1201.1055.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'});
  const art = await page.evaluate(async () => {
    const {ALLY_ROLES,createHeroFrames,createAllyFrames,createBossFrames}=await import('/src/utils/PixelArtGenerator.ts');
    const sheet=document.createElement('canvas');
    sheet.width=1040;
    sheet.height=518;
    const context=sheet.getContext('2d');
    context.fillStyle='#12111c';
    context.fillRect(0,0,sheet.width,sheet.height);
    context.imageSmoothingEnabled=false;
    const heroes=['traveler','fighter','frontier','medic'].map(createHeroFrames);
    const allies=ALLY_ROLES.map(createAllyFrames);
    const labels=['迷雾学者','荒野武道家','森林德鲁伊','战地神官','剑士','猎人','学者','舞娘','混沌教条巨兽'];
    const boss=createBossFrames();
    const rows=[
      heroes.map(({idle,walk})=>[idle,walk]),
      [...allies.map(({battle,fallen})=>[battle,fallen]),[boss.idle,boss.flash]],
    ];
    const paletteCounts=[];
    for (const [row,pairs] of rows.entries()) for (const [col,pair] of pairs.entries()) {
      const x=30+col*200, y=27+row*248;
      context.fillStyle='#262438';
      context.fillRect(x,y,184,204);
      context.fillStyle='#e9d7b4';
      context.font='16px sans-serif';
      context.fillText(labels[row*4+col],x+13,y+184);
      for (const [index,texture] of pair.entries()) {
        const rgba=texture.image.getContext('2d').getImageData(0,0,32,32).data;
        const colors=new Set();
        for(let i=0;i<rgba.length;i+=4) if(rgba[i+3]) colors.add(rgba.slice(i,i+3).join(','));
        if (texture !== boss.flash) {
          if (!colors.has('23,16,32')) throw new Error(`Outline missing from ${texture.name}`);
          paletteCounts.push(colors.size);
        }
        context.drawImage(texture.image,x+12+index*80,y+44,80,80);
        texture.dispose();
      }
    }
    for (const hero of heroes) for (const texture of hero.attack) texture.dispose();
    for (const ally of allies) ally.walk.dispose();
    return { data: sheet.toDataURL(), paletteCounts };
  });
  assert.ok(art.paletteCounts.every(count=>count>=12));
  await writeFile('output/playwright/hero-sprites.png', Buffer.from(art.data.split(',')[1], 'base64'));
  await page.getByRole('button',{name:'开始旅程'}).click();await page.waitForTimeout(3300);
  await page.evaluate(async()=>{
    const {Game}=await import('/src/core/Game.ts');
    const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:30';document.body.append(host);
    const game=new Game(host);await game.init();await game.start();await game.advanceChapter(2);
    for(let i=0;i<15;i++) game.chapter.sendSoul(game.scene.player.position);
    for(let i=0;i<150;i++) {
      game.chapter.update(1/60);
      game.scene.player.update(1/60,i/60);
      game.scene.update(1/60);
    }
    game.scene.render();window.visualQa={game,host};
  });
  await page.screenshot({path:'output/playwright/tree-canopy.png'});
  await page.evaluate(async()=>{
    window.visualQa.game.dispose();
    window.visualQa.host.remove();
    const {EnemyField}=await import('/src/systems/EnemyField.ts');
    const {GameScene}=await import('/src/scene/GameScene.ts');
    const {EquipmentSystem}=await import('/src/core/EquipmentSystem.ts');
    const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:30';document.body.append(host);
    const scene=new GameScene(host),equipment=new EquipmentSystem(scene);
    scene.setTheme('frontier');
    equipment.unlock(1);
    const field=new EnemyField(scene,equipment);
    scene.player.position.set(0,0,0);
    field.spawn('guard',2,0,0);
    field.punch({x:1,y:0});
    field.update(1/60,()=>scene.player.position,0,()=>{},()=>{});
    scene.player.update(1/60,0);
    scene.update(1/60);
    for(let frame=1;frame<3;frame++){
      field.update(1/60,()=>scene.player.position,0,()=>{},()=>{});
      scene.player.update(1/60,frame/60);
      scene.update(1/60);
    }
    scene.render();
    window.visualImpactQa={host,scene,equipment,field,whiteFlash:field.defeated[0].enemy.body.material.color.getHex()===0xffffff};
  });
  assert.equal(await page.evaluate(()=>window.visualImpactQa.whiteFlash),true);
  await page.screenshot({path:'output/playwright/impact-flash.png'});
  await page.evaluate(()=>{
    window.visualImpactQa.field.dispose();
    window.visualImpactQa.equipment.dispose();
    window.visualImpactQa.scene.dispose();
    window.visualImpactQa.host.remove();
    delete window.visualImpactQa;
  });
  await page.evaluate(async () => {
    const {Game}=await import('/src/core/Game.ts');
    const host=document.createElement('div');
    host.style.cssText='position:fixed;inset:0;z-index:30';
    document.body.append(host);
    const game=new Game(host);
    await game.init();
    await game.start();
    game.loop.stop();
    const chapter=game.chapter;
    for (const fragment of chapter.fragments.slice(0, 12)) chapter.collectFragment(fragment);
    chapter.elapsed=30;
    game.update(1/60);
    game.scene.render();
    window.waypointQa={game,host};
  });
  assert.equal(await page.evaluate(()=>window.waypointQa.game.chapter.waypointArrow.visible),true);
  await page.screenshot({path:'output/playwright/waypoint-fragment.png'});
  await page.evaluate(()=>{
    const {game}=window.waypointQa;
    void game.advanceChapter(2);
  });
  const bar=page.locator('[data-relic-bar]').last();
  const lantern=bar.getByRole('button',{name:'破雾提灯'});
  await lantern.hover();
  const tooltip=bar.getByRole('tooltip');
  await tooltip.waitFor({state:'visible'});
  assert.match(await tooltip.textContent(),/减速 20%/);
  await page.screenshot({path:'output/playwright/waypoint-relic.png'});
  await page.mouse.move(640, 420);
  const interlude=page.locator('[data-interlude-overlay]').last();
  await interlude.waitFor({state:'visible'});
  const [barLayer, interludeLayer]=await page.evaluate(()=>{
    const {host}=window.waypointQa;
    return ['[data-relic-bar]', '[data-interlude-overlay]'].map(selector=>Number(getComputedStyle(host.querySelector(selector)).zIndex));
  });
  assert.ok(barLayer > interludeLayer);
  await page.keyboard.press('Enter');
  await interlude.waitFor({state:'hidden'});

  const threats=await page.evaluate(()=>{
    const {game,host}=window.waypointQa;
    const chapter=game.chapter;
    game.scene.camera.aspect=1.6;
    game.scene.camera.updateProjectionMatrix();
    for (const [x,z] of [[0,0],[24,4],[-24,4]]) chapter.field.spawn('sand',x,z,0);
    game.update(1/60);
    game.scene.render();
    return [...host.querySelectorAll('.threat-direction:not(.is-hidden)')].map(marker=>marker.dataset.edge);
  });
  assert.deepEqual(threats,['right','left']);
  await page.screenshot({path:'output/playwright/waypoint-threats.png'});
  await page.evaluate(async ()=>{
    const {game}=window.waypointQa;
    game.equipment.unlock(1);
    await game.advanceChapter(4);
    for (let frame=0;frame<60;frame++) game.update(1/60);
    game.scene.render();
  });
  assert.equal(await page.evaluate(()=>window.waypointQa.game.chapter.rescueGuide.visible),true);
  await page.screenshot({path:'output/playwright/waypoint-rescue.png'});
  const ready=await page.evaluate(()=>{
    const {game}=window.waypointQa;
    const chapter=game.chapter;
    for (const ally of chapter.allies) chapter.rescueAlly(ally);
    chapter.breakShield();
    game.scene.player.position.set(1,0,2);
    chapter.bossRoot.position.set(0,0,-1);
    chapter.beginCharge();
    chapter.secondaryAction();
    for (let frame=0;frame<32;frame++) game.update(1/60);
    game.scene.render();
    return chapter.injectionZone.visible && chapter.canPoison();
  });
  assert.equal(ready,true);
  await page.screenshot({path:'output/playwright/waypoint-injection.png'});
  await page.evaluate(()=>{
    window.waypointQa.game.dispose();
    window.waypointQa.host.remove();
    delete window.waypointQa;
  });
  assert.deepEqual(errors,[]);
  console.log('VISUAL_QA',JSON.stringify({errors}));
  await writeFile('output/playwright/visual-qa.json',JSON.stringify({errors}));
} finally {await browser.close();}

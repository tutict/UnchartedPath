import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const require=createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1201-1055-0_26.1201.1055.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
const page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
await mkdir('output/playwright',{recursive:true});
await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'});
await page.getByRole('button',{name:'开始旅程'}).tap();
await page.waitForTimeout(3300);
assert.equal(await page.locator('.virtual-gamepad').isVisible(),true);
await page.locator('[data-action-primary]').tap();
await page.waitForTimeout(800);
assert.ok(Number(await page.locator('[data-game-root]').getAttribute('data-fragments'))>0);
await page.screenshot({path:'output/playwright/mobile.png'});
const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
assert.equal(overflow,false);
await page.getByRole('button',{name:'暂停游戏'}).tap();
assert.equal(await page.locator('[data-pause-overlay]').isVisible(),true);
await page.getByRole('button',{name:'继续',exact:true}).tap();
await page.keyboard.down('ArrowRight');await page.waitForTimeout(300);await page.keyboard.up('ArrowRight');
const moved=Number(await page.locator('[data-game-root]').getAttribute('data-player-x'));
assert.ok(moved>0);
await page.getByRole('button',{name:'暂停游戏'}).tap();
await page.getByRole('button',{name:'重新开始',exact:true}).tap();
await page.waitForTimeout(3300);
assert.equal(await page.locator('[data-game-root]').getAttribute('data-fragments'),'0');
assert.equal(await page.locator('[data-primary-label]').textContent(),'A · 净化脉冲');
assert.equal(await page.locator('[data-action-primary] span').textContent(),'净化脉冲');
assert.equal(await page.locator('[data-action-secondary] span').textContent(),'冲刺');
const relicUi = await page.evaluate(async()=>{
  const {GameUI}=await import('/src/ui/GameUI.ts');
  const {GamePhase}=await import('/src/core/GameState.ts');
  const {GameSettings}=await import('/src/core/GameSettings.ts');
  const {RELICS}=await import('/src/core/EquipmentSystem.ts');
  const host=document.createElement('div');
  host.style.cssText='position:fixed;inset:0;z-index:40';
  document.body.append(host);
  const ui=new GameUI(host,{onStart(){},onResume(){},onRestart(){},onPause(){},onTestSound(){}},new GameSettings());
  ui.showState(GamePhase.PLAYING);
  ui.unlockRelic(RELICS[0]);
  ui.setThreatIndicators([{edge:'right',x:0.94,y:0.2},{edge:'left',x:-0.94,y:-0.2}]);
  const slot=host.querySelector('[data-relic="lantern"]');
  const button=slot.querySelector('.relic-button');
  const bounds=button.getBoundingClientRect();
  window.relicUiQa={host,ui,slot,button,tooltip:slot.querySelector('.relic-tooltip')};
  return {
    unlocked:button.disabled===false,
    highlight:slot.classList.contains('is-unlocking'),
    tooltip:window.relicUiQa.tooltip.textContent,
    threatCount:host.querySelectorAll('.threat-direction:not(.is-hidden)').length,
    rightEdge:host.querySelector('[data-edge="right"]').style.left,
    tooltipTarget:button.getAttribute('aria-describedby'),
    x:bounds.x+bounds.width/2,
    y:bounds.y+bounds.height/2,
  };
});
assert.equal(relicUi.unlocked,true);
assert.equal(relicUi.highlight,true);
assert.equal(relicUi.tooltip,'【破雾提灯】持续灼烧、减速 20%，照出弱点');
assert.equal(relicUi.threatCount,2);
assert.equal(relicUi.rightEdge,'97%');
await page.touchscreen.tap(relicUi.x,relicUi.y);
assert.equal(await page.evaluate(()=>getComputedStyle(window.relicUiQa.tooltip).visibility),'visible');
assert.equal(await page.evaluate(()=>window.relicUiQa.button.getAttribute('aria-expanded')),'true');
await page.waitForTimeout(3050);
assert.equal(await page.evaluate(()=>window.relicUiQa.slot.classList.contains('is-unlocking')),false);
await page.evaluate(()=>{
  window.relicUiQa.ui.resetRelics();
  window.relicUiQa.ui.dispose();
  window.relicUiQa.host.remove();
  delete window.relicUiQa;
});
await page.keyboard.press('Escape');
const memory=await page.evaluate(async()=>{
  const {GameScene}=await import('/src/scene/GameScene.ts');
  const host=document.createElement('div');host.style.cssText='position:fixed;width:640px;height:400px;top:0;left:0';document.body.append(host);
  const scene=new GameScene(host),cycles=[];
  const originalRandom=Math.random;
  Math.random=()=>1;
  scene.updateCamera(0.6);
  const lowStart=scene.camera.position.x;
  scene.shake(0.15,0.12);scene.updateCamera(0.01);
  const lowPeak=scene.camera.position.x-lowStart;
  scene.updateCamera(0.12);
  const lowTail=scene.camera.position.x-lowStart;
  scene.updateCamera(0.6);
  const highStart=scene.camera.position.x;
  scene.shake(0.45,0.3);scene.updateCamera(0.01);
  const highPeak=scene.camera.position.x-highStart;
  scene.updateCamera(0.3);
  const highTail=scene.camera.position.x-highStart;
  Math.random=originalRandom;
  for(let i=0;i<6;i++){
    const cycle=[];
    for(const chapter of [1,2,3,4]){scene.setChapterTheme(chapter);scene.render();cycle.push({chapter,...scene.renderer.info.memory,props:scene.world.children[0].children.length});}
    scene.setTheme('finale');scene.render();scene.reset();scene.setChapterTheme(1);scene.render();
    cycles.push(cycle);
  }
  scene.dispose();host.remove();return {cycles,shakes:{lowPeak,lowTail,highPeak,highTail}};
});
// The first visit uploads each cached Player form lazily; subsequent cycles must stay flat.
console.log('MEMORY_CYCLES',JSON.stringify(memory.cycles));
console.log('CAMERA_SHAKE',JSON.stringify(memory.shakes));
for(const cycle of memory.cycles.slice(1)) assert.deepEqual(cycle,memory.cycles[5]);
assert.ok(memory.shakes.lowPeak>0.06 && memory.shakes.lowPeak<0.08);
assert.ok(memory.shakes.lowTail<memory.shakes.lowPeak*0.7);
assert.ok(memory.shakes.highPeak>0.2 && memory.shakes.highPeak<0.24);
assert.ok(memory.shakes.highTail<memory.shakes.highPeak*0.3);
assert.equal(errors.length,0);
await writeFile('output/playwright/qa.json',JSON.stringify({mobile:{overflow,moved,primaryWorks:true},pauseAndRestart:true,memory,errors},null,2));
console.log('QA',JSON.stringify({mobile:{overflow,moved},pauseAndRestart:true,stableMemory:memory.cycles[0],shakes:memory.shakes,errors}));
await browser.close();

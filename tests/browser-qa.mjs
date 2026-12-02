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
assert.equal(await page.locator('[data-primary-label]').textContent(),'A · 净化');
await page.keyboard.press('Escape');
const memory=await page.evaluate(async()=>{
  const {GameScene}=await import('/src/scene/GameScene.ts');
  const host=document.createElement('div');host.style.cssText='position:fixed;width:640px;height:400px;top:0;left:0';document.body.append(host);
  const scene=new GameScene(host),cycles=[];
  for(let i=0;i<6;i++){
    const cycle=[];
    for(const chapter of [1,2,3,4]){scene.setChapterTheme(chapter);scene.render();cycle.push({chapter,...scene.renderer.info.memory,props:scene.world.children[0].children.length});}
    scene.setTheme('finale');scene.render();scene.reset();scene.setChapterTheme(1);scene.render();
    cycles.push(cycle);
  }
  scene.dispose();host.remove();return cycles;
});
// The first visit uploads each cached Player form lazily; subsequent cycles must stay flat.
console.log('MEMORY_CYCLES',JSON.stringify(memory));
for(const cycle of memory.slice(1)) assert.deepEqual(cycle,memory[5]);
assert.equal(errors.length,0);
await writeFile('output/playwright/qa.json',JSON.stringify({mobile:{overflow,moved,primaryWorks:true},pauseAndRestart:true,memory,errors},null,2));
console.log('QA',JSON.stringify({mobile:{overflow,moved},pauseAndRestart:true,stableMemory:memory[0],errors}));
await browser.close();

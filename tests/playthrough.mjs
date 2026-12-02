import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
const require = createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1201-1055-0_26.1201.1055.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({viewport:{width:1280,height:800}});
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if(m.type() === 'error') errors.push(m.text()); });
await mkdir('output/playwright', { recursive:true });
await page.goto(process.env.PLAYTEST_URL || 'http://127.0.0.1:5173/',{waitUntil:'networkidle'});
await page.screenshot({path:'output/playwright/menu.png'});
await page.getByRole('button',{name:'开始旅程'}).click();
await page.waitForTimeout(3300);
console.log('BOOT', await page.locator('[data-game-root]').getAttribute('data-hp'));
await page.screenshot({path:'output/playwright/chapter-1.png'});
const held = new Set();
async function move(dx,dz) {
  const next=new Set();
  if(Math.abs(dx)>0.7) next.add(dx>0?'ArrowRight':'ArrowLeft');
  if(Math.abs(dz)>0.7) next.add(dz>0?'ArrowDown':'ArrowUp');
  for(const key of held) if(!next.has(key)) await page.keyboard.up(key);
  for(const key of next) if(!held.has(key)) await page.keyboard.down(key);
  held.clear(); for(const key of next) held.add(key);
}
const started=Date.now(), chapterTimes=[], seen=new Set(), phases=new Set();
const memoryEvents=[];
await page.evaluate(() => { window.memoryEvents=[]; const overlay=document.querySelector('[data-finale-overlay]'); new MutationObserver(() => {const locked=overlay.querySelectorAll('.dmw-card.is-locked').length; if(!window.memoryEvents.some(e=>e.locked===locked && e.locked>0)) window.memoryEvents.push({locked,seconds:overlay.dataset.finaleSeconds});}).observe(overlay,{attributes:true,subtree:true,attributeFilter:['class']}); });
let lastPrimary=0, lastSecondary=0, lastLog=0, charging=false, finaleSeen=false, stopped=false;
while(Date.now()-started < 310000) {
  const data=await page.locator('[data-game-root]').evaluate(el=>({...el.dataset}));
  const now=Date.now(), chapter=Number(data.chapter);
  if(await page.locator('[data-result-overlay]').isVisible()) { stopped=true; console.log('RESULT',await page.locator('.result-panel').evaluate(el=>({...el.dataset}))); break; }
  if(await page.locator('[data-finale-overlay]').isVisible()) {
    await move(0,0);
    const seconds=Number(await page.locator('[data-finale-overlay]').getAttribute('data-finale-seconds'));
    if(!finaleSeen && seconds>=2.0 && seconds<2.6) { await page.screenshot({path:'output/playwright/dmw-locked.png'}); finaleSeen=true; }
    if(seconds>=4.65 && !seen.has('belief')) { await page.screenshot({path:'output/playwright/finale-belief.png'}); seen.add('belief'); }
    await page.waitForTimeout(45); continue;
  }
  if(await page.locator('[data-interlude-overlay]').isVisible()) {
    await move(0,0); if(charging) {await page.keyboard.up('KeyJ');charging=false;}
    await page.waitForTimeout(300); continue;
  }
  if(await page.locator('[data-choice-overlay]').isVisible()) {
    await move(0,0); await page.locator('[data-choice-id="'+(process.env.PLAYTEST_ROUTE || 'self-taught')+'"]').click();
    await page.waitForTimeout(300); continue;
  }
  if(!seen.has(chapter)) {
    seen.add(chapter); chapterTimes.push({chapter,wallSeconds:(now-started)/1000});
    console.log('CHAPTER',chapter,'at',(now-started)/1000,'labels',await page.locator('[data-primary-label]').textContent(),await page.locator('[data-secondary-label]').textContent());
    await page.screenshot({path:`output/playwright/chapter-${chapter}.png`});
  }
  let targetX=NaN,targetZ=NaN;
  if(chapter===1) {
    targetX=data.nearestFragmentX===''?NaN:Number(data.nearestFragmentX); targetZ=data.nearestFragmentZ===''?NaN:Number(data.nearestFragmentZ);
    if(now-lastPrimary>1100 && data.nearestFragmentX!=='' && Number(data.energy)>=12) {await page.keyboard.press('KeyJ');lastPrimary=now;}
  } else if(chapter===2) {
    targetX=data.nearestPickupX===''?NaN:Number(data.nearestPickupX); targetZ=data.nearestPickupZ===''?NaN:Number(data.nearestPickupZ);
    if(Number(data.fistCharge)>=4 && now-lastPrimary>900) {await page.keyboard.press('KeyJ');lastPrimary=now;}
    if(now-lastSecondary>2600) {await page.keyboard.press('KeyK');lastSecondary=now;}
  } else if(chapter===3) {
    targetX=data.nearestPickupX===''?NaN:Number(data.nearestPickupX); targetZ=data.nearestPickupZ===''?NaN:Number(data.nearestPickupZ);
    if(Number(data.wallHits)>=1 && !seen.has('wall')) { await page.screenshot({path:'output/playwright/wall-cracked.png'});seen.add('wall'); }
    if(Number(data.nutrients)>=20) {
      targetX=Number(data.playerX);targetZ=-33.4;
      if(!charging && Number(data.dashCooldown)<=0.05) {await page.keyboard.down('KeyJ');charging=true;lastPrimary=now;}
      if(charging && now-lastPrimary>1650) {await page.keyboard.up('KeyJ');charging=false;}
    }
  } else if(chapter===4) {
    if(Number(data.rescued)<4) {
      targetX=data.nearestAllyX===''?NaN:Number(data.nearestAllyX); targetZ=data.nearestAllyZ===''?NaN:Number(data.nearestAllyZ);
      const distance=Math.hypot(targetX-Number(data.playerX),targetZ-Number(data.playerZ));
      if(distance<2.15) {
        targetX=Number(data.playerX);targetZ=Number(data.playerZ);
        if(Number(data.rescueProgress)===0 && now-lastPrimary>1000) {await page.keyboard.press('KeyJ');lastPrimary=now;}
      }
    } else {
      targetX=Number(data.bossX);targetZ=Number(data.bossZ);
      if(data.bossState==='charge' && Number(data.smoke)<=0 && now-lastSecondary>800) {await page.keyboard.press('KeyK');lastSecondary=now;}
      if(data.poisonReady==='true' && now-lastPrimary>600) {await page.keyboard.press('KeyJ');lastPrimary=now;}
    }
    if(data.bossPhase==='2' && !phases.has(2)) {phases.add(2);console.log('PHASE TWO',data.bossHp,data.rescued);await page.screenshot({path:'output/playwright/boss-phase-2.png'});}
  }
  await move(Number.isFinite(targetX)?targetX-Number(data.playerX):0,Number.isFinite(targetZ)?targetZ-Number(data.playerZ):0);
  if(now-lastLog>10000) {console.log('PLAY',Math.round((now-started)/1000),chapter,data.fragments,data.nutrients,data.punches,data.hp,data.bossHp,data.rescued,data.wallHits);lastLog=now;}
  await page.waitForTimeout(90);
}
await move(0,0); if(charging) await page.keyboard.up('KeyJ');
await page.screenshot({path:'output/playwright/result.png'});
const result=await page.locator('.result-panel').evaluate(el=>({...el.dataset}));
const stats=await page.locator('.game-canvas').evaluate(el=>({...el.dataset}));
memoryEvents.push(...await page.evaluate(() => window.memoryEvents));
await writeFile('output/playwright/playtest.json',JSON.stringify({stopped,result,chapterTimes,errors,stats,memoryEvents},null,2));
console.log('FINISHED',JSON.stringify({stopped,result,chapterTimes,errors,stats}));
await browser.close();
if(!stopped || result.rescued!=='4' || errors.length) process.exitCode=1;

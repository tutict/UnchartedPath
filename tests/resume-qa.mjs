import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1201-1055-0_26.1201.1055.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
try {
const page=await browser.newPage({viewport:{width:1280,height:800}});
await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'});
await page.getByRole('button',{name:'开始旅程'}).click();await page.waitForTimeout(3300);
const result=await page.evaluate(async()=>{
  const {Game}=await import('/src/core/Game.ts');
  const host=document.createElement('div');host.style.cssText='position:fixed;width:640px;height:400px;top:0;left:0';document.body.append(host);
  const game=new Game(host);await game.init();await game.start();await game.advanceChapter(4);
  for(const ally of game.chapter.allies) game.chapter.rescueAlly(ally);
  game.chapter.breakShield();
  game.chapter.poisonBoss();
  const hpBefore=host.querySelector('[data-boss-hud]').dataset.bossHp;
  const before=!host.querySelector('[data-boss-hud]').classList.contains('is-hidden');
  game.pause();game.resume();
  const after=!host.querySelector('[data-boss-hud]').classList.contains('is-hidden');
  const hpAfter=host.querySelector('[data-boss-hud]').dataset.bossHp;
  const {GamePhase}=await import('/src/core/GameState.ts');game.finish(GamePhase.WIN);
  host.querySelector('[data-result-restart]').click();await new Promise(resolve=>setTimeout(resolve,3300));
  const restarted={fragments:host.querySelector('[data-game-root]').dataset.fragments,theme:host.querySelector('.game-canvas').dataset.theme};
  game.dispose();host.remove();return{before,after,hpBefore,hpAfter,restarted};
});
console.log('BOSS_RESUME',result);assert.equal(result.after,true);assert.equal(result.hpBefore,'75');assert.equal(result.hpAfter,'75');assert.equal(result.restarted.fragments,'0');assert.equal(result.restarted.theme,'ruins');
} finally {await browser.close();}

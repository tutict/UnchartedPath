import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
const require=createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1201-1055-0_26.1201.1055.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'开始旅程'}).click();await page.waitForTimeout(3300);
  await page.evaluate(async()=>{
    const {Game}=await import('/src/core/Game.ts');
    const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:30';document.body.append(host);
    const game=new Game(host);await game.init();await game.start();await game.advanceChapter(3);
    for(const nutrient of game.chapter.nutrients) game.chapter.collectNutrient(nutrient);
    for(let i=0;i<150;i++) {game.scene.player.update(1/60,i/60);game.scene.update(1/60);}
    game.scene.render();window.visualQa={game,host};
  });
  await page.screenshot({path:'output/playwright/tree-canopy.png'});
  await page.evaluate(()=>{window.visualQa.game.dispose();window.visualQa.host.remove();delete window.visualQa;});
  console.log('VISUAL_QA',JSON.stringify({errors}));
  await writeFile('output/playwright/visual-qa.json',JSON.stringify({errors}));
} finally {await browser.close();}

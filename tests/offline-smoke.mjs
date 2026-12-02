import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const require=createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1201-1055-0_26.1201.1055.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  await page.goto('file:///C:/Users/tutic/IdeaProjects/UnchartedPath/dist/index.html',{waitUntil:'networkidle'});
  const linkedAssets=await page.locator('script[src],link[rel="stylesheet"][href]').count();
  assert.equal(linkedAssets,0);
  await page.getByRole('button',{name:'开始旅程'}).click();await page.waitForTimeout(3300);
  assert.equal(await page.locator('[data-primary-label]').textContent(),'A · 净化');
  await page.screenshot({path:'output/playwright/hud-polish.png'});
  await page.keyboard.press('KeyJ');await page.waitForTimeout(500);
  assert.ok(Number(await page.locator('[data-game-root]').getAttribute('data-fragments'))>0);
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'重新开始',exact:true}).click();await page.waitForTimeout(3300);
  assert.equal(await page.locator('[data-game-root]').getAttribute('data-fragments'),'0');
  assert.equal(errors.length,0);assert.equal(requests.filter(url=>/^https?:/.test(url)).length,0);
  await writeFile('output/playwright/offline-smoke.json',JSON.stringify({linkedAssets,requests,errors,offlineStartAndRestart:true},null,2));
  console.log('OFFLINE_SMOKE',JSON.stringify({linkedAssets,requests,errors,offlineStartAndRestart:true}));
} finally {await browser.close();}

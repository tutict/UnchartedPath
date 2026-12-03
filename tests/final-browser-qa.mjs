import { spawn } from 'node:child_process';

async function run(script, browser) {
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, ...(browser ? { PLAYTEST_BROWSER: browser, PLAYTEST_OUT: `output/playwright/final-${browser}` } : {}) },
    stdio: 'inherit', windowsHide: true,
  });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  if (code !== 0) throw new Error(`${script} ${browser ?? ''} failed (${code})`);
}

const browsers = (process.env.PLAYTEST_BROWSERS || 'chrome,edge,firefox').split(',');
const supplementalOnly = process.argv.includes('--supplemental-only');
if (supplementalOnly && process.argv.includes('--playthrough-only')) {
  throw new Error('--supplemental-only and --playthrough-only are mutually exclusive');
}
if (!supplementalOnly && !process.argv.includes('--playthrough-only')) {
  await run('tests/browser-compatibility.mjs');
  for (const browser of browsers) await run('tests/attack-companion-qa.mjs', browser);
}
if (!supplementalOnly) for (const browser of browsers) await run('tests/playthrough.mjs', browser);
if (!process.argv.includes('--playthrough-only')) for (const browser of browsers) {
  await run('tests/resource-qa.mjs', browser);
  await run('tests/touch-qa.mjs', browser);
}
console.log('BROWSER_QA_PASSED', JSON.stringify({ browsers, scope: supplementalOnly ? 'resources-and-touch' : process.argv.includes('--playthrough-only') ? 'offline-playthrough' : 'all' }));

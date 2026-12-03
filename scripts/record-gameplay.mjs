process.env.PLAYTEST_RECORD = '1';
process.env.PLAYTEST_BROWSER = 'chrome';
process.env.PLAYTEST_OUT = 'output/gameplay-video';
await import('../tests/playthrough.mjs');
console.log('GAMEPLAY_RECORDING_COMPLETE', 'output/gameplay-video/full-gameplay.webm');

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';

const files = await readdir('dist');
assert.deepEqual(files, ['index.html']);
const bytes = await readFile('dist/index.html');
const html = bytes.toString('utf8');
assert.match(html, /<!doctype html>/i);
const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)].map(match => match[1]);
const stylesheets = [...html.matchAll(/<link\b([^>]*)>/gi)].filter(match => /\brel\s*=\s*["']?stylesheet\b/i.test(match[1]));
assert.ok(scripts.length > 0);
assert.equal(scripts.filter(attributes => /\bsrc\s*=/i.test(attributes)).length, 0);
assert.equal(stylesheets.length, 0);
assert.match(html, /<style\b/i);
const result = {
  files, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
  externalScripts: 0, externalStylesheets: 0,
  scope: 'Static single-file structure only; offline startup and frame performance require browser execution.',
};
await mkdir('output/playwright/performance', { recursive: true });
await writeFile('output/playwright/performance/singlefile-package.json', JSON.stringify(result, null, 2));
console.log('SINGLEFILE_PACKAGE', JSON.stringify(result));

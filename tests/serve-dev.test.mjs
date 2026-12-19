// serve.py injects a purple dev theme in dev mode only (--dev / non-default port); --prod serves HTML untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const freePort = () => new Promise((resolve, reject) => {
  const s = createServer(); s.unref(); s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function serve(t, args) {
  const dir = mkdtempSync(join(tmpdir(), 'wiki-dev-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><title>x</title></head><body><header class="top"></header></body></html>');
  writeFileSync(join(dir, '404.html'), '<!doctype html><html><head><title>nf</title></head><body>nf</body></html>');
  const port = await freePort();
  const proc = spawn('python3', ['serve.py', String(port), dir, '127.0.0.1', ...args], { stdio: 'ignore' });
  t.after(() => proc.kill());
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try { await (await fetch(base + '/')).arrayBuffer(); return base; } catch { await new Promise(r => setTimeout(r, 50)); }
  }
  throw new Error('serve.py did not start');
}

test('--dev injects the dev theme into pages and the 404', async t => {
  const base = await serve(t, ['--dev']);
  assert.match(await (await fetch(base + '/')).text(), /<style id="dev-theme">.*--accent:#[0-9a-f]{6}.*content:"DEV".*<\/style><\/head>/s);
  const nf = await fetch(base + '/nope/');
  assert.equal(nf.status, 404);
  assert.match(await nf.text(), /dev-theme/);
});

test('--prod leaves HTML untouched', async t => {
  const base = await serve(t, ['--prod']);
  assert.doesNotMatch(await (await fetch(base + '/')).text(), /dev-theme/);
});

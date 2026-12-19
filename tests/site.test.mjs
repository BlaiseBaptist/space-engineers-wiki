// Builds the site from vendor/se1 into a temp dir and serves it with packages/wiki-serve.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { serverBin } from './helpers/wiki-serve.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const have = fs.existsSync(path.join(ROOT, 'vendor/se1/CubeBlocks'));
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');

test('generates every page and serves it safely', { skip: !have && 'run scripts/pull-data.sh first' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'se-wiki-'));
  const site = path.join(tmp, 'site');
  execFileSync('node', ['dumper/dump.mjs', 'vendor/se1', path.join(tmp, 'data.json')], { cwd: ROOT, stdio: 'ignore' });
  execFileSync('node', ['gen/gen.mjs'], { cwd: ROOT, env: { ...process.env, DATA: path.join(tmp, 'data.json'), OUT: site }, stdio: 'ignore' });
  const read = p => fs.readFileSync(path.join(site, p), 'utf8');
  for (const p of ['index.html', 'blocks/index.html', 'compare/index.html', 'components/index.html', 'ores/index.html', 'blueprints/index.html', 'ammo/index.html',
    'tools/index.html', 'items/index.html', 'planets/index.html', 'wikis/index.html', '404.html', 'search.json', 'favicon.svg',
    'block/LargeBlockLargeHydrogenThrust/index.html', 'block/LargeRefinery/index.html', 'item/component/SteelPlate/index.html', 'item/ore/Iron/index.html'])
    assert.ok(fs.existsSync(path.join(site, p)), p);

  const h2 = text(read('block/LargeBlockLargeHydrogenThrust/index.html'));
  assert.match(h2, /Large Hydrogen Thruster/);
  assert.match(h2, /6,940 kg/);
  assert.match(h2, /7\.2 MN/);
  assert.match(h2, /4,820 L Hydrogen\/s/);
  assert.match(h2, /PCU 12/);
  assert.match(read('block/LargeBlockLargeHydrogenThrust/index.html'), /class="crit"/);
  assert.match(text(read('block/LargeRefinery/index.html')), /Refine speed ×1\.3/);
  assert.match(text(read('item/component/SteelPlate/index.html')), /21 Iron Ingot/);
  assert.match(text(read('item/ore/Iron/index.html')), / R Refinery L II 0\.7 Iron Ingot 26 kg\/s/);
  const blocks = read('blocks/index.html');
  assert.match(blocks, /table class="data sortable"/);
  assert.match(blocks, /data-grid="small"/);
  assert.match(blocks, /class="badge dlc"/);
  const home = read('index.html');
  assert.match(home, /<a class="wikis" href="\/wikis\/">Wikis<\/a><\/nav>/);
  assert.match(home, /not affiliated with Keen Software House/);
  assert.match(read('wikis/index.html'), /You are here/);
  const idx = JSON.parse(read('search.json'));
  assert.ok(idx.some(e => e.n.startsWith('Large Hydrogen Thruster') && e.u === '/block/LargeBlockLargeHydrogenThrust/'));
  // every internal link resolves to a generated page
  const missing = new Set();
  for (const f of fs.readdirSync(site, { recursive: true }).filter(f => f.endsWith('.html')))
    for (const [, href] of read(f).matchAll(/href="(\/[^"#?]*)/g)) {
      const p = path.join(site, href.endsWith('/') ? `${href}index.html` : href);
      if (!fs.existsSync(p)) missing.add(href);
    }
  assert.deepEqual([...missing], []);
  fs.writeFileSync(path.join(site, '.secret'), 'x');

  const port = 20000 + Math.floor(Math.random() * 20000);
  const srv = spawn(serverBin(), [String(port), site, '127.0.0.1', '--prod'], { cwd: ROOT, stdio: 'ignore' });
  try {
    const get = async (p, init) => { for (let i = 0; i < 50; i++) { try { return await fetch(`http://127.0.0.1:${port}${p}`, init); } catch { await sleep(100); } } throw new Error('server did not start'); };
    assert.equal((await get('/')).status, 200);
    assert.equal((await get('/block/LargeRefinery/')).status, 200);
    const missingPage = await get('/nope');
    assert.equal(missingPage.status, 404);
    assert.match(await missingPage.text(), /ground down/);
    assert.equal((await get('/.secret')).status, 404);
    assert.equal((await get('/block/')).status, 404);
    assert.equal((await get('/', { method: 'POST' })).status, 405);
    assert.match((await get('/')).headers.get('content-security-policy'), /default-src 'self'/);
  } finally { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

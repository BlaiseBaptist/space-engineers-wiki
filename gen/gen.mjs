// Static site generator for the self-hosted Space Engineers wiki.
// Input: build/data.json from dumper/dump.mjs. The server files ship no icons, so items and blocks get
// colored text placeholders.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { WIKIS_NAV, wikisFooterLink, wikisBody } from './wikis.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = process.env.DATA ?? path.join(ROOT, 'build/data.json');
const OUT = process.env.OUT ?? path.join(ROOT, 'build/site');
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const asset = f => `/assets/${f}?v=${crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'gen', f))).digest('hex').slice(0, 10)}`;

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Game text is plain with newlines.
const rich = s => esc(s).replace(/\r?\n/g, '<br>');
function fmt(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return String(+n.toFixed(digits));
}
const power = mw => mw === undefined || mw === null ? '—' : mw === 0 ? '0 W' : Math.abs(mw) >= 1 ? `${fmt(mw, 3)} MW` : Math.abs(mw) >= 0.001 ? `${fmt(mw * 1000, 2)} kW` : `${fmt(mw * 1e6, 2)} W`;
const force = n => Math.abs(n) >= 1e6 ? `${fmt(n / 1e6, 3)} MN` : Math.abs(n) >= 1000 ? `${fmt(n / 1000, 2)} kN` : `${fmt(n)} N`;
const litres = l => `${fmt(l)} L`;
const kg = m => m === null || m === undefined ? '—' : `${fmt(m)} kg`;
const metres = m => Math.abs(m) >= 10000 ? `${fmt(m / 1000, 1)} km` : `${fmt(m)} m`;
const pct = x => `${fmt(x * 100, 1)}%`;
const humanize = s => String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
const GRID_NAME = { Large: 'Large grid', Small: 'Small grid' };

const B = data.blocks, I = data.items, BP = data.blueprints;
data.planets.sort((a, b) => a.name.localeCompare(b.name));
const shown = B.filter(b => !b.hidden);
const bySlug = new Map(B.map(b => [b.slug, b]));
const itemByKey = new Map(I.map(i => [i.key, i]));
const item = k => { const i = itemByKey.get(k); if (!i) throw new Error(`unknown item ${k}`); return i; };
const comp = id => item(`Component/${id}`);
const CATS = data.categories.filter(c => shown.some(b => b.category === c.id));
const catName = id => data.categories.find(c => c.id === id)?.name ?? id;
const ammoById = new Map(data.ammos.map(a => [a.id, a]));
const weaponById = new Map(data.weapons.map(w => [w.id, w]));
const toolByItem = new Map(data.tools.filter(t => t.item).map(t => [t.item, t]));
const groupById = new Map(data.groups.map(g => [g.id, g]));

// Placeholder "icons": a tinted tile with initials; hue by item type or block category.
const HUE = { Ore: 25, Ingot: 205, Component: 38, AmmoMagazine: 2, PhysicalGunObject: 275, ConsumableItem: 120, GasProperties: 185, OxygenContainerObject: 195, GasContainerObject: 160, SeedItem: 90, TreeObject: 100 };
const catHue = id => Math.round((Math.max(0, data.categories.findIndex(c => c.id === id)) * 360) / data.categories.length + 15) % 360;
const initials = s => String(s).replace(/[^\p{L}\p{N}\s-]/gu, '').split(/[\s-]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
const ph = (name, hue, cls = 'ph') => `<span class="${cls}" style="--h:${hue}" aria-hidden="true">${esc(initials(name))}</span>`;
const bph = (b, cls) => ph(b.name, catHue(b.category), cls);
const iph = (i, cls) => ph(i.name, HUE[i.type] ?? 0, cls);

const burl = b => `/block/${b.slug}/`;
const islug = s => String(s).replace(/[^A-Za-z0-9_.-]/g, '_');
const iurl = i => `/item/${i.type.toLowerCase()}/${islug(i.subtype)}/`;
const gridTag = b => `<span class="grid ${b.grid.toLowerCase()}" title="${GRID_NAME[b.grid]}">${b.grid === 'Large' ? 'L' : 'S'}</span>`;
const dlcBadge = list => (list ?? []).map(d => `<span class="badge dlc" title="Needs the ${esc(data.dlcs[d])} DLC">${esc(data.dlcs[d])}</span>`).join('');
const bchip = (b, amt) => `<a class="chip" href="${burl(b)}">${bph(b)}<span>${esc(b.name)}</span>${gridTag(b)}${amt !== undefined ? `<b class="amt">×${fmt(amt)}</b>` : ''}</a>`;
const ichip = (i, amt) => `<a class="chip" href="${iurl(i)}">${iph(i)}${amt !== undefined ? `<b class="amt">${fmt(amt, 3)}</b>` : ''}<span>${esc(i.name)}</span></a>`;
const stackChips = list => `<span class="chips">${list.map(s => ichip(item(s.item), s.amount)).join('')}</span>`;
const blockName = b => `${b.name} (${GRID_NAME[b.grid]})`;

// Blocks that can run a blueprint class (hidden blocks left out).
const producers = new Map();
for (const b of shown) for (const c of b.stats.classes ?? []) (producers.get(c) ?? producers.set(c, []).get(c)).push(b);
const madeIn = bp => [...new Set(bp.classes.flatMap(c => producers.get(c) ?? []))];
// Speed and yield of a blueprint in a block: refineries refine (and scale yields), assemblers and survival kits assemble.
function rate(b, bp) {
  if (b.type === 'Refinery') return { speed: b.stats.RefineSpeed ?? 1, eff: b.stats.MaterialEfficiency ?? 1 };
  if (b.type === 'Assembler' || b.type === 'SurvivalKit') return { speed: b.stats.AssemblySpeed ?? 1, eff: 1 };
  return null;
}
// Ice/Water classes hold placeholder recipes; the O2/H2 generators use their own ratios (shown on their pages).
const GAS_CLASSES = new Set(['Ice', 'Water']);
const usefulBp = bp => bp.classes.some(c => !GAS_CLASSES.has(c) && !data.classes[c]?.blocks) && !bp.hidden;
const BPS = BP.filter(usefulBp);
const makes = new Map(), uses = new Map();
for (const bp of BPS) {
  for (const o of bp.outputs) (makes.get(o.item) ?? makes.set(o.item, []).get(o.item)).push(bp);
  for (const i of bp.inputs) (uses.get(i.item) ?? uses.set(i.item, []).get(i.item)).push(bp);
}
const bpName = bp => bp.outputs.length === 1 ? item(bp.outputs[0].item).name : (bp.name || humanize(bp.id));
const assemblerTime = bp => fmt(bp.time, 3) + ' s';
// Total of each component a block needs (stacks of the same component summed).
const compTotals = b => { const m = new Map(); for (const c of b.components) m.set(c.id, (m.get(c.id) ?? 0) + c.count); return m; };
const usedIn = new Map(); // component id → [[block, count]]
for (const b of shown) for (const [id, n] of compTotals(b)) (usedIn.get(id) ?? usedIn.set(id, []).get(id)).push([b, n]);

const NAV = [['/blocks/', 'Blocks'], ['/compare/', 'Compare'], ['/components/', 'Components'], ['/ores/', 'Ores & Ingots'], ['/blueprints/', 'Blueprints'], ['/ammo/', 'Ammo'], ['/tools/', 'Tools'], ['/items/', 'Items'], ['/planets/', 'Planets']];
function page({ title, body, crumbs = [], desc = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Space Engineers Wiki</title><meta name="description" content="${esc(desc)}">
<link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="${asset('base.css')}"><link rel="stylesheet" href="${asset('style.css')}"></head>
<body><header class="top"><a class="brand" href="/"><img src="/favicon.svg" alt="">Space&nbsp;Engineers&nbsp;Wiki</a>
<nav>${NAV.map(([h, l]) => `<a href="${h}">${esc(l)}</a>`).join('')}<a class="wikis" href="${WIKIS_NAV[0]}">${WIKIS_NAV[1]}</a></nav>
<div class="search"><input id="q" type="search" placeholder="Search…  ( / )" autocomplete="off"><div id="results"></div></div></header>
<main>${crumbs.length ? `<div class="crumbs">${crumbs.map(([h, l]) => h ? `<a href="${h}">${esc(l)}</a>` : `<span>${esc(l)}</span>`).join(' › ')}</div>` : ''}${body}</main>
<footer>Generated from Space Engineers Dedicated Server build <b>${esc(data.build)}</b> game data · ${wikisFooterLink()} · built ${new Date().toISOString().slice(0, 10)} · not affiliated with Keen Software House</footer>
<script src="${asset('app.js')}" defer></script></body></html>`;
}
let pages = 0;
function write(rel, html) {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, html);
  if (rel.endsWith('.html')) pages++;
}
const gridFilter = `<div class="filter" data-gridfilter><span class="muted">Grid:</span><button class="on" data-grid="">Both</button><button data-grid="large">Large</button><button data-grid="small">Small</button></div>`;
const td = (v, shownText = fmt(v)) => `<td data-v="${v ?? ''}">${v === null || v === undefined ? '—' : shownText}</td>`;

// ---------- blocks ----------
function blocksIndex() {
  const toc = CATS.map(c => `<a href="#${c.id}">${esc(c.name)}</a>`).join(' · ');
  const sections = CATS.map(c => {
    const rows = shown.filter(b => b.category === c.id).sort((a, b) => a.name.localeCompare(b.name) || a.grid.localeCompare(b.grid)).map(b => `<tr data-grid="${b.grid.toLowerCase()}"><td>${bchip(b)}${dlcBadge(b.dlc)}</td>
<td>${b.grid}</td><td data-v="${b.size[0] * b.size[1] * b.size[2]}">${b.size.join('×')}</td>${td(b.mass, kg(b.mass))}${td(b.integrity)}${td(b.pcu)}<td data-v="${b.components.reduce((a, x) => a + x.count, 0)}">${fmt(b.components.reduce((a, x) => a + x.count, 0))}</td></tr>`);
    return `<h2 id="${c.id}">${esc(c.name)} <span class="muted small">${plural(rows.length, 'block')}</span></h2><div class="tw"><table class="data sortable"><thead><tr><th>Block</th><th>Grid</th><th data-num>Size</th><th data-num>Mass</th><th data-num>Integrity</th><th data-num>PCU</th><th data-num>Components</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }).join('');
  write('blocks/index.html', page({ title: 'Blocks', crumbs: [['/', 'Home'], [null, 'Blocks']], desc: 'Every Space Engineers block for large and small grids with size, mass, integrity and PCU.',
    body: `<h1>Blocks</h1><p class="muted">${plural(shown.length, 'block')} grouped by their first build-menu category. Mass is the sum of the components; integrity is the sum of their hit points. Click a column to sort. For type-specific numbers (thrust, power, storage) see <a href="/compare/">Compare</a>.</p>
${gridFilter}<p class="toc">${toc}</p>${sections}` }));
}

// Labels for the type-specific block stats the dumper copies.
function statRows(b) {
  const s = b.stats, r = [];
  const add = (k, v) => { if (v !== undefined && v !== null && v !== '') r.push([k, v]); };
  if (s.ThrusterType) add('Thruster type', esc(s.ThrusterType));
  if (s.ForceMagnitude !== undefined) add(b.type === 'Gyro' ? 'Gyroscope force' : 'Thrust', force(s.ForceMagnitude));
  if (b.type === 'Thrust' && s.ForceMagnitude && b.mass) add('Thrust-to-weight (1 g)', fmt(s.ForceMagnitude / (b.mass * 9.81), 1));
  if (s.fuelLps !== undefined) add('Max fuel use', `${litres(s.fuelLps)} ${esc(item(`GasProperties/${s.fuel}`).name)}/s`);
  else if (s.MaxPowerConsumption !== undefined) add('Max power use', power(s.MaxPowerConsumption));
  if (s.EffectivenessAtMinInfluence !== undefined || s.EffectivenessAtMaxInfluence !== undefined)
    add('Effectiveness', `${pct(s.EffectivenessAtMinInfluence ?? 1)} in space · ${pct(s.EffectivenessAtMaxInfluence ?? 1)} in full atmosphere`);
  if (s.MaxPowerOutput !== undefined) add('Max power output', power(s.MaxPowerOutput));
  if (s.MaxStoredPower !== undefined) add('Stored power', `${fmt(s.MaxStoredPower, 3)} MWh`);
  for (const [k, l] of [['RequiredPowerInput', 'Power use'], ['OperationalPowerConsumption', 'Power use (working)'], ['StandbyPowerConsumption', 'Power use (standby)'],
    ['IdlePowerConsumption', 'Power use (idle)'], ['PowerInput', 'Power use'], ['PowerInputIdle', 'Power use (idle)'], ['PowerInputLasing', 'Power use (linked)'],
    ['PowerConsumptionMoving', 'Power use (moving)'], ['PowerConsumptionIdle', 'Power use (idle)'], ['BasePowerInput', 'Power use (base)'], ['ConsumptionPower', 'Power use (max)']])
    if (s[k] !== undefined && !(b.type === 'Thrust' && k === 'RequiredPowerInput')) add(l, power(s[k]));
  for (const [k, l] of [['MaxBroadcastPowerDrainkW', 'Power use (max range)'], ['MaxSafeZonePowerDrainkW', 'Power use (max radius)']]) if (s[k] !== undefined) add(l, power(s[k] / 1000));
  if (s.fuels) add('Fuel', `<span class="chips">${s.fuels.map(k => ichip(item(k))).join('')}</span>`);
  if (s.FuelCapacity !== undefined) add('Fuel capacity', litres(s.FuelCapacity));
  if (s.Capacity !== undefined) add(s.gas ? `${esc(item(`GasProperties/${s.gas}`).name)} capacity` : 'Capacity', litres(s.Capacity));
  if (s.inventoryL !== undefined) add('Inventory volume', `${litres(s.inventoryL)} <span class="muted">at ×1 inventory size</span>`);
  if (s.RefineSpeed !== undefined) add('Refine speed', `×${fmt(s.RefineSpeed)}`);
  if (s.MaterialEfficiency !== undefined) add('Material efficiency', `×${fmt(s.MaterialEfficiency)}`);
  if (s.AssemblySpeed !== undefined || ((b.type === 'Assembler' || b.type === 'SurvivalKit') && s.classes)) add('Assembly speed', `×${fmt(s.AssemblySpeed ?? 1)}`);
  if (s.IceConsumptionPerSecond !== undefined) add('Ice use', `${fmt(s.IceConsumptionPerSecond)} kg/s`);
  if (s.produces) add('Produces', s.produces.map(p => `${esc(item(`GasProperties/${p.gas}`).name)}${p.ratio ? ` <span class="muted">(${fmt(p.ratio)} L per kg of ice)</span>` : ''}`).join(', '));
  if (s.classes) add('Blueprints', `<span class="chips">${s.classes.filter(c => !data.classes[c].blocks).map(c => `<a class="chip" href="/blueprints/#${esc(c)}">${esc(data.classes[c].name)}</a>`).join('')}</span>${s.classes.some(c => data.classes[c].blocks) ? ' <span class="muted">· also builds blocks for projectors</span>' : ''}`);
  if (s.upgrades) add('Upgrade', s.upgrades.map(u => `${esc(humanize(u.type))} ${u.how === 'Multiplicative' ? `×${fmt(u.modifier)}` : `+${pct(u.modifier)}`}`).join(', '));
  for (const [k, l, f] of [['MaxBroadcastRadius', 'Max broadcast range', metres], ['MaxRange', 'Max range', metres], ['MaximumRange', 'Max range', metres], ['MaxRangeMeters', 'Max range', metres],
    ['MaxJumpDistance', 'Max jump distance', metres], ['MaxJumpMass', 'Max jump mass', kg], ['PowerNeededForJump', 'Charge per jump', v => `${fmt(v, 3)} MWh`],
    ['LightRadius', 'Light radius', metres], ['SensorRadius', 'Sensor radius', metres], ['CutOutRadius', 'Cutting radius', metres],
    ['ExplosionRadius', 'Explosion radius', metres], ['WarheadExplosionDamage', 'Explosion damage', fmt], ['OxygenCapacity', 'Oxygen capacity', litres],
    ['VentilationCapacityPerSecond', 'Ventilation', v => `${fmt(v)} L/s`], ['MaxGravityAcceleration', 'Max gravity', v => `${fmt(v)} m/s²`],
    ['MinRadius', 'Min radius', metres], ['MaxRadius', 'Max radius', metres], ['MaxSafeZoneRadius', 'Max radius', metres], ['OptimalWindSpeed', 'Optimal wind speed', v => `${fmt(v)} m/s`],
    ['LeakPercent', 'Leak when open', v => `${fmt(v)}%`], ['VirtualMass', 'Virtual mass', kg], ['MaxVirtualMass', 'Max virtual mass', kg],
    ['PropulsionForce', 'Propulsion force', force], ['Maximum', 'Max extension', metres], ['Strength', 'Strength', fmt], ['DragCoefficient', 'Drag coefficient', fmt]])
    if (s[k] !== undefined) add(l, f(s[k]));
  if (s.MaxForceMagnitude !== undefined) add(/Stator/.test(b.type) ? 'Max torque' : 'Max force', /Stator/.test(b.type) ? `${fmt(s.MaxForceMagnitude)} N·m` : force(s.MaxForceMagnitude));
  if (s.maxField) add('Max field size', `${s.maxField.map(v => fmt(v)).join(' × ')} m`);
  if (s.weapon) { const w = weaponById.get(s.weapon); add('Ammo', `<span class="chips">${w.magazines.map(k => ichip(item(k))).join('')}</span>`); if (w.rateOfFire) add('Rate of fire', `${fmt(w.rateOfFire)} rounds/min`); }
  return r;
}

function blockPage(b) {
  const totals = b.components.reduce((a, c) => a + c.count, 0);
  const compRows = b.components.map((c, i) => {
    const it = comp(c.id), crit = b.critical && b.critical.row === i;
    return `<tr${crit ? ' class="crit"' : ''}><td data-v="${i + 1}">${i + 1}</td><td>${ichip(it)}${crit ? ' <span class="badge" title="The block stops working once welding falls below this stack">critical</span>' : ''}</td>${td(c.count)}${td(it.mass * c.count, kg(it.mass * c.count))}</tr>`;
  }).join('');
  const sum = [...compTotals(b)].map(([id, n]) => ichip(comp(id), n)).join('');
  const stats = [
    ['Grid', `${GRID_NAME[b.grid]} ${gridTag(b)}`],
    ['Size', `${b.size.join(' × ')} blocks <span class="muted">(${b.dims.map(d => fmt(d)).join(' × ')} m)</span>`],
    ['Mass', kg(b.mass)],
    ['Integrity', fmt(b.integrity)],
    ['PCU', b.pcu ?? '—'],
    b.buildTime !== null && ['Build time', `${fmt(b.buildTime)} s <span class="muted">(base welding time)</span>`],
    b.critical && ['Critical component', `${ichip(comp(b.critical.id))}${b.critical.row === null ? ' <span class="muted">(its index is past the component list)</span>' : ''}`],
    b.dlc.length && ['DLC', dlcBadge(b.dlc)],
    ['Category', b.categories.length ? b.categories.map(c => `<a href="/blocks/#${c}">${esc(catName(c))}</a>`).join(', ') : 'none'],
    ['Type', `<code>${esc(b.type)}</code> · <code>${esc(b.subtype || '(no subtype)')}</code>`],
    b.hidden && ['Availability', 'Not public: hidden from the build menu'],
  ].filter(Boolean);
  const typeStats = statRows(b);
  const pairs = b.pair ? B.filter(x => x !== b && x.pair === b.pair && !x.hidden) : [];
  const groupHtml = (b.groups ?? []).map(gid => { const g = groupById.get(gid); const members = g.blocks.map(s => bySlug.get(s)).filter(x => x !== b && !x.hidden); return members.length ? `<h3>${esc(g.name)} variants</h3><p class="chips">${members.map(x => bchip(x)).join('')}</p>` : ''; }).join('');
  const unlock = (b.unlockedBy ?? []).map(g => (data.research[g] ?? []).map(s => bySlug.get(s)).filter(x => x && x !== b && !x.hidden)).filter(l => l.length);
  const body = `<h1>${bph(b, 'ph big')}${esc(b.name)}${gridTag(b)}${dlcBadge(b.dlc)}</h1>
<div class="hero"><div>${b.desc ? `<p class="desc">${rich(b.desc)}</p>` : ''}<table class="stats">${stats.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
${typeStats.length ? `<h3>${esc(humanize(b.type))} stats</h3><table class="stats">${typeStats.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>` : ''}</div></div>
<h2>Components</h2><p class="muted">In build order: welding fills the stacks top to bottom, grinding empties them bottom to top. ${plural(totals, 'component')} in all.</p>
<table class="data compact"><thead><tr><th data-num>#</th><th>Component</th><th data-num>Count</th><th data-num>Mass</th></tr></thead><tbody>${compRows}</tbody></table>
<p class="chips">${sum}</p>
${pairs.length || groupHtml ? '<h2>Size variants</h2>' : ''}${pairs.length ? `<h3>Same block, other grid</h3><p class="chips">${pairs.map(x => bchip(x)).join('')}</p>` : ''}${groupHtml}
${unlock.length ? `<h2>Progression</h2><p>Unlocked in survival progression by building any of:</p>${unlock.map(l => `<p class="chips">${l.map(x => bchip(x)).join('')}</p>`).join('')}` : ''}`;
  write(`block/${b.slug}/index.html`, page({ title: blockName(b), desc: b.desc || `${b.name}: ${GRID_NAME[b.grid]} block in Space Engineers.`, crumbs: [['/', 'Home'], ['/blocks/', 'Blocks'], [`/blocks/#${b.category}`, catName(b.category)], [null, b.name]], body }));
}

// ---------- compare ----------
function comparePage() {
  const head = cols => `<thead><tr><th>Block</th><th>Grid</th>${cols.map(c => `<th data-num>${c}</th>`).join('')}</tr></thead>`;
  const table = (list, cols, cells) => `<div class="tw"><table class="data sortable">${head(cols)}<tbody>${list.sort((a, b) => a.name.localeCompare(b.name) || a.grid.localeCompare(b.grid)).map(b => `<tr data-grid="${b.grid.toLowerCase()}"><td>${bchip(b)}${dlcBadge(b.dlc)}</td><td>${b.grid}</td>${cells(b).join('')}</tr>`).join('')}</tbody></table></div>`;
  const thr = shown.filter(b => b.type === 'Thrust');
  const gen = shown.filter(b => b.stats.MaxPowerOutput !== undefined && b.stats.MaxStoredPower === undefined);
  const bat = shown.filter(b => b.stats.MaxStoredPower !== undefined);
  const store = shown.filter(b => b.type === 'CargoContainer' && b.stats.inventoryL);
  const tanks = shown.filter(b => b.stats.gas && b.stats.Capacity);
  const prod = shown.filter(b => rate(b) && b.stats.classes);
  const body = `<h1>Compare</h1><p class="muted">Type-specific numbers side by side. Click a column to sort; the grid filter applies to every table.</p>${gridFilter}
<p class="toc"><a href="#thrusters">Thrusters</a> · <a href="#power">Power</a> · <a href="#batteries">Batteries</a> · <a href="#storage">Cargo</a> · <a href="#tanks">Tanks</a> · <a href="#production">Production</a></p>
<h2 id="thrusters">Thrusters</h2>${table(thr, ['Type', 'Thrust', 'Max power / fuel', 'Space', 'Atmosphere', 'Thrust/weight', 'Mass', 'PCU'], b => {
    const s = b.stats;
    return [`<td>${esc(s.ThrusterType ?? '')}</td>`, td(s.ForceMagnitude, force(s.ForceMagnitude)),
      s.fuelLps !== undefined ? td(s.fuelLps, `${litres(s.fuelLps)}/s`) : td(s.MaxPowerConsumption, power(s.MaxPowerConsumption)),
      td(s.EffectivenessAtMinInfluence ?? 1, pct(s.EffectivenessAtMinInfluence ?? 1)), td(s.EffectivenessAtMaxInfluence ?? 1, pct(s.EffectivenessAtMaxInfluence ?? 1)),
      td(s.ForceMagnitude / (b.mass * 9.81), fmt(s.ForceMagnitude / (b.mass * 9.81), 1)), td(b.mass, kg(b.mass)), td(b.pcu)];
  })}
<h2 id="power">Power producers</h2>${table(gen, ['Type', 'Max output', 'Mass', 'PCU'], b => [`<td>${esc(humanize(b.type))}</td>`, td(b.stats.MaxPowerOutput, power(b.stats.MaxPowerOutput)), td(b.mass, kg(b.mass)), td(b.pcu)])}
<h2 id="batteries">Batteries</h2>${table(bat, ['Stored', 'Max output', 'Max input', 'Mass', 'PCU'], b => [td(b.stats.MaxStoredPower, `${fmt(b.stats.MaxStoredPower, 3)} MWh`), td(b.stats.MaxPowerOutput, power(b.stats.MaxPowerOutput)), td(b.stats.RequiredPowerInput, power(b.stats.RequiredPowerInput)), td(b.mass, kg(b.mass)), td(b.pcu)])}
<h2 id="storage">Cargo containers</h2><p class="muted">Volume at the ×1 (realistic) inventory size world setting.</p>${table(store, ['Volume', 'Volume per block', 'Mass', 'PCU'], b => { const n = b.size[0] * b.size[1] * b.size[2]; return [td(b.stats.inventoryL, litres(b.stats.inventoryL)), td(b.stats.inventoryL / n, litres(b.stats.inventoryL / n)), td(b.mass, kg(b.mass)), td(b.pcu)]; })}
<h2 id="tanks">Gas tanks</h2>${table(tanks, ['Gas', 'Capacity', 'Mass', 'PCU'], b => [`<td>${esc(item(`GasProperties/${b.stats.gas}`).name)}</td>`, td(b.stats.Capacity, litres(b.stats.Capacity)), td(b.mass, kg(b.mass)), td(b.pcu)])}
<h2 id="production">Refineries and assemblers</h2>${table(prod, ['Speed', 'Efficiency', 'Power (working)', 'Inventory', 'PCU'], b => { const r = rate(b); return [td(r.speed, `×${fmt(r.speed)}`), td(r.eff, `×${fmt(r.eff)}`), td(b.stats.OperationalPowerConsumption, power(b.stats.OperationalPowerConsumption)), td(b.stats.inventoryL, b.stats.inventoryL ? litres(b.stats.inventoryL) : '—'), td(b.pcu)]; })}`;
  write('compare/index.html', page({ title: 'Compare', crumbs: [['/', 'Home'], [null, 'Compare']], desc: 'Space Engineers thrusters, power, batteries, cargo, tanks and production blocks compared.', body }));
}

// ---------- items ----------
function producerChips(bp) { const list = madeIn(bp); return list.length ? `<span class="chips">${list.map(b => bchip(b)).join('')}</span>` : '<span class="muted">—</span>'; }
function bpTable(list, { showOutputs = true } = {}) {
  if (!list.length) return '';
  return `<div class="tw"><table class="data"><thead><tr>${showOutputs ? '<th>Makes</th>' : ''}<th>Inputs</th><th data-num>Base time</th><th>Made in</th></tr></thead><tbody>${list.map(bp => `<tr>${showOutputs ? `<td>${stackChips(bp.outputs)}</td>` : ''}<td>${stackChips(bp.inputs)}</td>${td(bp.time, assemblerTime(bp))}<td>${producerChips(bp)}</td></tr>`).join('')}</tbody></table></div>`;
}
// Refining an ore: yield and throughput in each refinery (and survival kit) that takes the blueprint.
function refineTable(ore) {
  const rows = [];
  for (const bp of (uses.get(ore.key) ?? [])) {
    const input = bp.inputs.find(i => i.item === ore.key);
    for (const b of madeIn(bp)) {
      const r = rate(b, bp); if (!r) continue;
      rows.push(`<tr data-grid="${b.grid.toLowerCase()}"><td>${bchip(b)}</td><td>${bp.outputs.map(o => ichip(item(o.item), (o.amount / input.amount) * r.eff)).join('')}</td>${td((input.amount * r.speed) / bp.time, `${fmt((input.amount * r.speed) / bp.time, 2)} kg/s`)}</tr>`);
    }
  }
  return rows.length ? `<div class="tw"><table class="data sortable"><thead><tr><th>Block</th><th>Per kg of ore</th><th data-num>Ore throughput</th></tr></thead><tbody>${rows.join('')}</tbody></table></div><p class="muted small">Without upgrade modules, at ×1 refinery and assembler speed.</p>` : '<p class="muted">Not refined in any block.</p>';
}
const oreFoundOn = ore => data.planets.filter(p => !p.hidden && p.ores.some(o => o.ore === ore.subtype));
const oreInAsteroids = ore => data.voxels.some(v => v.asteroid && v.ore === ore.subtype);

function itemPage(i) {
  const stats = [
    ['Type', esc(humanize(i.type))],
    i.mass !== null && i.mass !== undefined && ['Mass', kg(i.mass)],
    i.volume !== null && i.volume !== undefined && ['Volume', litres(i.volume)],
    i.integrity !== undefined && ['Integrity', fmt(i.integrity)],
    i.dropProbability !== undefined && ['Kept when grinding a damaged block', pct(i.dropProbability)],
    i.energyDensity ? ['Energy density', `${fmt(i.energyDensity * 1000, 4)} kWh/L`] : null,
    i.capacity !== undefined && i.type === 'AmmoMagazine' && ['Rounds', fmt(i.capacity)],
    i.capacity !== undefined && i.gas && ['Capacity', `${litres(i.capacity)} ${esc(item(`GasProperties/${i.gas}`).name)}`],
    i.dlc?.length && ['DLC', dlcBadge(i.dlc)],
    ['Id', `<code>${esc(i.key)}</code>`],
    i.hidden && ['Availability', 'Not public'],
  ].filter(Boolean);
  let extra = '';
  if (i.type === 'Ore') {
    const on = oreFoundOn(i);
    extra += `<h2>Refining</h2>${refineTable(i)}<h2>Where to find it</h2><p>${on.length ? `Planets and moons: ${on.map(p => `<a href="/planets/#${esc(p.id)}">${esc(p.name)}</a>`).join(', ')}.` : 'Not placed as deposits on any planet.'} ${oreInAsteroids(i) ? 'Also found in asteroids.' : ''}</p>`;
  }
  if (i.type === 'AmmoMagazine') {
    const a = ammoById.get(i.ammo);
    extra += `<h2>Ammunition</h2><table class="stats">${ammoStats(a).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>${usersOfMagazine(i)}`;
  }
  const tool = toolByItem.get(i.key);
  if (tool && /Welder|AngleGrinder|HandDrill/.test(tool.kind)) extra += `<h2>Tool</h2><table class="stats"><tr><th>Speed</th><td>×${fmt(tool.speed)}</td></tr><tr><th>Reach</th><td>×${fmt(tool.distance)}</td></tr>${tool.harvest ? `<tr><th>Ore yield</th><td>×${fmt(tool.harvest)}</td></tr>` : ''}</table>`;
  if (i.weapon) { const w = weaponById.get(i.weapon); extra += `<h2>Weapon</h2><table class="stats"><tr><th>Ammo</th><td><span class="chips">${w.magazines.map(k => ichip(item(k))).join('')}</span></td></tr>${w.rateOfFire ? `<tr><th>Rate of fire</th><td>${fmt(w.rateOfFire)} rounds/min</td></tr>` : ''}${w.reloadMs ? `<tr><th>Reload</th><td>${fmt(w.reloadMs / 1000)} s</td></tr>` : ''}</table>`; }
  const made = makes.get(i.key) ?? [];
  if (made.length) extra += `<h2>Recipe</h2>${bpTable(made)}<p class="muted small">Base time is for one run at ×1 speed; divide by the block's speed.</p>`;
  const usedBy = uses.get(i.key) ?? [];
  if (usedBy.length && i.type !== 'Ore') extra += `<h2>Used to make</h2>${bpTable(usedBy)}`;
  if (i.type === 'Component') {
    const list = (usedIn.get(i.subtype) ?? []).sort((a, b) => b[1] - a[1]);
    extra += `<h2>Used in blocks <span class="muted small">${plural(list.length, 'block')}</span></h2>${gridFilter}<div class="tw"><table class="data sortable"><thead><tr><th>Block</th><th>Grid</th><th data-num>Count</th><th>Category</th></tr></thead><tbody>${list.map(([b, n]) => `<tr data-grid="${b.grid.toLowerCase()}"><td>${bchip(b)}${dlcBadge(b.dlc)}</td><td>${b.grid}</td>${td(n)}<td>${esc(catName(b.category))}</td></tr>`).join('')}</tbody></table></div>`;
    const crit = shown.filter(b => b.critical?.id === i.subtype && b.critical.row !== null);
    if (crit.length) extra += `<details><summary>Critical component of ${plural(crit.length, 'block')}</summary><p class="chips">${crit.map(b => bchip(b)).join('')}</p></details>`;
  }
  const section = { Component: ['/components/', 'Components'], Ore: ['/ores/', 'Ores & Ingots'], Ingot: ['/ores/', 'Ores & Ingots'], AmmoMagazine: ['/ammo/', 'Ammo'], PhysicalGunObject: ['/tools/', 'Tools'] }[i.type] ?? ['/items/', 'Items'];
  write(`item/${i.type.toLowerCase()}/${islug(i.subtype)}/index.html`, page({ title: i.name, desc: i.desc || `${i.name}: ${humanize(i.type)} in Space Engineers.`, crumbs: [['/', 'Home'], section, [null, i.name]],
    body: `<h1>${iph(i, 'ph big')}${esc(i.name)}${dlcBadge(i.dlc)}</h1><div class="hero"><div>${i.desc ? `<p class="desc">${rich(i.desc)}</p>` : ''}<table class="stats">${stats.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table></div></div>${extra}` }));
}

function componentsPage() {
  const list = I.filter(i => i.type === 'Component' && !i.hidden).sort((a, b) => a.name.localeCompare(b.name));
  const rows = list.map(i => { const bp = (makes.get(i.key) ?? [])[0]; return `<tr><td>${ichip(i)}${dlcBadge(i.dlc)}</td>${td(i.mass, kg(i.mass))}${td(i.volume, litres(i.volume))}${td(i.integrity)}<td>${bp ? stackChips(bp.inputs) : '<span class="muted">not assembled</span>'}</td>${td(bp?.time, bp ? assemblerTime(bp) : '')}${td((usedIn.get(i.subtype) ?? []).length)}</tr>`; }).join('');
  write('components/index.html', page({ title: 'Components', crumbs: [['/', 'Home'], [null, 'Components']], desc: 'Every Space Engineers component: mass, volume, integrity, assembler recipe and how many blocks use it.',
    body: `<h1>Components</h1><p class="muted">Blocks are welded from components; an assembler makes them from ingots. Base time is at ×1 assembler speed.</p><div class="tw"><table class="data sortable"><thead><tr><th>Component</th><th data-num>Mass</th><th data-num>Volume</th><th data-num>Integrity</th><th>Recipe</th><th data-num>Base time</th><th data-num>Blocks</th></tr></thead><tbody>${rows}</tbody></table></div>` }));
}

function oresPage() {
  const ores = I.filter(i => i.type === 'Ore' && !i.hidden);
  const refinery = shown.find(b => b.subtype === 'LargeRefinery') ?? shown.find(b => b.type === 'Refinery');
  const oreRows = ores.map(o => {
    const bps = (uses.get(o.key) ?? []).filter(bp => refinery && madeIn(bp).includes(refinery));
    const bp = bps[0], input = bp?.inputs.find(x => x.item === o.key), r = refinery && rate(refinery);
    const on = oreFoundOn(o);
    return `<tr><td>${ichip(o)}</td><td>${bp ? bp.outputs.map(out => ichip(item(out.item), (out.amount / input.amount) * r.eff)).join('') : '<span class="muted">—</span>'}</td>${bp ? td((input.amount * r.speed) / bp.time, `${fmt((input.amount * r.speed) / bp.time, 2)} kg/s`) : td(null)}<td>${on.map(p => `<a href="/planets/#${esc(p.id)}">${esc(p.name)}</a>`).join(', ')}${oreInAsteroids(o) ? `${on.length ? ', ' : ''}asteroids` : ''}</td></tr>`;
  }).join('');
  const ingots = I.filter(i => i.type === 'Ingot' && !i.hidden);
  const ingotRows = ingots.map(g => {
    const from = (makes.get(g.key) ?? []).flatMap(bp => bp.inputs.map(x => x.item)).filter((v, k, a) => a.indexOf(v) === k);
    const usedFor = (uses.get(g.key) ?? []).flatMap(bp => bp.outputs.map(o => o.item)).filter((v, k, a) => a.indexOf(v) === k);
    return `<tr><td>${ichip(g)}</td>${td(g.mass, kg(g.mass))}${td(g.volume, litres(g.volume))}<td><span class="chips">${from.map(k => ichip(item(k))).join('')}</span></td><td><span class="chips">${usedFor.map(k => ichip(item(k))).join('')}</span></td></tr>`;
  }).join('');
  write('ores/index.html', page({ title: 'Ores & Ingots', crumbs: [['/', 'Home'], [null, 'Ores & Ingots']], desc: 'Space Engineers ores and ingots: refinery yields, throughput and where to find each ore.',
    body: `<h1>Ores & Ingots</h1><p class="muted">Yields and throughput are for the ${refinery ? `<a href="${burl(refinery)}">${esc(refinery.name)}</a>` : 'refinery'} without upgrade modules at ×1 refinery speed. Each ore's page lists every refinery and survival kit.</p>
<h2>Ores</h2><div class="tw"><table class="data sortable"><thead><tr><th>Ore</th><th>Per kg of ore</th><th data-num>Throughput</th><th>Found on</th></tr></thead><tbody>${oreRows}</tbody></table></div>
<h2>Ingots</h2><div class="tw"><table class="data sortable"><thead><tr><th>Ingot</th><th data-num>Mass</th><th data-num>Volume</th><th>Refined from</th><th>Used for</th></tr></thead><tbody>${ingotRows}</tbody></table></div>` }));
}

function blueprintsPage() {
  // Section by class display name (Basic/Simple/Elite components share "Components"); anchors for every class id.
  const sections = new Map();
  for (const bp of BPS) { const c = bp.classes.find(c => !GAS_CLASSES.has(c) && !data.classes[c].blocks); const n = data.classes[c].name; (sections.get(n) ?? sections.set(n, { ids: new Set(), list: [] }).get(n)).list.push(bp); }
  for (const c of Object.values(data.classes)) if (sections.has(c.name)) sections.get(c.name).ids.add(c.id);
  const body = [...sections].map(([name, s]) => `${[...s.ids].map(id => `<span id="${esc(id)}"></span>`).join('')}<h2>${esc(name)} <span class="muted small">${plural(s.list.length, 'blueprint')}</span></h2>${bpTable(s.list)}`).join('');
  write('blueprints/index.html', page({ title: 'Blueprints', crumbs: [['/', 'Home'], [null, 'Blueprints']], desc: 'Every Space Engineers refinery and assembler blueprint with inputs, outputs, time and the blocks that run it.',
    body: `<h1>Blueprints</h1><p class="muted">What refineries, assemblers, survival kits and food processors make. Base time is for one run at ×1 speed; a block divides it by its speed (refinery outputs are also scaled by its material efficiency). O2/H2 generators turn ice into gas at the ratios on their own pages.</p><p class="toc">${[...sections.keys()].map(n => `<a href="#${esc([...sections.get(n).ids][0])}">${esc(n)}</a>`).join(' · ')}</p>${body}` }));
}

function ammoStats(a) {
  return [['Kind', a.kind === 'missile' ? 'Missile' : 'Projectile'], ['Speed', `${fmt(a.speed)} m/s`], ['Range', metres(a.range)],
    a.massDamage !== undefined && ['Damage to blocks', fmt(a.massDamage)], a.healthDamage !== undefined && ['Damage to characters', fmt(a.healthDamage)],
    a.headshotDamage !== undefined && ['Headshot damage', fmt(a.headshotDamage)], a.explosionDamage !== undefined && ['Explosion damage', fmt(a.explosionDamage)],
    a.explosionRadius !== undefined && ['Explosion radius', metres(a.explosionRadius)]].filter(Boolean);
}
function weaponUsers(wid) {
  return [...shown.filter(b => b.stats.weapon === wid).map(b => bchip(b)), ...I.filter(i => i.weapon === wid && !i.hidden).map(i => ichip(i))];
}
function usersOfMagazine(m) {
  const ws = data.weapons.filter(w => w.magazines.includes(m.key));
  const chips = [...new Set(ws.flatMap(w => weaponUsers(w.id)))];
  return chips.length ? `<h3>Fired by</h3><p class="chips">${chips.join('')}</p>` : '';
}
function ammoPage() {
  const mags = I.filter(i => i.type === 'AmmoMagazine' && !i.hidden).sort((a, b) => a.name.localeCompare(b.name));
  const rows = mags.map(m => {
    const a = ammoById.get(m.ammo);
    const dmg = a.kind === 'missile' ? a.explosionDamage : a.massDamage;
    const users = [...new Set(data.weapons.filter(w => w.magazines.includes(m.key)).flatMap(w => weaponUsers(w.id)))];
    return `<tr><td>${ichip(m)}${dlcBadge(m.dlc)}</td>${td(m.capacity)}${td(m.mass, kg(m.mass))}${td(m.volume, litres(m.volume))}<td>${a.kind}</td>${td(a.speed, `${fmt(a.speed)} m/s`)}${td(a.range, metres(a.range))}${td(dmg)}${td(a.healthDamage)}<td><span class="chips">${users.join('')}</span></td></tr>`;
  }).join('');
  write('ammo/index.html', page({ title: 'Ammo', crumbs: [['/', 'Home'], [null, 'Ammo']], desc: 'Space Engineers ammunition: magazine sizes, speed, range, damage and the weapons that fire them.',
    body: `<h1>Ammo</h1><p class="muted">Block damage is per projectile (missiles: explosion damage). Character damage applies to engineers.</p><div class="tw"><table class="data sortable"><thead><tr><th>Magazine</th><th data-num>Rounds</th><th data-num>Mass</th><th data-num>Volume</th><th>Kind</th><th data-num>Speed</th><th data-num>Range</th><th data-num>Block dmg</th><th data-num>Character dmg</th><th>Fired by</th></tr></thead><tbody>${rows}</tbody></table></div>` }));
}

function toolsPage() {
  const guns = I.filter(i => i.type === 'PhysicalGunObject' && !i.hidden);
  const toolRows = guns.filter(i => toolByItem.has(i.key) && /Welder|AngleGrinder|HandDrill/.test(toolByItem.get(i.key).kind)).map(i => {
    const t = toolByItem.get(i.key), bp = (makes.get(i.key) ?? [])[0];
    return `<tr><td>${ichip(i)}</td><td>${esc(humanize(t.kind.replace('AngleGrinder', 'Grinder')))}</td>${td(t.speed, `×${fmt(t.speed)}`)}${td(t.distance, `×${fmt(t.distance)}`)}${td(t.harvest ?? 1, `×${fmt(t.harvest ?? 1)}`)}${td(i.mass, kg(i.mass))}<td>${bp ? stackChips(bp.inputs) : '—'}</td></tr>`;
  }).join('');
  const weaponRows = guns.filter(i => i.weapon).map(i => {
    const w = weaponById.get(i.weapon);
    return `<tr><td>${ichip(i)}</td><td><span class="chips">${w.magazines.map(k => ichip(item(k))).join('')}</span></td>${td(w.rateOfFire, w.rateOfFire ? `${fmt(w.rateOfFire)}/min` : '—')}${td(w.reloadMs === null ? null : w.reloadMs / 1000, `${fmt((w.reloadMs ?? 0) / 1000)} s`)}${td(i.mass, kg(i.mass))}</tr>`;
  }).join('');
  write('tools/index.html', page({ title: 'Tools', crumbs: [['/', 'Home'], [null, 'Tools']], desc: 'Space Engineers hand tools and hand weapons: welder, grinder and drill tiers, guns and launchers.',
    body: `<h1>Tools</h1><p class="muted">Hand tools come in four tiers; speed, reach and ore yield multiply the base tool.</p>
<h2>Hand tools</h2><div class="tw"><table class="data sortable"><thead><tr><th>Tool</th><th>Kind</th><th data-num>Speed</th><th data-num>Reach</th><th data-num>Ore yield</th><th data-num>Mass</th><th>Recipe</th></tr></thead><tbody>${toolRows}</tbody></table></div>
<h2>Hand weapons</h2><div class="tw"><table class="data sortable"><thead><tr><th>Weapon</th><th>Ammo</th><th data-num>Rate of fire</th><th data-num>Reload</th><th data-num>Mass</th></tr></thead><tbody>${weaponRows}</tbody></table></div>` }));
}

const OTHER_TYPES = ['ConsumableItem', 'OxygenContainerObject', 'GasContainerObject', 'GasProperties', 'Datapad', 'Package', 'PhysicalObject', 'SeedItem', 'TreeObject'];
function itemsPage() {
  const known = new Set(['Component', 'Ore', 'Ingot', 'AmmoMagazine', 'PhysicalGunObject', ...OTHER_TYPES]);
  for (const i of I) if (!known.has(i.type)) throw new Error(`item type ${i.type} has no listing; add it to OTHER_TYPES`);
  const sections = OTHER_TYPES.map(t => {
    const list = I.filter(i => i.type === t && !i.hidden).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) return '';
    return `<h2 id="${t.toLowerCase()}">${esc(humanize(t.replace(/Object$/, '')))}</h2><div class="tw"><table class="data sortable"><thead><tr><th>Item</th><th data-num>Mass</th><th data-num>Volume</th><th>Description</th></tr></thead><tbody>${list.map(i => `<tr><td>${ichip(i)}${dlcBadge(i.dlc)}</td>${td(i.mass, kg(i.mass))}${td(i.volume, i.volume === null ? '—' : litres(i.volume))}<td class="small">${esc((i.desc || '').split('\n')[0])}</td></tr>`).join('')}</tbody></table></div>`;
  }).join('');
  write('items/index.html', page({ title: 'Items', crumbs: [['/', 'Home'], [null, 'Items']], desc: 'Other Space Engineers items: consumables, food, bottles, gases, datapads and packages.',
    body: `<h1>Items</h1><p class="muted">Everything that isn't a component, ore, ingot, ammo or tool. See also <a href="/components/">Components</a>, <a href="/ores/">Ores & Ingots</a>, <a href="/ammo/">Ammo</a> and <a href="/tools/">Tools</a>.</p>${sections}` }));
}

function planetsPage() {
  const list = data.planets.filter(p => !p.hidden);
  const secs = list.map(p => {
    const stats = [['Surface gravity', p.gravity === null ? '—' : `${fmt(p.gravity)} g`], ['Atmosphere', p.atmosphere ? `yes${p.density !== null ? ` · density ${fmt(p.density)}` : ''}` : 'none'],
      ['Breathable', p.breathable ? `<span class="yes">yes</span>${p.oxygen !== null ? ` · ${pct(p.oxygen)} oxygen` : ''}` : '<span class="no">no</span>'],
      p.wind !== null && ['Max wind speed', `${fmt(p.wind)} m/s`], p.temperature && ['Surface temperature', esc(humanize(p.temperature))], p.difficulty && ['Difficulty', esc(p.difficulty)]].filter(Boolean);
    const ores = p.ores.map(o => `<tr><td>${ichip(item(`Ore/${o.ore}`))}</td>${td(o.minDepth, metres(o.minDepth))}${td(o.maxDepth, metres(o.maxDepth))}${td(o.deposits)}</tr>`).join('');
    return `<section class="planet" id="${esc(p.id)}"><h2><a href="#${esc(p.id)}">${esc(p.name)}</a></h2><table class="stats">${stats.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
${ores ? `<h3>Ore deposits</h3><table class="data compact sortable"><thead><tr><th>Ore</th><th data-num>Shallowest</th><th data-num>Deepest</th><th data-num>Deposit kinds</th></tr></thead><tbody>${ores}</tbody></table>` : ''}</section>`;
  }).join('');
  write('planets/index.html', page({ title: 'Planets', crumbs: [['/', 'Home'], [null, 'Planets']], desc: 'Space Engineers planets and moons: gravity, atmosphere, oxygen and ore depths.',
    body: `<h1>Planets</h1><p class="muted">From the planet generator definitions. Ore depths are how far below the surface the generator places each deposit kind, in metres; asteroids carry every ore including platinum and uranium.</p><p class="toc">${list.map(p => `<a href="#${esc(p.id)}">${esc(p.name)}</a>`).join(' · ')}</p>${secs}` }));
}

function home() {
  const cards = [['/blocks/', 'Blocks', `${shown.length} blocks`], ['/compare/', 'Compare', 'thrust, power, storage'], ['/components/', 'Components', `${I.filter(i => i.type === 'Component' && !i.hidden).length} components`],
    ['/ores/', 'Ores & Ingots', 'refinery yields'], ['/blueprints/', 'Blueprints', `${BPS.length} recipes`], ['/ammo/', 'Ammo', `${I.filter(i => i.type === 'AmmoMagazine' && !i.hidden).length} magazines`],
    ['/tools/', 'Tools', 'tools and hand weapons'], ['/items/', 'Items', 'food, bottles, more'], ['/planets/', 'Planets', `${data.planets.filter(p => !p.hidden).length} planets and moons`]];
  const tiles = CATS.map(c => `<a class="tile" href="/blocks/#${c.id}">${ph(c.name, catHue(c.id), 'ph big')}<span>${esc(c.name)}</span><span class="muted small">${shown.filter(b => b.category === c.id).length}</span></a>`).join('');
  write('index.html', page({ title: 'Home', desc: 'An ad-free Space Engineers reference generated from the game files.',
    body: `<div class="welcome"><img class="logo" src="/favicon.svg" alt=""><h1>Space Engineers Wiki</h1><p>An ad-free reference generated straight from the game's definition files (build ${esc(data.build)}): every block for large and small grids, components, ores and refining, blueprints, ammunition, tools and planets.</p>
<input id="bigq" type="search" placeholder="Search blocks, components, ores…" autocomplete="off"></div>
<ul class="cards">${cards.map(([h, l, s]) => `<li><a href="${h}"><b>${l}</b><span class="muted">${s}</span></a></li>`).join('')}</ul>
<h2>Block categories</h2><div class="grid">${tiles}</div>` }));
}

function searchIndex() {
  const idx = [];
  for (const b of B) idx.push({ n: blockName(b), i: `${b.subtype} ${b.type}`, t: 'Block', u: burl(b), h: b.hidden ? 1 : 0 });
  for (const i of I) idx.push({ n: i.name, i: `${i.subtype} ${i.type}`, t: humanize(i.type === 'PhysicalGunObject' ? 'Tool' : i.type === 'GasProperties' ? 'Gas' : i.type), u: iurl(i), h: i.hidden ? 1 : 0 });
  for (const p of data.planets.filter(p => !p.hidden)) idx.push({ n: p.name, i: `${p.id} planet`, t: 'Planet', u: `/planets/#${p.id}`, h: 0 });
  for (const c of CATS) idx.push({ n: `${c.name} blocks`, i: c.id, t: 'Category', u: `/blocks/#${c.id}`, h: 0 });
  for (const [h, l] of NAV) idx.push({ n: l, i: h, t: 'Page', u: h, h: 0 });
  fs.writeFileSync(path.join(OUT, 'search.json'), JSON.stringify(idx));
}

// ---------- run ----------
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
for (const f of ['base.css', 'style.css', 'app.js']) fs.copyFileSync(path.join(ROOT, 'gen', f), path.join(OUT, 'assets', f));
fs.copyFileSync(path.join(ROOT, 'assets/icon.svg'), path.join(OUT, 'favicon.svg'));
home(); blocksIndex(); for (const b of B) blockPage(b); comparePage(); componentsPage(); oresPage(); blueprintsPage(); ammoPage(); toolsPage(); itemsPage(); planetsPage();
for (const i of I) itemPage(i);
searchIndex();
write('wikis/index.html', page({ title: 'Wikis', desc: 'The other self-hosted game wikis', crumbs: [['/', 'Home'], [null, 'Wikis']], body: wikisBody('space-engineers') }));
write('404.html', page({ title: 'Not found', body: `<section class="notfound"><h1>Not found</h1><p>${ph('404', 30, 'ph huge')}</p><p>That block was ground down to components. Try the search above, or go <a href="/">home</a>.</p></section>` }));
console.log(`site: ${pages} pages (${B.length} blocks, ${I.length} items) → ${OUT}`);

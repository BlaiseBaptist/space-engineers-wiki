// Reads the Space Engineers Dedicated Server definitions (Content/Data: *.sbc XML + Localization/MyTexts.resx)
// and writes build/data.json for gen/gen.mjs.
// Usage: node dumper/dump.mjs [data dir=vendor/se1] [out=build/data.json]
// Fails loudly on anything it can't place (unknown component, item or blueprint references, duplicate ids,
// unnamed DLCs) instead of silently dropping it.
import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, parseAttributeValue: false, trimValues: true, isArray: (name, jpath, leaf, isAttr) => !isAttr });
export const parseXml = text => parser.parse(text);

// ---------- XML helpers (every element is an array because of isArray) ----------
const one = (n, tag) => n?.[tag]?.[0];
export function txt(n, tag) {
  const v = tag === undefined ? n : one(n, tag);
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && '#text' in v) return String(v['#text']);
  if (typeof v === 'object' && !Object.keys(v).some(k => !k.startsWith('@'))) return '';
  return undefined;
}
function num(n, tag) {
  const s = txt(n, tag);
  if (s === undefined || s === '') return undefined;
  const v = Number(s);
  if (!Number.isFinite(v)) throw new Error(`<${tag}> is not a number: ${JSON.stringify(s)}`);
  return v;
}
const bool = (n, tag) => { const s = txt(n, tag); return s === undefined ? undefined : s.trim().toLowerCase() === 'true'; };
const attr = (n, a) => n?.[`@${a}`];
const strip = t => String(t ?? '').replace(/^MyObjectBuilder_/, '');
// <Id><TypeId/><SubtypeId/></Id> or <Id Type="" Subtype=""/>
export function idOf(n, tag = 'Id') {
  const id = one(n, tag);
  if (!id) return null;
  if (attr(id, 'Type') !== undefined || attr(id, 'Subtype') !== undefined) return { type: strip(attr(id, 'Type')), subtype: attr(id, 'Subtype') ?? '' };
  return { type: strip(txt(id, 'TypeId')), subtype: txt(id, 'SubtypeId') ?? '' };
}
const vec = (n, tag) => { const v = one(n, tag); if (!v) return undefined; const g = k => Number(attr(v, k) ?? attr(v, k.toUpperCase()) ?? txt(v, k.toUpperCase()) ?? txt(v, k)); return [g('x'), g('y'), g('z')]; };

// ---------- localization ----------
export function readResx(text) {
  const x = parseXml(text);
  const out = {};
  for (const d of x.root?.[0]?.data ?? []) if (!attr(d, 'type') && !attr(d, 'mimetype')) out[attr(d, 'name')] = txt(d, 'value') ?? '';
  return out;
}

// ---------- reading ----------
function sbcFiles(dir) {
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sbc')).map(f => path.join(dir, f));
  const cubes = path.join(dir, 'CubeBlocks');
  if (!fs.existsSync(cubes)) throw new Error(`${cubes} is missing`);
  return [...files, ...fs.readdirSync(cubes).filter(f => f.endsWith('.sbc')).map(f => path.join(cubes, f))].sort();
}

// Root sections we read: section tag → entry tag.
const SECTIONS = {
  CubeBlocks: 'Definition', Components: 'Component', PhysicalItems: 'PhysicalItem', AmmoMagazines: 'AmmoMagazine', Blueprints: 'Blueprint',
  BlueprintClasses: 'Class', BlueprintClassEntries: 'Entry', CategoryClasses: 'Category', BlockVariantGroups: 'BlockVariantGroup',
  Ammos: 'Ammo', Weapons: 'Weapon', HandItems: 'HandItem', ResearchBlocks: 'ResearchBlock', ResearchGroups: 'ResearchGroup',
  PlanetGeneratorDefinitions: 'PlanetGeneratorDefinition', VoxelMaterials: 'VoxelMaterial', GasProperties: 'Gas',
};
export function collect(dir) {
  const raw = Object.fromEntries(Object.keys(SECTIONS).map(k => [k, []]));
  for (const f of sbcFiles(dir)) {
    const x = parseXml(fs.readFileSync(f, 'utf8'));
    const root = x.Definitions?.[0];
    if (!root) throw new Error(`${f}: no <Definitions> root`);
    for (const [sec, entry] of Object.entries(SECTIONS)) for (const s of root[sec] ?? []) for (const e of s[entry] ?? []) raw[sec].push({ ...e, _file: path.relative(dir, f) });
    for (const d of root.Definition ?? []) if (attr(d, 'xsi:type') === 'PlanetGeneratorDefinition') raw.PlanetGeneratorDefinitions.push({ ...d, _file: path.relative(dir, f) });
  }
  return raw;
}

// ---------- what we keep from each block type ----------
// Scalar fields copied into block.stats (numbers stay numbers). gen.mjs knows how to label each one.
const STAT_FIELDS = ['ThrusterType', 'ForceMagnitude', 'MaxPowerConsumption', 'MinPowerConsumption', 'MinPlanetaryInfluence', 'MaxPlanetaryInfluence',
  'EffectivenessAtMinInfluence', 'EffectivenessAtMaxInfluence', 'NeedsAtmosphereForInfluence', 'SlowdownFactor',
  'MaxPowerOutput', 'MaxStoredPower', 'RequiredPowerInput', 'OperationalPowerConsumption', 'StandbyPowerConsumption', 'IdlePowerConsumption',
  'PowerInput', 'PowerInputIdle', 'PowerInputLasing', 'PowerConsumptionIdle', 'PowerConsumptionMoving', 'BasePowerInput', 'ConsumptionPower',
  'Capacity', 'InventoryMaxVolume', 'RefineSpeed', 'MaterialEfficiency', 'AssemblySpeed', 'IceConsumptionPerSecond', 'FuelCapacity',
  'MaxBroadcastRadius', 'MaxRange', 'MaximumRange', 'MaxRangeMeters', 'MaxJumpDistance', 'MaxJumpMass', 'PowerNeededForJump',
  'LightRadius', 'OpeningSpeed', 'MaxForceMagnitude', 'SensorRadius', 'CutOutRadius', 'ExplosionRadius', 'WarheadExplosionDamage',
  'OxygenCapacity', 'VentilationCapacityPerSecond', 'MinGravityAcceleration', 'MaxGravityAcceleration', 'MinRadius', 'MaxRadius',
  'RotationSpeed', 'ElevationSpeed', 'MaxSafeZoneRadius', 'MaxSafeZonePowerDrainkW', 'MaxBroadcastPowerDrainkW', 'Strength', 'OptimalWindSpeed',
  'LeakPercent', 'DragCoefficient', 'VirtualMass', 'MaxVirtualMass', 'MaxSteer', 'PropulsionForce', 'MaxHeight', 'MinHeight', 'Maximum'];
const GRID_M = { Large: 2.5, Small: 0.5 };

const DLC_KEYS = { Economy: 'DisplayName_DLC_EconomyExpansion', Signal: 'DisplayName_DLC_DecorativeBlocks4' };

export function dump(dir) {
  const T = readResx(fs.readFileSync(path.join(dir, 'Localization/MyTexts.resx'), 'utf8'));
  const unresolved = new Set();
  const quirks = [];
  // DisplayName/Description values are resx keys; a few are literal text.
  const tr = key => {
    if (key === undefined || key === null || key === '') return '';
    if (key in T) return T[key];
    if (!/^(DisplayName|Description)_\w+$/.test(key)) return key; // literal text
    // Missing keys: descriptions stay empty, names fall back to the key's words (DisplayName_Block_LightArmorPanel → Light Armor Panel).
    unresolved.add(key);
    if (key.startsWith('Description_')) return '';
    return key.replace(/^DisplayName_(Block|BlockGroup|Item)?_?/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
  };
  const raw = collect(dir);
  const build = fs.existsSync(path.join(dir, 'BUILDID')) ? fs.readFileSync(path.join(dir, 'BUILDID'), 'utf8').trim() : 'unknown';
  const keyOf = id => `${id.type}/${id.subtype}`;
  const uniq = (list, what) => {
    const m = new Map();
    for (const e of list) { if (m.has(e.key)) throw new Error(`duplicate ${what} ${e.key} (${m.get(e.key)._file} and ${e._file})`); m.set(e.key, e); }
    return m;
  };

  // ---- DLCs ----
  const dlcs = {};
  const dlcName = id => {
    if (!(id in dlcs)) {
      const k = [DLC_KEYS[id], `DisplayName_DLC_${id}`, `DisplayName_DLC_${id}DLC`].find(k => k && k in T);
      if (!k) throw new Error(`no English name for DLC ${id}; add it to DLC_KEYS`);
      dlcs[id] = T[k];
    }
    return id;
  };

  // ---- gases ----
  const gases = {};
  for (const g of raw.GasProperties) { const id = idOf(g); gases[id.subtype] = { id: id.subtype, name: tr(txt(g, 'DisplayName')), energyDensity: num(g, 'EnergyDensity') ?? 0 }; }

  // ---- items (components, ores, ingots, magazines, tools, consumables…) ----
  const itemList = [];
  for (const [sec, kind] of [['Components', 'Component'], ['PhysicalItems', null], ['AmmoMagazines', 'AmmoMagazine']]) for (const e of raw[sec]) {
    const id = idOf(e);
    if (!id?.type) throw new Error(`${e._file}: ${sec} entry without an Id`);
    if (kind && id.type !== kind) throw new Error(`${e._file}: ${keyOf(id)} in <${sec}> is not a ${kind}`);
    const it = {
      key: keyOf(id), type: id.type, subtype: id.subtype, name: tr(txt(e, 'DisplayName')) || id.subtype, desc: tr(txt(e, 'Description')),
      mass: num(e, 'Mass'), volume: num(e, 'Volume'), hidden: bool(e, 'Public') === false, _file: e._file,
    };
    if (id.type === 'Component') Object.assign(it, { integrity: num(e, 'MaxIntegrity'), dropProbability: num(e, 'DropProbability') });
    if (id.type === 'AmmoMagazine') { it.capacity = num(e, 'Capacity'); it.ammo = attr(one(e, 'AmmoDefinitionId'), 'Subtype'); }
    const w = one(e, 'WeaponDefinitionId'); if (w) it.weapon = attr(w, 'Subtype');
    if (id.type === 'OxygenContainerObject' || id.type === 'GasContainerObject') { it.capacity = num(e, 'Capacity'); it.gas = idOf(e, 'StoredGasId')?.subtype; }
    const dlc = (e.DLC ?? []).map(d => txt(d)).filter(Boolean); if (dlc.length) it.dlc = dlc.map(dlcName);
    itemList.push(it);
  }
  // Gases are referenced like items (fuels, bottle contents, blueprint results), so they get entries too.
  for (const g of Object.values(gases)) itemList.push({ key: `GasProperties/${g.id}`, type: 'GasProperties', subtype: g.id, name: g.name || g.id, desc: '', mass: null, volume: null, hidden: false, energyDensity: g.energyDensity });
  const items = uniq(itemList, 'item');
  const needItem = (key, where) => { if (!items.has(key)) throw new Error(`${where} refers to unknown item ${key}`); return key; };

  // ---- blocks ----
  const blockList = raw.CubeBlocks.map(d => {
    const id = idOf(d);
    if (!id?.type) throw new Error(`${d._file}: block without an Id`);
    const grid = txt(d, 'CubeSize');
    if (!GRID_M[grid]) throw new Error(`${d._file}: ${keyOf(id)} has CubeSize ${grid}`);
    const size = vec(d, 'Size') ?? [1, 1, 1];
    const comps = (one(d, 'Components')?.Component ?? []).map(c => ({ id: attr(c, 'Subtype'), count: Number(attr(c, 'Count')) }));
    for (const c of comps) { needItem(`Component/${c.id}`, `${d._file}: ${keyOf(id)}`); if (!(c.count > 0)) throw new Error(`${keyOf(id)}: bad count for ${c.id}`); }
    const crit = one(d, 'CriticalComponent');
    let critical = null;
    if (crit) {
      // Index counts occurrences of that subtype in the component list.
      const sub = attr(crit, 'Subtype'), idx = Number(attr(crit, 'Index') ?? 0);
      const rows = comps.map((c, i) => [c, i]).filter(([c]) => c.id === sub);
      // A few definitions point past the last occurrence (Index="1" with one stack) or name a component the block
      // doesn't use; keep the subtype without a row and list the oddity in data.quirks.
      if (!rows[idx]) quirks.push(`${keyOf(id)}: critical component ${sub}#${idx} is not in its component list`);
      critical = { id: sub, row: rows[idx]?.[1] ?? null };
    }
    const stats = {};
    for (const f of STAT_FIELDS) {
      const s = txt(d, f);
      if (s === undefined || s === '') continue;
      stats[f] = /^(true|false)$/i.test(s) ? s.toLowerCase() === 'true' : Number.isFinite(Number(s)) ? Number(s) : s;
    }
    const inv = vec(d, 'InventorySize');
    const type = id.type;
    // InventoryMaxVolume (m³) caps the inventory when present; otherwise InventorySize's box does.
    if (stats.InventoryMaxVolume !== undefined) stats.inventoryL = stats.InventoryMaxVolume * 1000;
    else if (inv && inv.every(Number.isFinite)) stats.inventoryL = inv[0] * inv[1] * inv[2] * 1000;
    // Cargo containers without an explicit InventorySize hold their own bounding box.
    if (stats.inventoryL === undefined && type === 'CargoContainer') stats.inventoryL = size.reduce((a, s) => a * s * GRID_M[grid], 1) * 1000;
    delete stats.InventoryMaxVolume;
    const classes = (one(d, 'BlueprintClasses')?.Class ?? []).map(c => txt(c));
    if (classes.length) stats.classes = classes;
    const gas = idOf(d, 'StoredGasId'); if (gas) stats.gas = gas.subtype;
    const fuel = one(d, 'FuelConverter');
    if (fuel) {
      const g = idOf(fuel, 'FuelId').subtype, eff = num(fuel, 'Efficiency') ?? 1;
      if (!gases[g]) throw new Error(`${keyOf(id)}: unknown fuel gas ${g}`);
      stats.fuel = g;
      if (gases[g].energyDensity && stats.MaxPowerConsumption) stats.fuelLps = stats.MaxPowerConsumption / gases[g].energyDensity / eff;
    }
    const fuels = (one(d, 'FuelInfos')?.FuelInfo ?? []).map(f => needItem(keyOf(idOf(f)), keyOf(id)));
    if (fuels.length) stats.fuels = fuels;
    const produced = (one(d, 'ProducedGases')?.GasInfo ?? []).map(g => ({ gas: idOf(g).subtype, ratio: num(g, 'IceToGasRatio') }));
    if (produced.length) stats.produces = produced;
    const og = txt(d, 'ProducedGas'); if (og) stats.produces = [{ gas: idOf(d, 'ProducedGas')?.subtype ?? og }];
    const ups = (one(d, 'Upgrades')?.MyUpgradeModuleInfo ?? []).map(u => ({ type: txt(u, 'UpgradeType'), modifier: num(u, 'Modifier'), how: txt(u, 'ModifierType') }));
    if (ups.length) stats.upgrades = ups;
    const field = vec(d, 'MaxFieldSize'); if (field) stats.maxField = field;
    const w = one(d, 'WeaponDefinitionId'); if (w) stats.weapon = attr(w, 'Subtype');
    const dlc = (d.DLC ?? []).map(x => txt(x)).filter(Boolean).map(dlcName);
    const mass = comps.reduce((a, c) => a + items.get(`Component/${c.id}`).mass * c.count, 0);
    const integrity = comps.reduce((a, c) => a + (items.get(`Component/${c.id}`).integrity ?? 0) * c.count, 0);
    return {
      key: keyOf(id), type, subtype: id.subtype, name: tr(txt(d, 'DisplayName')) || id.subtype, desc: tr(txt(d, 'Description')),
      grid, size, dims: size.map(s => s * GRID_M[grid]), components: comps, critical, mass: +mass.toFixed(3), integrity,
      pcu: num(d, 'PCU') ?? null, buildTime: num(d, 'BuildTimeSeconds') ?? null, pair: txt(d, 'BlockPairName') || null,
      dlc, hidden: bool(d, 'Public') === false, gui: bool(d, 'GuiVisible') !== false, stats, _file: d._file,
    };
  });
  const blocks = uniq(blockList, 'block');
  // URL slugs: the SubtypeId (TypeId when it is empty) when that is unique, else Type-Subtype.
  const base = b => (b.subtype || b.type).toLowerCase();
  const count = new Map();
  for (const b of blocks.values()) count.set(base(b), (count.get(base(b)) ?? 0) + 1);
  const slugs = new Set();
  for (const b of blocks.values()) {
    b.slug = (count.get(base(b)) === 1 ? b.subtype || b.type : `${b.type}-${b.subtype || 'default'}`).replace(/[^A-Za-z0-9_.-]/g, '_');
    if (slugs.has(b.slug.toLowerCase())) throw new Error(`block slug ${b.slug} is not unique`);
    slugs.add(b.slug.toLowerCase());
  }

  // ---- categories ----
  const categories = [];
  const blockCat = new Map();
  for (const c of raw.CategoryClasses) {
    const name = txt(c, 'Name') ?? '';
    if (!/^Section1_Position(2_Armorblocks|3_)/.test(name)) continue;
    const ids = (one(c, 'ItemIds')?.string ?? []).map(s => txt(s).replace(/\(null\)$/, ''));
    const cat = { id: name.replace(/^Section1_Position\d_/, '').toLowerCase(), name: tr(txt(c, 'DisplayName')), ids: new Set(ids), loose: ids };
    categories.push(cat);
  }
  if (!categories.length) throw new Error('no block categories found in BlockCategories.sbc');
  for (const b of blocks.values()) {
    let cats = categories.filter(c => c.ids.has(b.key));
    if (!cats.length) cats = categories.filter(c => c.loose.some(i => i && b.key.includes(i)));
    b.categories = cats.map(c => c.id);
    b.category = cats[0]?.id ?? 'other';
  }
  const catOut = [...categories.map(c => ({ id: c.id, name: c.name })), { id: 'other', name: 'Other' }];

  // ---- variant groups, size pairs, research ----
  const groups = raw.BlockVariantGroups.map(g => {
    const id = idOf(g);
    const members = (one(g, 'Blocks')?.Block ?? []).map(x => `${strip(attr(x, 'Type'))}/${attr(x, 'Subtype') ?? ''}`).filter(k => {
      if (!blocks.has(k)) { quirks.push(`variant group ${id.subtype} lists unknown block ${k}`); return false; }
      return true;
    });
    return { id: id.subtype, name: tr(txt(g, 'DisplayName')) || id.subtype, desc: tr(txt(g, 'Description')), blocks: members.map(k => blocks.get(k).slug) };
  });
  for (const g of groups) for (const s of g.blocks) { const b = [...blocks.values()].find(x => x.slug === s); (b.groups ??= []).push(g.id); }
  const research = {};
  for (const g of raw.ResearchGroups) research[idOf(g).subtype] = (one(g, 'Members')?.BlockId ?? []).map(x => `${strip(attr(x, 'Type'))}/${attr(x, 'Subtype') ?? ''}`).filter(k => blocks.has(k)).map(k => blocks.get(k).slug);
  for (const r of raw.ResearchBlocks) {
    const k = keyOf(idOf(r)), b = blocks.get(k);
    if (!b) { quirks.push(`research entry for unknown block ${k}`); continue; }
    const gs = (one(r, 'UnlockedByGroups')?.GroupSubtype ?? []).map(x => txt(x));
    for (const g of gs) if (!(g in research)) throw new Error(`${k} is unlocked by unknown research group ${g}`);
    b.unlockedBy = gs;
  }

  // ---- blueprints ----
  const stack = (list, where) => list.map(i => ({ item: needItem(`${strip(attr(i, 'TypeId'))}/${attr(i, 'SubtypeId')}`, where), amount: Number(attr(i, 'Amount')) }));
  const bpList = raw.Blueprints.map(e => {
    const id = idOf(e);
    const where = `blueprint ${id.subtype}`;
    const inputs = stack(one(e, 'Prerequisites')?.Item ?? [], where);
    const outputs = one(e, 'Result') ? stack([one(e, 'Result')], where) : stack(one(e, 'Results')?.Item ?? [], where);
    if (!outputs.length) throw new Error(`${where} has no result`);
    return { key: id.subtype, id: id.subtype, name: tr(txt(e, 'DisplayName')), inputs, outputs, time: num(e, 'BaseProductionTimeInSeconds'), hidden: bool(e, 'Public') === false, classes: [], _file: e._file };
  });
  const bps = uniq(bpList, 'blueprint');
  const classes = {};
  for (const c of raw.BlueprintClasses) { const id = idOf(c); classes[id.subtype] = { id: id.subtype, name: tr(txt(c, 'DisplayName')) || id.subtype }; }
  for (const e of raw.BlueprintClassEntries) {
    const cls = attr(e, 'Class'), bp = attr(e, 'BlueprintSubtypeId');
    if (!classes[cls]) throw new Error(`class entry for unknown class ${cls}`);
    if (bp.includes('/')) { classes[cls].blocks = true; continue; } // build-planner classes list blocks, not blueprints
    if (!bps.has(bp)) { quirks.push(`class ${cls} lists unknown blueprint ${bp}`); continue; }
    const b = bps.get(bp);
    if (!b.classes.includes(cls)) b.classes.push(cls);
  }
  for (const b of blocks.values()) for (const c of b.stats.classes ?? []) if (!classes[c]) throw new Error(`${b.key} uses unknown blueprint class ${c}`);

  // ---- ammo, weapons, tools ----
  const ammos = raw.Ammos.map(a => {
    const id = idOf(a), bp = one(a, 'BasicProperties'), pp = one(a, 'ProjectileProperties'), mp = one(a, 'MissileProperties');
    const kind = /Missile/.test(attr(a, 'xsi:type') ?? '') ? 'missile' : 'projectile';
    return {
      id: id.subtype, kind, speed: num(bp, 'DesiredSpeed'), range: num(bp, 'MaxTrajectory'), explosive: bool(bp, 'IsExplosive') ?? false,
      ...(pp ? { massDamage: num(pp, 'ProjectileMassDamage'), healthDamage: num(pp, 'ProjectileHealthDamage'), headshotDamage: num(pp, 'ProjectileHeadShotDamage') } : {}),
      ...(mp ? { explosionDamage: num(mp, 'MissileExplosionDamage'), explosionRadius: num(mp, 'MissileExplosionRadius'), missileMass: num(mp, 'MissileMass') } : {}),
    };
  });
  const ammoIds = new Set(ammos.map(a => a.id));
  for (const it of items.values()) if (it.type === 'AmmoMagazine' && !ammoIds.has(it.ammo)) throw new Error(`${it.key} fires unknown ammo ${it.ammo}`);
  const weapons = raw.Weapons.map(w => {
    const id = idOf(w);
    const mags = (one(w, 'AmmoMagazines')?.AmmoMagazine ?? []).map(m => needItem(`AmmoMagazine/${attr(m, 'Subtype')}`, `weapon ${id.subtype}`));
    const rof = attr(one(w, 'ProjectileAmmoData'), 'RateOfFire') ?? attr(one(w, 'MissileAmmoData'), 'RateOfFire');
    return { id: id.subtype, magazines: mags, rateOfFire: rof === undefined ? null : Number(rof), reloadMs: num(w, 'ReloadTime') ?? null, damageMultiplier: num(w, 'DamageMultiplier') ?? null };
  });
  const weaponIds = new Set(weapons.map(w => w.id));
  for (const x of [...blocks.values(), ...items.values()]) { const w = x.stats?.weapon ?? x.weapon; if (w && !weaponIds.has(w)) throw new Error(`${x.key} uses unknown weapon ${w}`); }
  const tools = raw.HandItems.map(h => {
    const id = idOf(h), item = idOf(h, 'PhysicalItemId');
    return { id: id.subtype, kind: id.type, item: item ? needItem(keyOf(item), `hand item ${id.subtype}`) : null, speed: num(h, 'SpeedMultiplier') ?? 1, distance: num(h, 'DistanceMultiplier') ?? 1, harvest: num(h, 'HarvestRatioMultiplier') ?? null };
  });

  // ---- ores: voxel materials and planets ----
  const voxels = {};
  for (const v of raw.VoxelMaterials) {
    const id = idOf(v), ore = txt(v, 'MinedOre');
    voxels[id.subtype] = { id: id.subtype, ore: ore ?? null, ratio: num(v, 'MinedOreRatio') ?? 1, asteroid: (num(v, 'AsteroidGeneratorSpawnProbabilityMultiplier') ?? 1) > 0 && v._file.includes('asteroids'), rare: bool(v, 'IsRare') ?? false };
    if (ore) needItem(`Ore/${ore}`, `voxel material ${id.subtype}`);
  }
  const planets = raw.PlanetGeneratorDefinitions.map(p => {
    const id = idOf(p), atm = one(p, 'Atmosphere');
    const ores = {};
    for (const o of one(p, 'OreMappings')?.Ore ?? []) {
      const vm = attr(o, 'Type'), v = voxels[vm];
      if (!v) throw new Error(`planet ${id.subtype} maps unknown voxel material ${vm}`);
      if (!v.ore) continue;
      const start = Number(attr(o, 'Start')), depth = Number(attr(o, 'Depth'));
      const cur = ores[v.ore] ??= { ore: v.ore, minDepth: start, maxDepth: start + depth, deposits: 0 };
      cur.minDepth = Math.min(cur.minDepth, start); cur.maxDepth = Math.max(cur.maxDepth, start + depth); cur.deposits++;
    }
    return {
      id: id.subtype, name: tr(txt(p, 'DisplayName')) || id.subtype, hidden: bool(p, 'Public') === false || /ModExamples/.test(p._file),
      gravity: num(p, 'SurfaceGravity') ?? null, atmosphere: bool(p, 'HasAtmosphere') ?? false,
      breathable: atm ? bool(atm, 'Breathable') ?? false : false, oxygen: atm ? num(atm, 'OxygenDensity') ?? null : null, density: atm ? num(atm, 'Density') ?? null : null,
      wind: atm ? num(atm, 'MaxWindSpeed') ?? null : null, temperature: txt(p, 'DefaultSurfaceTemperature') ?? null, difficulty: (txt(p, 'Difficulty') ?? '').replace(/^Difficulty/, '') || null,
      ores: Object.values(ores).sort((a, b) => a.minDepth - b.minDepth || a.ore.localeCompare(b.ore)),
    };
  });

  const strip_ = o => { delete o._file; return o; };
  const data = {
    build, dlcs, gases, categories: catOut,
    blocks: [...blocks.values()].map(strip_), items: [...items.values()].map(strip_), blueprints: [...bps.values()].map(strip_),
    classes, groups, research, ammos, weapons, tools, voxels: Object.values(voxels), planets,
    unresolved: [...unresolved].sort(), quirks,
  };
  if (data.blocks.length === 0 || data.items.length === 0) throw new Error('no blocks or items found');
  return data;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir = 'vendor/se1', out = 'build/data.json'] = process.argv.slice(2);
  const t = Date.now();
  const d = dump(dir);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(d));
  if (d.unresolved.length) console.warn(`warning: ${d.unresolved.length} text keys missing from MyTexts.resx (names fall back to the key, descriptions left empty): ${d.unresolved.slice(0, 8).join(', ')}${d.unresolved.length > 8 ? ', …' : ''}`);
  if (d.quirks.length) console.warn(`note: ${d.quirks.length} definition oddities kept as-is (data.quirks)`);
  console.log(`dumped build ${d.build}: ${d.blocks.length} blocks, ${d.items.length} items, ${d.blueprints.length} blueprints, ${d.planets.length} planets in ${Date.now() - t} ms → ${out}`);
}

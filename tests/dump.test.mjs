// Dumper tests: a tiny hand-written data set, then the real server files in vendor/se1 (skipped without them).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dump, readResx } from '../dumper/dump.mjs';

const VENDOR = new URL('../vendor/se1', import.meta.url).pathname;
const have = fs.existsSync(path.join(VENDOR, 'CubeBlocks'));

const defs = body => `<?xml version="1.0"?>\n<Definitions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">${body}</Definitions>`;
const resx = entries => `<?xml version="1.0" encoding="utf-8"?><root><resheader name="version"><value>2.0</value></resheader>
<data name="Bitmap1" mimetype="application/x-microsoft.net.object.binary.base64"><value>xx</value></data>
${Object.entries(entries).map(([k, v]) => `<data name="${k}" xml:space="preserve"><value>${v}</value></data>`).join('\n')}</root>`;
const id = (t, s) => `<Id><TypeId>${t}</TypeId><SubtypeId>${s}</SubtypeId></Id>`;

function fixture(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'se1-mini-'));
  const files = {
    BUILDID: '123',
    'Localization/MyTexts.resx': resx({ DisplayName_Item_SteelPlate: 'Steel Plate', DisplayName_Item_IronOre: 'Iron Ore', DisplayName_Item_IronIngot: 'Iron Ingot',
      DisplayName_Block_Box: 'Box &amp; Co', Description_Box: 'Line one\nline two', DisplayName_DLC_Frostbite: 'Frostbite', DisplayName_Category_Armor: 'Armor',
      DisplayName_BlueprintClass_Ingots: 'Ingots', DisplayName_BlueprintClass_Components: 'Components' }),
    'Components.sbc': defs(`<Components><Component>${id('Component', 'SteelPlate')}<DisplayName>DisplayName_Item_SteelPlate</DisplayName><Mass>20</Mass><Volume>3</Volume><MaxIntegrity>100</MaxIntegrity></Component></Components>`),
    'PhysicalItems.sbc': defs(`<PhysicalItems><PhysicalItem>${id('Ore', 'Iron')}<DisplayName>DisplayName_Item_IronOre</DisplayName><Mass>1</Mass><Volume>0.37</Volume></PhysicalItem>
<PhysicalItem>${id('Ingot', 'Iron')}<DisplayName>DisplayName_Item_IronIngot</DisplayName><Mass>1</Mass><Volume>0.127</Volume></PhysicalItem>
<PhysicalItem>${id('Ingot', 'Secret')}<DisplayName>Secret</DisplayName><Public>false</Public><Mass>1</Mass><Volume>1</Volume></PhysicalItem></PhysicalItems>`),
    'GasProperties.sbc': defs(`<GasProperties><Gas>${id('GasProperties', 'Hydrogen')}<DisplayName>Hydrogen</DisplayName><EnergyDensity>0.001556</EnergyDensity></Gas></GasProperties>`),
    'Blueprints.sbc': defs(`<Blueprints><Blueprint>${id('BlueprintDefinition', 'IronOreToIngot')}<DisplayName>DisplayName_Item_IronIngot</DisplayName><Prerequisites><Item Amount="1" TypeId="Ore" SubtypeId="Iron" /></Prerequisites><Result Amount="0.7" TypeId="Ingot" SubtypeId="Iron" /><BaseProductionTimeInSeconds>0.05</BaseProductionTimeInSeconds></Blueprint>
<Blueprint>${id('BlueprintDefinition', 'SteelPlate')}<Prerequisites><Item Amount="21" TypeId="Ingot" SubtypeId="Iron" /></Prerequisites><Results><Item Amount="1" TypeId="Component" SubtypeId="SteelPlate" /></Results><BaseProductionTimeInSeconds>1</BaseProductionTimeInSeconds></Blueprint></Blueprints>`),
    'BlueprintClasses.sbc': defs(`<BlueprintClasses><Class>${id('BlueprintClassDefinition', 'Ingots')}<DisplayName>DisplayName_BlueprintClass_Ingots</DisplayName></Class><Class>${id('BlueprintClassDefinition', 'Components')}<DisplayName>DisplayName_BlueprintClass_Components</DisplayName></Class><Class>${id('BlueprintClassDefinition', 'LargeBlocks')}</Class></BlueprintClasses>
<BlueprintClassEntries><Entry Class="Ingots" BlueprintSubtypeId="IronOreToIngot" /><Entry Class="Components" BlueprintSubtypeId="SteelPlate" /><Entry Class="LargeBlocks" BlueprintSubtypeId="CubeBlock/Box" /></BlueprintClassEntries>`),
    'BlockCategories.sbc': defs(`<CategoryClasses><Category xsi:type="MyObjectBuilder_GuiBlockCategoryDefinition">${id('GuiBlockCategoryDefinition', '')}<DisplayName>DisplayName_Category_Armor</DisplayName><Name>Section1_Position2_Armorblocks</Name><ItemIds><string>CubeBlock/Box</string></ItemIds></Category></CategoryClasses>`),
    'CubeBlocks/CubeBlocks_Test.sbc': defs(`<CubeBlocks><Definition>${id('CubeBlock', 'Box')}<DisplayName>DisplayName_Block_Box</DisplayName><Description>Description_Box</Description><CubeSize>Large</CubeSize><Size x="1" y="2" z="1" />
<Components><Component Subtype="SteelPlate" Count="10" /><Component Subtype="SteelPlate" Count="5" /></Components><CriticalComponent Subtype="SteelPlate" Index="1" /><PCU>3</PCU><DLC>Frostbite</DLC><BlockPairName>Box</BlockPairName></Definition>
<Definition xsi:type="MyObjectBuilder_RefineryDefinition">${id('Refinery', 'Smelter')}<DisplayName>DisplayName_Block_Missing</DisplayName><CubeSize>Small</CubeSize><Size x="1" y="1" z="1" /><Components><Component Subtype="SteelPlate" Count="1" /></Components>
<BlueprintClasses><Class>Ingots</Class></BlueprintClasses><RefineSpeed>2</RefineSpeed><MaterialEfficiency>0.5</MaterialEfficiency><InventoryMaxVolume>1.5</InventoryMaxVolume><Public>false</Public></Definition>
<Definition xsi:type="MyObjectBuilder_ThrustDefinition">${id('Thrust', 'Jet')}<CubeSize>Small</CubeSize><Size x="1" y="1" z="2" /><Components><Component Subtype="SteelPlate" Count="2" /></Components>
<FuelConverter><FuelId><TypeId>GasProperties</TypeId><SubtypeId>Hydrogen</SubtypeId></FuelId><Efficiency>1</Efficiency></FuelConverter><MaxPowerConsumption>1.556</MaxPowerConsumption><ForceMagnitude>1000</ForceMagnitude><ThrusterType>Hydrogen</ThrusterType></Definition>
<Definition xsi:type="MyObjectBuilder_CargoContainerDefinition">${id('CargoContainer', '')}<CubeSize>Large</CubeSize><Size x="3" y="3" z="3" /><Components><Component Subtype="SteelPlate" Count="1" /></Components></Definition></CubeBlocks>`),
    ...overrides,
  };
  for (const [f, body] of Object.entries(files)) { if (body === null) continue; fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), body); }
  return dir;
}

test('readResx keeps string entries and skips binary ones', () => {
  const t = readResx(resx({ A: 'x &amp; y', B: 'two\nlines' }));
  assert.deepEqual(t, { A: 'x & y', B: 'two\nlines' });
});

test('dumps a small fixture', () => {
  const dir = fixture();
  try {
    const d = dump(dir);
    assert.equal(d.build, '123');
    const box = d.blocks.find(b => b.subtype === 'Box');
    assert.equal(box.name, 'Box & Co');
    assert.equal(box.desc, 'Line one\nline two');
    assert.deepEqual(box.components, [{ id: 'SteelPlate', count: 10 }, { id: 'SteelPlate', count: 5 }]);
    assert.deepEqual(box.critical, { id: 'SteelPlate', row: 1 }); // Index counts occurrences of the subtype
    assert.equal(box.mass, 300);
    assert.equal(box.integrity, 1500);
    assert.equal(box.pcu, 3);
    assert.deepEqual(box.dims, [2.5, 5, 2.5]);
    assert.deepEqual(box.dlc, ['Frostbite']);
    assert.equal(d.dlcs.Frostbite, 'Frostbite');
    assert.equal(box.category, 'armorblocks');
    const smelter = d.blocks.find(b => b.subtype === 'Smelter');
    assert.equal(smelter.hidden, true);
    assert.equal(smelter.name, 'Missing'); // missing resx key falls back to its words
    assert.equal(smelter.stats.inventoryL, 1500);
    assert.deepEqual(smelter.stats.classes, ['Ingots']);
    assert.equal(smelter.category, 'other');
    const jet = d.blocks.find(b => b.subtype === 'Jet');
    assert.equal(jet.stats.fuel, 'Hydrogen');
    assert.ok(Math.abs(jet.stats.fuelLps - 1000) < 1e-9);
    const cargo = d.blocks.find(b => b.type === 'CargoContainer');
    assert.equal(cargo.slug, 'CargoContainer');
    assert.equal(cargo.stats.inventoryL, 421875); // 7.5 m cube when no inventory size is given
    const ore = d.blueprints.find(b => b.id === 'IronOreToIngot');
    assert.deepEqual(ore.outputs, [{ item: 'Ingot/Iron', amount: 0.7 }]);
    assert.deepEqual(ore.classes, ['Ingots']);
    assert.deepEqual(d.blueprints.find(b => b.id === 'SteelPlate').inputs, [{ item: 'Ingot/Iron', amount: 21 }]);
    assert.ok(d.classes.LargeBlocks.blocks);
    assert.equal(d.items.find(i => i.key === 'Ingot/Secret').hidden, true);
    assert.ok(d.items.some(i => i.key === 'GasProperties/Hydrogen'));
    assert.deepEqual(d.unresolved, ['DisplayName_Block_Missing']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('fails loudly on unknown references', () => {
  const bad = [
    ['a block using an undefined component', { 'CubeBlocks/x.sbc': defs(`<CubeBlocks><Definition>${id('CubeBlock', 'Odd')}<CubeSize>Large</CubeSize><Components><Component Subtype="Unobtainium" Count="1" /></Components></Definition></CubeBlocks>`) }, /unknown item Component\/Unobtainium/],
    ['a recipe with an undefined item', { 'Blueprints2.sbc': defs(`<Blueprints><Blueprint>${id('BlueprintDefinition', 'X')}<Prerequisites><Item Amount="1" TypeId="Ore" SubtypeId="Mithril" /></Prerequisites><Result Amount="1" TypeId="Ingot" SubtypeId="Iron" /></Blueprint></Blueprints>`) }, /unknown item Ore\/Mithril/],
    ['a duplicate block', { 'CubeBlocks/y.sbc': defs(`<CubeBlocks><Definition>${id('CubeBlock', 'Box')}<CubeSize>Large</CubeSize></Definition></CubeBlocks>`) }, /duplicate block CubeBlock\/Box/],
    ['an unnamed DLC', { 'CubeBlocks/z.sbc': defs(`<CubeBlocks><Definition>${id('CubeBlock', 'Z')}<CubeSize>Small</CubeSize><DLC>Mystery</DLC></Definition></CubeBlocks>`) }, /no English name for DLC Mystery/],
    ['a bad grid size', { 'CubeBlocks/w.sbc': defs(`<CubeBlocks><Definition>${id('CubeBlock', 'W')}<CubeSize>Medium</CubeSize></Definition></CubeBlocks>`) }, /CubeSize Medium/],
    ['a missing CubeBlocks folder', { 'CubeBlocks/CubeBlocks_Test.sbc': null }, /CubeBlocks is missing/],
  ];
  for (const [what, files, re] of bad) {
    const dir = fixture(files);
    if (files['CubeBlocks/CubeBlocks_Test.sbc'] === null) fs.rmSync(path.join(dir, 'CubeBlocks'), { recursive: true, force: true });
    try { assert.throws(() => dump(dir), re, what); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

test('dumps the Dedicated Server data', { skip: !have && 'run scripts/pull-data.sh first' }, () => {
  const d = dump(VENDOR);
  assert.match(d.build, /^\d+$/);
  assert.ok(d.blocks.length > 1000, `${d.blocks.length} blocks`);
  const b = s => d.blocks.find(x => x.subtype === s);
  const h2 = b('LargeBlockLargeHydrogenThrust');
  assert.equal(h2.name, 'Large Hydrogen Thruster');
  assert.equal(h2.grid, 'Large');
  assert.deepEqual(h2.size, [3, 3, 3]);
  assert.equal(h2.stats.ForceMagnitude, 7200000);
  assert.equal(h2.stats.ThrusterType, 'Hydrogen');
  assert.ok(Math.abs(h2.stats.fuelLps - 7.5 / 0.001556) < 1e-6);
  assert.deepEqual(h2.components.slice(0, 2), [{ id: 'SteelPlate', count: 100 }, { id: 'Construction', count: 150 }]);
  assert.equal(h2.critical.id, 'LargeTube');
  assert.equal(h2.pcu, 12);
  const ref = b('LargeRefinery');
  assert.equal(ref.stats.RefineSpeed, 1.3);
  assert.equal(ref.stats.inventoryL, 7500);
  assert.deepEqual(ref.stats.classes, ['Ingots']);
  assert.equal(b('LargeBlockLargeContainer').stats.inventoryL, 421875);
  assert.equal(b('SmallBlockSmallContainer').stats.inventoryL, 125);
  const plate = d.items.find(i => i.key === 'Component/SteelPlate');
  assert.deepEqual([plate.name, plate.mass, plate.volume, plate.integrity], ['Steel Plate', 20, 3, 100]);
  assert.deepEqual(d.blueprints.find(x => x.id === 'SteelPlate').inputs, [{ item: 'Ingot/Iron', amount: 21 }]);
  assert.deepEqual(d.blueprints.find(x => x.id === 'IronOreToIngot').outputs, [{ item: 'Ingot/Iron', amount: 0.7 }]);
  // every DLC tag got an English name, every block a category or "other", every slug is unique
  for (const x of d.blocks) for (const t of x.dlc) assert.ok(d.dlcs[t], t);
  assert.equal(new Set(d.blocks.map(x => x.slug.toLowerCase())).size, d.blocks.length);
  assert.ok(d.blocks.filter(x => !x.hidden && x.category === 'other').length < 10);
  const earth = d.planets.find(p => p.id === 'EarthLike');
  assert.equal(earth.gravity, 1);
  assert.ok(earth.breathable);
  assert.ok(earth.ores.some(o => o.ore === 'Iron'));
  assert.ok(d.planets.find(p => p.id === 'Moon').ores.length > 0);
  assert.ok(d.ammos.length > 10 && d.weapons.length > 10 && d.tools.length > 10);
  assert.ok(d.unresolved.length < 40, d.unresolved.join(' '));
});

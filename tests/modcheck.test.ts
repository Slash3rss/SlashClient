import AdmZip from 'adm-zip';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildModGraph, checkMods, parseModsToml, PresentMods, readModMeta, satisfies, type ModMeta } from '../src/main/modcheck';
import { setLang } from '../src/shared/i18n';

function jar(files: Record<string, string | Buffer>): Buffer {
  const zip = new AdmZip();
  for (const [name, data] of Object.entries(files)) zip.addFile(name, Buffer.isBuffer(data) ? data : Buffer.from(data));
  return zip.toBuffer();
}
const fabric = (id: string, extra: Record<string, unknown> = {}, files: Record<string, Buffer> = {}) =>
  readModMeta(jar({ 'fabric.mod.json': JSON.stringify({ schemaVersion: 1, id, version: '1.0.0', name: id, ...extra }), ...files }), `${id}.jar`)!;

describe('version ranges', () => {
  const sv = (v: string, ...ranges: string[]) => satisfies(v, { ranges, style: 'semver' });
  const mv = (v: string, range: string) => satisfies(v, { ranges: [range], style: 'maven' });
  it('reads Fabric ranges', () => {
    assert.equal(sv('1.21.4', '>=1.21 <1.22'), true);
    assert.equal(sv('1.22', '>=1.21 <1.22'), false);
    assert.equal(sv('1.21.4', '~1.21'), true);
    assert.equal(sv('1.20.6', '~1.21'), false);
    assert.equal(sv('1.21.4', '1.21.x'), true);
    assert.equal(sv('26.1.2', '1.21.x'), false);
    assert.equal(sv('1.21.4', '1.20.1', '1.21.4'), true);
    assert.equal(sv('0.163.0+1.21.4', '>=0.100.0'), true);
    assert.equal(sv('1.21.4', '>=1.21.2- <1.21.5'), true);
    assert.equal(sv('1.21.4', '*'), true);
  });
  it('reads maven ranges', () => {
    assert.equal(mv('1.21.1', '[1.21,1.22)'), true);
    assert.equal(mv('1.22', '[1.21,1.22)'), false);
    assert.equal(mv('47.3.0', '[47,)'), true);
    assert.equal(mv('1.21.1', '[1.21.1]'), true);
    assert.equal(mv('1.21', '[1.21.1]'), false);
  });
});

describe('mod checks', () => {
  setLang('pl');
  it('finds missing dependencies, but not ones bundled inside another jar', () => {
    const api = fabric('fabric-api', { provides: ['fabric'], jars: [{ file: 'META-INF/jars/base.jar' }] }, {
      'META-INF/jars/base.jar': jar({ 'fabric.mod.json': JSON.stringify({ id: 'fabric-api-base', version: '0.4.0' }) }),
    });
    const mod = fabric('coolmod', { depends: { 'fabric-api-base': '*', fabricloader: '>=0.15', cloth_config: '*' } });
    const problems = checkMods([api, mod], 'fabric', '1.21.4');
    assert.deepEqual(problems.map((p) => [p.kind, p.missingId]), [['missing', 'cloth_config']]);
  });
  it('flags the wrong loader and game version, duplicates and conflicts', () => {
    const forgeMod = readModMeta(jar({ 'META-INF/mods.toml': 'modLoader="javafml"\n[[mods]]\nmodId="forgy"\nversion="1.0"\ndisplayName="Forgy"\n' }), 'forgy.jar')!;
    const old = fabric('oldmod', { depends: { minecraft: '~1.20' } });
    const a = fabric('sodium');
    const b = { ...fabric('sodium'), file: 'sodium-2.jar' };
    const breaker = fabric('optifabric', { breaks: { sodium: '*' } });
    const kinds = checkMods([forgeMod, old, a, b, breaker], 'fabric', '1.21.4').map((p) => p.kind).sort();
    assert.deepEqual(kinds, ['breaks', 'duplicate', 'loader', 'minecraft']);
  });
  it('lets Quilt run Fabric mods and warns when there is no loader', () => {
    const mods: ModMeta[] = [fabric('sodium')];
    assert.deepEqual(checkMods(mods, 'quilt', '1.21.4'), []);
    assert.equal(checkMods(mods, 'vanilla', '1.21.4')[0].kind, 'noloader');
  });
  it('reads Forge dependencies from mods.toml', () => {
    const toml = parseModsToml(`modLoader="javafml"
[[mods]]
modId="mymod"
version="2.0"
description='''A long
description'''
[[dependencies.mymod]]
modId="minecraft"
mandatory=true
versionRange="[1.20.1,1.20.2)"
[[dependencies.mymod]]
modId="jei"
type="required"
versionRange="[15,)"
`);
    assert.equal(toml.mods[0].description, 'A long\ndescription');
    assert.equal(toml['dependencies.mymod'].length, 2);
    const meta = readModMeta(jar({ 'META-INF/mods.toml': `modLoader="javafml"\n[[mods]]\nmodId="mymod"\nversion="2.0"\n[[dependencies.mymod]]\nmodId="minecraft"\nmandatory=true\nversionRange="[1.20.1,1.20.2)"\n[[dependencies.mymod]]\nmodId="jei"\nmandatory=true\nversionRange="[15,)"\n` }), 'mymod.jar')!;
    assert.deepEqual(checkMods([meta], 'forge', '1.21.1').map((p) => p.kind).sort(), ['minecraft', 'missing']);
  });

  it('reads only the loader the profile runs: a jar for Forge 1.20.1 that also carries NeoForge 1.21.1 and Fabric metadata', () => {
    const toml = (mc: string, loader: string) => `modLoader="javafml"
[[mods]]
modId="incision"
version="1.0"
[[dependencies.incision]]
modId="minecraft"
type="required"
versionRange="${mc}"
[[dependencies.incision]]
modId="${loader}"
type="required"
versionRange="[1,)"
`;
    const meta = readModMeta(jar({
      'META-INF/mods.toml': toml('[1.20.1]', 'forge'),
      'META-INF/neoforge.mods.toml': toml('[1.21.1]', 'neoforge'),
      'fabric.mod.json': JSON.stringify({ id: 'incision', version: '1.0', depends: { 'fabric-api': '*', minecraft: '1.19.3' } }),
    }), 'incision.jar')!;
    assert.deepEqual(checkMods([meta], 'forge', '1.20.1'), []);
    // on NeoForge its NeoForge list counts
    assert.deepEqual(checkMods([meta], 'neoforge', '1.20.1').map((p) => p.kind), ['minecraft']);
  });

  it('counts the newest of a library that several jars bring, whichever comes first', () => {
    const lib = (version: string) => jar({ 'fabric.mod.json': JSON.stringify({ id: 'lib', version }) });
    const old = fabric('a', { jars: [{ file: 'META-INF/jars/lib.jar' }] }, { 'META-INF/jars/lib.jar': lib('1.0.0') });
    const fresh = fabric('b', { jars: [{ file: 'META-INF/jars/lib.jar' }] }, { 'META-INF/jars/lib.jar': lib('2.0.0') });
    const user = fabric('c', { depends: { lib: '>=2.0.0' } });
    for (const mods of [[old, fresh, user], [fresh, old, user]]) {
      assert.deepEqual(checkMods(mods, 'fabric', '1.21.4'), []);
      const nodes = buildModGraph(mods.map((meta) => ({ meta, enabled: true, origin: 'direct' as const })), 'fabric');
      assert.deepEqual(nodes[2].requires.map((r) => [r.provider, r.state]), [['b.jar', 'ok']]);
    }
    assert.deepEqual(checkMods([old, user], 'fabric', '1.21.4').map((p) => p.kind), ['version']);
  });

  it('runs Fabric mods through Sinytra Connector on Forge, with Forgified Fabric API for fabric-api', () => {
    // Connector has no metadata of its own: its mod is bundled inside
    const connector = readModMeta(jar({
      'META-INF/MANIFEST.MF': 'Manifest-Version: 1.0\n',
      'META-INF/jarjar/connector-mod.jar': jar({ 'META-INF/mods.toml': 'modLoader="javafml"\n[[mods]]\nmodId="connectormod"\nversion="1.0"\n' }),
    }), 'Connector.jar')!;
    assert.ok(connector.ids.includes('connectormod'));
    const forgifiedApi = readModMeta(jar({ 'META-INF/mods.toml': 'modLoader="javafml"\n[[mods]]\nmodId="fabric_api"\nversion="0.92.6"\n' }), 'fabric-api.jar')!;
    const fabricOnly = fabric('ambientsounds', { depends: { 'fabric-api': '*', fabricloader: '>=0.14' } });
    assert.deepEqual(checkMods([connector, forgifiedApi, fabricOnly], 'forge', '1.20.1'), []);
    // without Connector a Fabric mod still does not run on Forge
    assert.deepEqual(checkMods([forgifiedApi, fabricOnly], 'forge', '1.20.1').map((p) => p.kind), ['loader']);
  });
});

describe('dependencies the profile already has', () => {
  const toml = (id: string, version: string) => jar({ 'META-INF/mods.toml': `modLoader="javafml"
loaderVersion="[47,)"
[[mods]]
modId="${id}"
version="${version}"
` });
  it('finds a mod already there under another file (another version, from a modpack)', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'present-'));
    await fs.mkdir(path.join(dir, 'mods'));
    // the modpack's copy, and a disabled jar of another mod
    await fs.writeFile(path.join(dir, 'mods', 'sophisticatedcore-1.20.1-1.0.0.jar'), toml('sophisticatedcore', '1.0.0'));
    await fs.writeFile(path.join(dir, 'mods', 'backpacks.jar.disabled'), toml('sophisticatedbackpacks', '3.0.0'));
    // just downloaded as a dependency
    await fs.writeFile(path.join(dir, 'mods', 'sophisticatedcore-1.20.1-1.2.0.jar'), toml('sophisticatedcore', '1.2.0'));
    await fs.writeFile(path.join(dir, 'mods', 'storage.jar'), toml('sophisticatedstorage', '1.0.0'));
    const present = new PresentMods(dir);
    assert.equal(await present.duplicateOf('sophisticatedcore-1.20.1-1.2.0.jar'), 'sophisticatedcore-1.20.1-1.0.0.jar');
    assert.equal(await present.duplicateOf('storage.jar'), undefined);
    // a plain jar without metadata is never taken for a duplicate
    await fs.writeFile(path.join(dir, 'mods', 'lib.jar'), jar({ 'a.txt': 'x' }));
    assert.equal(await present.duplicateOf('lib.jar'), undefined);
  });
  it('takes Quilt\'s own Fabric API for Fabric API: Quilt does not start with both', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'present-'));
    await fs.mkdir(path.join(dir, 'mods'));
    await fs.writeFile(path.join(dir, 'mods', 'qfapi.jar'), jar({ 'quilt.mod.json': JSON.stringify({ quilt_loader: { id: 'quilted_fabric_api', version: '7.7.0', provides: [{ id: 'fabric-api' }] } }) }));
    await fs.writeFile(path.join(dir, 'mods', 'fabric-api.jar'), jar({ 'fabric.mod.json': JSON.stringify({ id: 'fabric-api', version: '0.92.2' }) }));
    assert.equal(await new PresentMods(dir).duplicateOf('fabric-api.jar'), 'qfapi.jar');
  });
});

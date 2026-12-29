import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createWizard } from '../src/renderer/wizard';

/** As much of a page's element as the wizard uses. */
class Node {
  children: (Node | string)[] = [];
  className = '';
  textContent = '';
  disabled = false;
  checked = false;
  value = '';
  dataset: Record<string, string> = {};
  listeners: Record<string, () => unknown> = {};
  classList = { add() {}, remove() {}, toggle() {}, contains: () => true };
  append(...list: (Node | string)[]) { this.children.push(...list); }
  prepend(...list: (Node | string)[]) { this.children.unshift(...list); }
  replaceChildren(...list: (Node | string)[]) { this.children = list; }
  addEventListener(name: string, fn: () => unknown) { this.listeners[name] = fn; }
  setAttribute() {}
  removeAttribute() {}
  querySelector(): undefined { return undefined; }
  focus() {}
  remove() {}
  all(): Node[] { return [this, ...this.children.flatMap((c) => (c instanceof Node ? c.all() : []))]; }
  text(): string { return this.textContent + this.children.map((c) => (typeof c === 'string' ? c : c.text())).join(''); }
}

describe('the import step of the wizard', () => {
  async function atImport(importInstances: (keys: string[]) => Promise<string[]>) {
    const body = new Node();
    Object.assign(globalThis, { document: {
      body, documentElement: new Node(), createElement: () => new Node(), querySelector: () => null, addEventListener() {}, removeEventListener() {},
    } });
    const store = { accounts: [], profiles: [], settings: { language: 'pl', closeOnLaunch: false, discordEnabled: true }, systemMemoryMb: 8192 };
    const found = ['a', 'b'].map((key) => ({ key, source: 'prism', sourceName: 'Prism Launcher', name: key, versionId: '1.21.4', loader: 'fabric', mods: 1, sharedDir: false }));
    const wizard = createWizard({
      api: { getStore: async () => store, linuxInstallState: async () => undefined, on: () => () => {}, saveSettings: async () => {}, findInstances: async () => found, listVersions: async () => [], importInstances } as never,
      toast: () => {}, errorText: String, avatar: () => new Node() as never, switchLanguage: async () => {}, setReduceMotion: () => {}, refreshFriends: () => {}, play: async () => {},
    });
    await wizard.open();
    const page = () => body.children.at(-1) as Node;
    const button = (cls: string) => page().all().find((n) => n.className.split(' ').includes(cls))!;
    const click = async (cls: string) => { await button(cls).listeners.click(); await new Promise((r) => setImmediate(r)); };
    const boxes = () => page().all().filter((n) => (n as { type?: string }).type === 'checkbox');
    const step = () => page().all().find((n) => n.className === 'current')!.text();
    await click('wz-next');
    await click('wz-skip');
    assert.match(step(), /Import/);
    const tick = (i: number) => { const box = boxes()[i]; box.checked = true; box.listeners.change(); };
    return { button, click, boxes, step, tick };
  }

  it('does not import the same profiles again after going back', async () => {
    const calls: string[][] = [];
    const w = await atImport(async (keys) => (calls.push(keys), ['new']));
    w.tick(0);
    await w.click('wz-next');
    assert.match(w.step(), /Pierwszy profil/);
    await w.click('wz-back');
    // the list is still there, with nothing ticked
    assert.deepEqual(w.boxes().map((b) => b.checked), [false, false]);
    await w.click('wz-next');
    assert.deepEqual(calls, [['a']]);
    assert.match(w.step(), /Pierwszy profil/);
    // ticked again on purpose
    await w.click('wz-back');
    w.tick(0);
    await w.click('wz-next');
    assert.deepEqual(calls, [['a'], ['a']]);
  });

  it('a finished import leaves the player on the step they went to', async () => {
    let finish: (ids: string[]) => void = () => {};
    const w = await atImport(() => new Promise((r) => (finish = r)));
    w.tick(0);
    const running = w.button('wz-next').listeners.click();
    await w.click('wz-back');
    assert.match(w.step(), /Konto/);
    finish(['new']);
    await running;
    assert.match(w.step(), /Konto/);
  });

  it('a failed import keeps the choice', async () => {
    const w = await atImport(async () => { throw new Error('no'); });
    w.tick(1);
    await w.click('wz-next');
    assert.match(w.step(), /Import/);
    assert.deepEqual(w.boxes().map((b) => b.checked), [false, true]);
  });
});

describe('the profile step of the wizard', () => {
  it('going back and picking another version takes away the performance mods of the first one', async () => {
    const body = new Node();
    Object.assign(globalThis, { document: {
      body, documentElement: new Node(), createElement: () => new Node(), querySelector: () => null, addEventListener() {}, removeEventListener() {},
    } });
    const start = { id: 'p', name: 'Najnowsza wersja', versionId: 'latest-release', loader: 'vanilla' };
    const store = { accounts: [], profiles: [start], settings: { language: 'pl', closeOnLaunch: false, discordEnabled: true }, systemMemoryMb: 8192, hudVersions: { fabric: ['1.21.4', '26.3'] } };
    let mods = ['mine.jar'];
    const wizard = createWizard({
      api: {
        getStore: async () => store, linuxInstallState: async () => undefined, on: () => () => {}, saveSettings: async () => {}, findInstances: async () => [],
        listVersions: async () => [{ id: '26.3', type: 'release' }, { id: '1.21.4', type: 'release' }],
        saveProfile: async (p: typeof start) => { store.profiles = [p]; return p.id; },
        listContent: async () => mods.map((filename) => ({ type: 'mod', filename })),
        perfPlan: async () => [{ projectId: 'sodium', title: 'Sodium', installed: mods.some((m) => m.startsWith('sodium')) }],
        installPerf: async () => { mods.push(`sodium-${store.profiles[0].versionId}.jar`); },
        binContent: async (_id: string, items: { filename: string }[]) => { mods = mods.filter((m) => !items.some((i) => i.filename === m)); return { id: 'bin' }; },
        binDone: async () => {},
      } as never,
      toast: (m: string) => assert.fail(m), errorText: String, avatar: () => new Node() as never, switchLanguage: async () => {}, setReduceMotion: () => {}, refreshFriends: () => {}, play: async () => {},
    });
    await wizard.open();
    const page = () => body.children.at(-1) as Node;
    const step = () => page().all().find((n) => n.className === 'current')!.text();
    const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
    const click = async (cls: string) => { await page().all().find((n) => n.className.split(' ').includes(cls))!.listeners.click(); await settle(); };
    while (!/Pierwszy profil/.test(step())) await click(/Konto/.test(step()) ? 'wz-skip' : 'wz-next');
    const pick = (version: string) => { const s = page().all().find((n) => n.className === 'wz-version')!; s.value = version; s.listeners.change(); };
    pick('26.3');
    await click('wz-next');
    assert.deepEqual(mods, ['mine.jar', 'sodium-26.3.jar']);
    await click('wz-back');
    pick('1.21.4');
    await click('wz-next');
    assert.deepEqual(mods, ['mine.jar', 'sodium-1.21.4.jar']);
    // nothing changed: they stay
    await click('wz-back');
    await click('wz-next');
    assert.deepEqual(mods, ['mine.jar', 'sodium-1.21.4.jar']);
  });
});

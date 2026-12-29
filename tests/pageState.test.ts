import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createProfileFiles } from '../src/renderer/profileFiles';
import { runSource } from './helpers';

const APP = 'src/renderer/app.ts';

/** Elements of a made-up page by their selector: classes, values and what was drawn into them. */
function page() {
  const nodes = new Map<string, any>();
  const make = () => {
    const classes = new Set<string>();
    return {
      dataset: {}, children: [] as unknown[], classes, checked: false, value: '', textContent: '',
      classList: {
        add: (c: string) => void classes.add(c), remove: (c: string) => void classes.delete(c), contains: (c: string) => classes.has(c),
        toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)),
      },
      replaceChildren(...list: unknown[]) { this.children = list; }, append(...list: unknown[]) { this.children.push(...list); }, addEventListener() {},
    };
  };
  const $ = (selector: string) => nodes.get(selector) ?? nodes.set(selector, make()).get(selector);
  return { $, make };
}

describe('the version of a profile in its form', () => {
  it('is an option before Mojang\'s list comes, and without it', () => {
    const { $ } = page();
    let options: { value: string }[] = [];
    let picked: string | undefined;
    const scope = {
      $, t: (s: string) => s, versions: [] as { id: string; type: string }[], loadedProfileId: 'A',
      store: { profiles: [{ id: 'A', versionId: '1.21.4' }] },
      fillSelect: (_: unknown, list: { value: string }[], selected: string) => ((options = list), (picked = selected)),
    };
    const { renderVersionOptions } = runSource(APP, ['function renderVersionOptions('], scope, ['renderVersionOptions']);
    renderVersionOptions('1.21.4');
    assert.deepEqual(options.map((o) => o.value), ['latest-release', 'latest-snapshot', '1.21.4']);
    assert.equal(picked, '1.21.4');
    renderVersionOptions('latest-release');
    assert.deepEqual(options.map((o) => o.value), ['latest-release', 'latest-snapshot', '1.21.4']);
    // the list is here: each version once, a snapshot of the profile's own too
    scope.versions = [{ id: '26.4', type: 'snapshot' }, { id: '26.3', type: 'release' }, { id: '1.21.4', type: 'snapshot' }];
    renderVersionOptions('26.3');
    assert.deepEqual(options.map((o) => o.value), ['latest-release', 'latest-snapshot', '26.3', '1.21.4']);
    // a form filled before it came gets the list, without being filled again
    const app = readFileSync(APP, 'utf8');
    assert.match(app.slice(app.indexOf('versions =(await')), /^[^\n]*\r?\n[^\n]*\r?\n\s*renderVersionOptions\(/);
  });
});

describe('the open Mods, Worlds or Configs pane', () => {
  it('goes to the profile picked, copied, made or left after deleting, once, and not on other redraws', () => {
    const { $, make } = page();
    const opened: unknown[] = [];
    const scope: Record<string, any> = {
      $, el: make, t: (s: string) => s, document: { querySelectorAll: () => [] }, profileIconImg: make, profileLabel: () => '', fmtPlaytime: () => '',
      store: { profiles: [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }], settings: { selectedProfileId: 'A' } },
      editingId: 'A', paneProfileId: undefined, profilePane: 'settings', loadedProfileId: 'A', profileUnsaved: { isDirty: () => false }, loadProfileForm: () => {},
      openContentPane: () => {}, renderContentProfiles: () => {}, renderWorlds: () => {}, renderStats: () => {},
      configEditor: { open: (id: string) => opened.push(id) },
    };
    const { showPane, renderProfiles } = runSource(APP, ['function showPane(', 'function refreshPane(', 'function renderProfiles('], scope, ['showPane', 'renderProfiles']);
    showPane('configs');
    assert.deepEqual(opened, ['A']);
    renderProfiles();
    assert.deepEqual(opened, ['A']);
    // what copying, importing a pack and the new profile window do
    scope.store.profiles.push({ id: 'COPY', name: 'Kopia' });
    scope.editingId = 'COPY';
    renderProfiles();
    assert.deepEqual(opened, ['A', 'COPY']);
    // deleted: the store comes without it
    scope.store.profiles.pop();
    renderProfiles();
    assert.deepEqual(opened, ['A', 'COPY', 'A']);
    // changes not saved yet keep the form, and so the pane, on their profile
    scope.profileUnsaved.isDirty = () => true;
    scope.editingId = 'B';
    renderProfiles();
    assert.deepEqual(opened, ['A', 'COPY', 'A']);
  });
});

describe('snapshots of a profile', () => {
  it('made while the player went to another profile are not drawn over that one\'s', async () => {
    const { make } = page();
    (globalThis as Record<string, unknown>).document = { createElement: make };
    let finish = (_: unknown) => {};
    const asked: string[] = [];
    const files = createProfileFiles({
      api: { listSnapshots: async (id: string) => (asked.push(id), []), createSnapshot: () => new Promise((r) => (finish = r)) },
      toast: () => {}, guard: (fn: () => Promise<unknown>) => fn(), busy: (_: unknown, work: () => Promise<unknown>) => work(), fmtSize: String, fmtDate: String,
    } as never);
    const list = make() as never;
    await files.renderSnapshots('A', list);
    const making = files.makeSnapshot('A', make() as never, list);
    await files.renderSnapshots('B', list);
    finish({ sizeBytes: 1 });
    await making;
    assert.deepEqual(asked, ['A', 'B']);
    // still there: the new one shows
    const again = files.makeSnapshot('B', make() as never, list);
    finish({ sizeBytes: 1 });
    await again;
    assert.deepEqual(asked, ['A', 'B', 'B']);
  });

  it('says whose snapshot comes back', () => {
    assert.match(readFileSync('src/renderer/profileFiles.ts', 'utf8'), /ask\(t\('Przywrócić migawkę profilu „\{0\}” z \{1\}\?[^']*', deps\.profileName\(profileId\)/);
  });
});

describe('a picked skin waiting for "Zapisz skin"', () => {
  function skins() {
    const { $ } = page();
    const calls: string[] = [];
    const skinViewer = { playerObject: { userData: { pending: undefined as string | undefined } }, animation: {}, loadSkin: async () => {}, resetCape: () => {} };
    const scope: Record<string, any> = {
      $, skinViewer, t: (s: string) => s, guard: (fn: () => unknown) => fn(), el: () => ({}), document: { querySelectorAll: () => [] },
      store: { accounts: [{ id: 'a', type: 'offline', name: 'Ala' }, { id: 'b', type: 'offline', name: 'Bartek' }], settings: { selectedAccountId: 'a' } },
      skinAccountId: undefined, skinVariant: 'classic', offlineVariant: 'classic', offlinePending: undefined, offlineCurrent: undefined, chosenPreset: undefined,
      presets: [{ id: 'p1', name: 'Niebieski', variant: 'classic', dataUrl: 'BLUE' }], capes: [], motionReduced: () => true,
      api: { getSkin: async () => ({ dataUrl: 'OWN', model: 'default' }), dropPendingSkin: async () => void calls.push('drop') },
      loadSkinEditor: () => {}, stopCapeAnimation: () => {}, renderSlashCapes: () => {}, renderLibrary: () => {},
      renderOfflineSkin: () => {}, showOfflineSkinState: () => void calls.push('state'),
    };
    const run = runSource(APP, ['async function renderSkin(', 'function forgetPendingSkin(', 'async function showPendingSkin(', 'async function previewOfflineSkin(', 'async function previewPreset('],
      scope, ['renderSkin', 'showPendingSkin', 'previewOfflineSkin', 'previewPreset']);
    return { $, calls, scope, skinViewer, ...run } as { $: typeof $; calls: string[]; scope: typeof scope; skinViewer: typeof skinViewer } & typeof run;
  }

  it('is forgotten with another account, not by drawing the same one again', async () => {
    const s = skins();
    await s.renderSkin();
    s.calls.length = 0;
    await s.previewOfflineSkin('RED', 'slim');
    await s.renderSkin();
    assert.equal(s.calls.includes('drop'), false);
    assert.equal(s.scope.offlinePending, 'RED');
    s.scope.store.settings.selectedAccountId = 'b';
    await s.renderSkin();
    assert.equal(s.calls.includes('drop'), true);
    assert.equal(s.scope.offlinePending, undefined);
    assert.equal(s.scope.offlineVariant, 'classic');
  });

  it('is forgotten when a skin of the library is looked at, with its save row', async () => {
    const s = skins();
    await s.renderSkin();
    await s.showPendingSkin('RED');
    s.calls.length = 0;
    assert.equal(s.$('#skin-pending').classes.has('hidden'), false);
    await s.previewPreset('p1');
    assert.deepEqual(s.calls, ['drop']);
    assert.equal(s.$('#skin-pending').classes.has('hidden'), true);
    assert.equal(s.$('#skin-actions').classes.has('hidden'), false);
    assert.equal(s.skinViewer.playerObject.userData.pending, undefined);
  });

  it('is forgotten with "Anuluj": the account\'s own skin is drawn again', async () => {
    const s = skins();
    await s.renderSkin();
    await s.showPendingSkin('RED');
    s.calls.length = 0;
    // what the button does (refreshSkinCaches, then renderSkin)
    s.scope.skinAccountId = undefined;
    await s.renderSkin();
    assert.deepEqual(s.calls, ['drop']);
    assert.equal(s.$('#skin-pending').classes.has('hidden'), true);
  });
});

describe('the number of unread', () => {
  it('goes up with the window hidden, when nothing is drawn', () => {
    const calls: string[] = [];
    const scope = {
      due: undefined, updateBadge: () => calls.push('badge'), requestAnimationFrame: () => calls.push('frame'), root: {}, renderList: () => {}, renderChat: () => {},
    };
    const { redrawSoon } = runSource('src/renderer/friends.ts', ['function redrawSoon('], scope, ['redrawSoon']);
    redrawSoon();
    redrawSoon(true);
    // drawn once when it can be seen, counted each time
    assert.deepEqual(calls, ['badge', 'frame', 'badge']);
  });
});

describe('files to download by hand from CurseForge', () => {
  const file = { title: 'Kept', fileName: 'kept.jar', url: 'u', folder: 'mods' };
  it('are asked about for the profile the mod went to, not the one picked meanwhile', async () => {
    const opened: string[] = [];
    let picked = 'A';
    const { installHit } = runSource(APP, ['const contentPlace = ', 'async function installHit('], {
      contentType: 'mod', contentSource: 'curseforge', contentProfileId: () => picked, installing: new Set(), renderContent: () => {}, refreshInstalled: async () => {},
      api: { installContent: async () => { picked = 'B'; return { manual: [file] }; } }, openManual: async (id: string) => void opened.push(id),
    }, ['installHit']);
    await installHit({ id: '1', title: 'x' });
    assert.deepEqual(opened, ['A']);
  });

  it('a datapack goes to the profile its world was picked from, also when an import showed another one meanwhile', async () => {
    const calls: unknown[][] = [];
    let picked = 'A';
    const { installHit } = runSource(APP, ['const contentPlace = ', 'async function installHit('], {
      contentType: 'datapack', contentSource: 'modrinth', contentProfileId: () => picked, installing: new Set(), renderContent: () => {},
      profileFiles: { pickWorld: async () => { picked = 'B'; return 'World'; } }, api: { installDatapack: async (...args: unknown[]) => void calls.push(args.slice(0, 2)) },
    }, ['installHit']);
    await installHit({ id: '1', title: 'x' });
    assert.deepEqual(calls, [['A', 'World']]);
  });

  it('stay on the list, like the new name in "Co pomijać", when the profile form was saved during the download', async () => {
    const old = { id: 'A', cloudSkip: ['mods/a-1.jar'] };
    const saved: { id: string; cloudSkip: string[]; manualFiles?: unknown[] } = { id: 'A', cloudSkip: ['mods/a-1.jar'] };
    const { rememberManual, keepSkipped } = runSource('src/main/main.ts', ['function asSaved(', 'async function rememberManual(', 'async function keepSkipped('], {
      store: { profiles: [saved] }, manualKey: (f: typeof file) => f.fileName, persist: async () => {}, readManifest: async () => [], skipAfterUpdate: () => ['mods/a-2.jar'],
    }, ['rememberManual', 'keepSkipped']);
    await rememberManual(old, [file]);
    await keepSkipped(old, '', []);
    assert.deepEqual(saved, { id: 'A', cloudSkip: ['mods/a-2.jar'], manualFiles: [file] });
    // a profile still being made is not in the list yet
    const fresh: { id: string; manualFiles?: unknown[] } = { id: 'NEW' };
    await rememberManual(fresh, [file]);
    assert.deepEqual(fresh.manualFiles, [file]);
  });
});

describe('the export window', () => {
  it('saves only once it knows what the profile holds, and only that profile\'s', async () => {
    const { $ } = page();
    const clicks: Record<string, () => unknown> = {};
    const on = (selector: string) => Object.assign($(selector), { addEventListener: (_: string, fn: () => unknown) => (clicks[selector] = fn) });
    const answers: Record<string, (counts: object) => void> = {};
    const chosen = new Set(['worlds']);
    const drawn: object[] = [];
    const scope: Record<string, any> = {
      $: on, skeletons: () => [], guard: (run: () => unknown) => run(), editingId: 'A', exportingId: undefined, exportChosen: chosen,
      PACK_PARTS: [{ part: 'mods' }, { part: 'worlds' }], packPartRows: (_: unknown, counts: object) => drawn.push(counts),
      api: { exportPreview: (id: string) => new Promise((r) => (answers[id] = r)) },
    };
    runSource(APP, ["$('#profile-export').addEventListener(", 'function closeExport('], scope, ['closeExport']);
    const first = clicks['#profile-export']();
    assert.equal($('#export-go').disabled, true);
    // closed, and opened for another profile before the first answer
    scope.editingId = 'B';
    const second = clicks['#profile-export']();
    answers.A({ mods: 5, worlds: 1 });
    await first;
    assert.deepEqual([drawn.length, $('#export-go').disabled], [0, true]);
    answers.B({ mods: 1 });
    await second;
    assert.deepEqual(drawn, [{ mods: 1 }]);
    assert.deepEqual([...chosen], ['mods']);
    assert.equal($('#export-go').disabled, false);
  });
});

describe('updates applied while the player goes to another profile', () => {
  it('leave the other profile\'s list of updates alone', async () => {
    let shown = 'A';
    let into = '';
    let done = () => {};
    const update = { projectId: 'sodium', source: undefined, type: 'mod' };
    const scope = {
      updates: [update], updatesFor: 'A', updatesAt: 5, contentProfileId: () => shown, refreshInstalled: async () => {}, toast: () => {}, errorText: String,
      api: { updateContent: (id: string) => ((into = id), new Promise<void>((r) => (done = r))) },
    };
    const { applyUpdates } = runSource(APP, ['async function applyUpdates('], scope, ['applyUpdates']);
    const first = applyUpdates([update]);
    // B is opened and its own check finds the same mod older there too
    shown = 'B';
    Object.assign(scope, { updates: [update], updatesFor: 'B' });
    done();
    await first;
    assert.equal(into, 'A');
    assert.deepEqual(scope.updates, [update]);
    // updated on the profile on screen, it goes from the list
    const second = applyUpdates([update]);
    done();
    await second;
    assert.deepEqual(scope.updates, []);
  });
});

describe('a refusal from the friends server', () => {
  it('leaves the chat limits window usable and says why', async () => {
    const toasts: string[] = [];
    const save = { disabled: false };
    const { send } = runSource('src/renderer/chatMediaPanel.ts', ['const send = async ('], {
      save, src: { saveLimits: async () => { throw new Error('bad_limits'); } }, deps: { toast: (m: string) => toasts.push(m), errorText: (e: Error) => e.message },
    }, ['send']);
    await send({});
    assert.deepEqual(toasts, ['bad_limits']);
    assert.equal(save.disabled, false);
  });

  it('draws the members again, so the role picker shows the role the member has', async () => {
    const loads: boolean[] = [];
    const { call } = runSource('src/renderer/communities.ts', ['const call = async (method'], { act: async () => undefined, api: {}, load: async (reset: boolean) => loads.push(reset) }, ['call']);
    await call('POST', '/role');
    assert.deepEqual(loads, [true]);
  });
});

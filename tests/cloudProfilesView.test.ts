import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { initCloudProfiles } from '../src/renderer/cloudProfiles';

/** The "Profil na koncie" card (src/renderer/cloudProfiles.ts) with just enough of a page around it. */

class Fake {
  textContent = '';
  disabled = false;
  checked = false;
  classList = { add() {}, remove() {}, toggle() {} };
  on: Record<string, (e: unknown) => unknown> = {};
  addEventListener(type: string, fn: (e: unknown) => unknown) {
    this.on[type] = fn;
  }
}

describe('the profile on the account', () => {
  it('never decides about a profile by what it knew of the one shown before', async () => {
    const parts = new Map<string, Fake>();
    const $ = (sel: string) => parts.get(sel) ?? parts.set(sel, new Fake()).get(sel)!;
    const uploads: [string, boolean][] = [];
    let editing = 'A';
    const answersB: ((s: unknown) => void)[] = [];
    // A: the account has a newer copy than this computer has seen
    const status = (revision: number) => ({
      signedIn: true, skipped: 0, action: 'download', link: { cloudId: 'x', revision: 1, syncedAt: 0, auto: true },
      remote: { id: 'x', name: 'x', gameVersion: '', loader: '', device: 'Laptop', size: 1, revision, updatedAt: 0 },
    });
    const { render } = initCloudProfiles({
      api: {
        on() {},
        cloudStatus: (id: string) => (id === 'A' ? Promise.resolve(status(2)) : new Promise((r) => answersB.push(r))),
        cloudUpload: async (id: string, force: boolean) => (uploads.push([id, force]), {}),
      },
      $, guard: (fn: () => Promise<unknown>) => fn(), toast() {}, busy: (_b: unknown, work: () => Promise<unknown>) => work(),
      editing: () => editing, profileName: () => '', openProfile() {},
    } as never) as unknown as { render: (id: string, force?: boolean) => Promise<void> };
    await render('A');
    assert.equal($('#cloud-upload').disabled, false);
    editing = 'B';
    const shown = render('B');
    for (const id of ['#cloud-upload', '#cloud-download', '#cloud-sync', '#cloud-auto']) assert.equal($(id).disabled, true, id);
    // a click that was already on its way: sent without force, so the server asks which copy wins
    const click = $('#cloud-upload').on.click({ currentTarget: $('#cloud-upload') }) as Promise<void>;
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(uploads, [['B', false]]);
    // the card asked twice: when it was opened and again after the upload
    assert.equal(answersB.length, 2);
    for (const answer of answersB) answer(status(1));
    await Promise.all([shown, click]);
    assert.equal($('#cloud-upload').disabled, false);
  });
});

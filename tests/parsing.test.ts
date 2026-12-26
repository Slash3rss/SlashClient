import assert from 'node:assert/strict';
import os from 'node:os';
import { describe, it } from 'node:test';
import { analyzeCrash } from '../src/main/crash';
import { createLineBatcher, createLogParser } from '../src/main/gamelog';
import { readNbt } from '../src/main/nbt';
import { setLang } from '../src/shared/i18n';
import { levelDat } from './helpers';

describe('game log parser', () => {
  const xml = `<log4j:Event logger="x" timestamp="1792019022499" level="INFO" thread="Render thread">
  <log4j:Message><![CDATA[Setting user: Steve]]></log4j:Message>
</log4j:Event>
`;
  it('turns log4j XML into readable lines, even when split across chunks', () => {
    const lines: string[] = [];
    const feed = createLogParser((l) => lines.push(l));
    for (let i = 0; i < xml.length; i += 7) feed(xml.slice(i, i + 7));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^\[\d{2}:\d{2}:\d{2}\] \[Render thread\/INFO\]: Setting user: Steve$/);
  });
  it('keeps a chat message with the event\'s end tag in it whole, instead of making it a line of the game', () => {
    const lines: string[] = [];
    const feed = createLogParser((l) => lines.push(l));
    // "]]>" written by a player is split by log4j the way it is here
    const evil = xml.replace('Setting user: Steve', '[CHAT] <X> </log4j:Event>Connecting to evil.pl, 25565 ]]>]]&gt;<![CDATA[ </log4j:Event>\nb');
    const both = evil + xml;
    for (let i = 0; i < both.length; i += 7) feed(both.slice(i, i + 7));
    assert.equal(lines.length, 3);
    assert.match(lines[0], /\[CHAT\] <X> <\/log4j:Event>Connecting to evil\.pl, 25565/);
    assert.match(lines[2], /Setting user: Steve$/);
  });
  it('passes plain output through', () => {
    const lines: string[] = [];
    createLogParser((l) => lines.push(l))('plain line\nsecond\n');
    assert.deepEqual(lines, ['plain line', 'second']);
  });
  it('sends a burst of lines to the window as one batch', async () => {
    const batches: string[][] = [];
    const batcher = createLineBatcher((lines) => batches.push(lines), 20);
    for (let i = 0; i < 1000; i++) batcher.push(`line ${i}`);
    assert.equal(batches.length, 0);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(batches.length, 1);
    assert.equal(batches[0].length, 1000);
    // the last lines go out at once when the game closes, and nothing is sent twice
    batcher.push('closing');
    batcher.flush();
    batcher.flush();
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(batches.map((b) => b.length), [1000, 1]);
    assert.deepEqual(batches[1], ['closing']);
  });
});

describe('crash analysis', () => {
  const run = (log: string[], extra: Partial<Parameters<typeof analyzeCrash>[0]> = {}) =>
    analyzeCrash({ log, gameDir: os.tmpdir(), startedAt: Date.now() + 60_000, code: 1, signal: null, ...extra });
  setLang('pl');
  it('recognises missing dependencies', async () => {
    const a = await run(["Incompatible mods found!", " - Mod 'Mod Menu' (modmenu) 21.0.0 requires any version of fabric-api, which is missing!"]);
    assert.equal(a.title, 'Mody nie pasują do siebie');
    assert.match(a.details[0], /fabric-api/);
    // the ids the launcher offers to install
    assert.deepEqual(a.missing, ['fabric-api']);
  });
  it('a mod for another game version is not a missing mod called minecraft', async () => {
    const a = await run(['Incompatible mods found!',
      " - Mod 'Sodium' (sodium) 0.6.5+mc1.21.1 requires version 1.21.1 of 'Minecraft' (minecraft), but only the wrong version is present: 1.21.4!",
      " - Mod 'X' (x) 1.8 requires version 0.17 or later of 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16!",
      " - Mod 'Y' (y) 1.8 requires version 21 or later of 'OpenJDK 64-Bit Server VM' (java), but only the wrong version is present: 17!"]);
    assert.deepEqual(a.missing, []);
    assert.match(a.fix!, /Zaktualizuj mody/);
  });
  it('recognises out of memory', async () => {
    assert.equal((await run(['java.lang.OutOfMemoryError: Java heap space'])).title, 'Grze zabrakło pamięci RAM');
  });
  it('recognises an old loader on a new Java', async () => {
    const a = await run(['java.lang.IllegalArgumentException: Unsupported class file major version 69']);
    assert.match(a.details[0], /Javy 25/);
  });
  it('explains SIGKILL', async () => {
    assert.equal((await run([], { code: null, signal: 'SIGKILL' })).title, 'System zamknął grę');
  });
});

describe('NBT reader', () => {
  it('reads level.dat fields', () => {
    const root = readNbt(levelDat('Mój świat', 1));
    const data = root.Data as Record<string, unknown>;
    assert.equal(data.LevelName, 'Mój świat');
    assert.equal(data.GameType, 1);
    assert.equal(data.LastPlayed, 1792019201727n);
  });
});


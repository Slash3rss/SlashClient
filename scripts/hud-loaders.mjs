import AdmZip from 'adm-zip';
import { readdirSync } from 'node:fs';
import path from 'node:path';

/** The oldest NeoForge and Forge each of the mod's jars starts on, as the jar itself says (build.mjs writes it down: reading every jar at each start would be slow). */
export function oldestLoaders(dir) {
  const oldest = { neoforge: {}, forge: {} };
  for (const f of readdirSync(dir)) {
    const m = /^slashclient-hud-(neoforge|forge)-(\d.*)\.jar$/.exec(f);
    if (!m) continue;
    const zip = new AdmZip(path.join(dir, f));
    const toml = zip.readAsText('META-INF/neoforge.mods.toml') || zip.readAsText('META-INF/mods.toml');
    const need = toml.split('[[dependencies.').find((d) => new RegExp(`^modId\\s*=\\s*"${m[1]}"`, 'm').test(d));
    const min = /^versionRange\s*=\s*"\[([^",\])]+)/m.exec(need ?? '')?.[1];
    if (!min) throw new Error(`${f} does not say which ${m[1]} it needs`);
    oldest[m[1]][m[2]] = min;
  }
  return oldest;
}

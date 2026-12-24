// Headless entry point for testing installs and launches without the GUI:
//   node dist/cli.js <version|latest-release> [nick] [server] [--fabric] [--loader=forge:47.4.23]
// --fabric starts the game with Fabric and SlashClient HUD, as the launcher does; --loader picks
// another mod loader (and its version), with the HUD where it was built for that loader and game version.
import path from 'node:path';
import { createOfflineAccount } from './auth';
import { addModsArgs, prepareHud } from './hud';
import { paths } from './paths';
import { newProfile, profileGameDir, type Profile } from './store';
import { launch, resolveVersionId } from './launch';
import { pickLoaderVersion } from './loaders';

async function main() {
  const args = process.argv.slice(2);
  const fabric = args.includes('--fabric');
  const [loader, loaderVersion = ''] = (args.find((a) => a.startsWith('--loader='))?.slice('--loader='.length) ?? '').split(':');
  const [versionId = 'latest-release', nick = 'Gracz', server] = args.filter((a) => a !== '--fabric' && !a.startsWith('--loader='));
  const profile = newProfile({ name: 'cli', versionId, memoryMb: 2048, loader: fabric ? 'fabric' : ((loader || 'vanilla') as Profile['loader']), loaderVersion });
  let hudArgs: string[] = [], mods: string[] = [];
  if (profile.loader !== 'vanilla') {
    const gameVersion = await resolveVersionId(versionId);
    const jars = await prepareHud(path.join(__dirname, 'hud'), profileGameDir(profile), {
      enabled: true, loader: profile.loader, loaderVersion: await pickLoaderVersion(profile.loader, gameVersion, loaderVersion), gameVersion, cacheDir: path.join(paths.root, 'hud'),
    });
    hudArgs = addModsArgs(jars, profile.loader);
    if (!hudArgs.length) mods = jars;
    console.log(jars.length ? 'Mod SlashClient: włączony' : 'Mod SlashClient: niedostępny dla tej wersji');
  }
  let lastStage = '';
  const child = await launch({
    profile,
    account: createOfflineAccount(nick),
    onStage: (stage, done, total, stats) => {
      if (stage !== lastStage) process.stdout.write('\n');
      lastStage = stage;
      const pct = stats?.totalBytes ? ` ${((stats.bytes / stats.totalBytes) * 100).toFixed(1)}%` : '';
      const speed = stats ? ` ${(stats.speed / 1024 / 1024).toFixed(2)} MB/s` : '';
      process.stdout.write(`\r[${stage}] ${done}/${total}${pct}${speed}   `);
    },
    onLog: (line) => console.log(line),
    server,
    extraJvmArgs: hudArgs,
    extraMods: mods,
  });
  child.on('exit', (code, signal) => {
    console.log(`Gra zakończona (kod ${code}${signal ? `, sygnał ${signal}` : ''})`);
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

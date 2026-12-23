// Headless entry point for testing installs and launches without the GUI:
//   node dist/cli.js <version|latest-release> [nick] [server] [--fabric] [--loader=forge:47.4.23]
// --fabric starts the game with Fabric and SlashClient HUD, as the launcher does; --loader picks
// another mod loader (and its version); Quilt gets the HUD too, Forge and NeoForge do not.
import path from 'node:path';
import { createOfflineAccount } from './auth';
import { addModsArgs, prepareHud } from './hud';
import { paths } from './paths';
import { newProfile, profileGameDir, type Profile } from './store';
import { launch, resolveVersionId } from './launch';

async function main() {
  const args = process.argv.slice(2);
  const fabric = args.includes('--fabric');
  const [loader, loaderVersion = ''] = (args.find((a) => a.startsWith('--loader='))?.slice('--loader='.length) ?? '').split(':');
  const [versionId = 'latest-release', nick = 'Gracz', server] = args.filter((a) => a !== '--fabric' && !a.startsWith('--loader='));
  const profile = newProfile({ name: 'cli', versionId, memoryMb: 2048, loader: fabric ? 'fabric' : ((loader || 'vanilla') as Profile['loader']), loaderVersion });
  let hudArgs: string[] = [];
  if (profile.loader === 'fabric' || profile.loader === 'quilt') {
    hudArgs = addModsArgs(await prepareHud(path.join(__dirname, 'hud'), profileGameDir(profile), {
      enabled: true, loader: profile.loader, loaderVersion, gameVersion: await resolveVersionId(versionId), cacheDir: path.join(paths.root, 'hud'),
    }), profile.loader);
    console.log(hudArgs.length ? 'Mod SlashClient: włączony' : 'Mod SlashClient: niedostępny dla tej wersji');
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

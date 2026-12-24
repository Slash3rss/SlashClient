import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { oldestLoaders } from './scripts/hud-loaders.mjs';
import { packHud } from './scripts/hud-pack.mjs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const common = { bundle: true, sourcemap: true, logLevel: 'info', target: 'es2023', define: { __APP_VERSION__: JSON.stringify(version) } };

mkdirSync('dist/renderer', { recursive: true });
await Promise.all([
  build({ ...common, platform: 'node', format: 'cjs', external: ['electron', 'electron-updater', 'original-fs'],
    entryPoints: { main: 'src/main/main.ts', preload: 'src/main/preload.ts', converterPreload: 'src/main/converterPreload.ts', cli: 'src/main/cli.ts' }, outdir: 'dist' }),
  build({ ...common, platform: 'browser', format: 'iife',
    entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer/app.js' }),
  build({ ...common, platform: 'browser', format: 'iife',
    entryPoints: ['src/renderer/console.ts'], outfile: 'dist/renderer/console.js' }),
  build({ ...common, platform: 'browser', format: 'iife',
    entryPoints: ['src/renderer/converter.ts'], outfile: 'dist/renderer/converter.js' }),
]);
// the licences travel with the launcher: SlashClient's own and those of the parts it ships
for (const f of ['LICENSE.md', 'THIRD-PARTY.md', 'LICENSES']) cpSync(f, `dist/licenses/${f}`, { recursive: true });
cpSync('src/renderer/index.html', 'dist/renderer/index.html');
cpSync('src/renderer/console.html', 'dist/renderer/console.html');
cpSync('src/renderer/converter.html', 'dist/renderer/converter.html');
cpSync('src/renderer/console.css', 'dist/renderer/console.css');
cpSync('src/renderer/style.css', 'dist/renderer/style.css');
cpSync('src/renderer/communityLinks.css', 'dist/renderer/communityLinks.css');
cpSync('src/renderer/wizard.css', 'dist/renderer/wizard.css');
cpSync('src/renderer/sessionSummary.css', 'dist/renderer/sessionSummary.css');
cpSync('src/renderer/launcherNews.css', 'dist/renderer/launcherNews.css');
cpSync('src/renderer/javaChoice.css', 'dist/renderer/javaChoice.css');
cpSync('src/renderer/playerProfile.css', 'dist/renderer/playerProfile.css');
cpSync('build/icons/256x256.png', 'dist/renderer/logo.png');
// the splash's animated logo (scripts/make-loading-logo.py)
cpSync('build/icons/logo-slash.webp', 'dist/renderer/logo-slash.webp');
// a launcher run from the code, or a beta, shows the logo with a DEV or BETA tag (scripts/icon/tag-icons.py)
for (const tag of ['dev', 'beta']) {
  cpSync(`build/icons/${tag}-256x256.png`, `dist/renderer/logo-${tag}.png`);
  cpSync(`build/icons/${tag}-tag-256x256.png`, `dist/renderer/logo-${tag}-tag.png`);
}
cpSync('src/renderer/img', 'dist/renderer/img', { recursive: true });
for (const [from, to] of [['cape', 'capes'], ['wings', 'wings'], ['elytra', 'elytra'], ['clothing', 'clothing'], ['pet', 'pets'], ['suit', 'suits'], ['item/held', 'held'], ['gear', 'gear'], ['ring', 'rings'], ['spray', 'spray'], ['prop', 'props'], ['particle', 'particles']]) {
  cpSync(`hud/src/main/resources/assets/slashclient-hud/textures/${from}`, `dist/renderer/img/${to}`, { recursive: true });
}

// SlashClient HUD (hud/, built with Gradle for every game version): bundled when it has been built
rmSync('dist/hud', { recursive: true, force: true }); // an older build's jars would only make the launcher bigger
mkdirSync('dist/hud', { recursive: true });
const hudBundle = 'hud/build/bundle';
if (existsSync(hudBundle)) {
  packHud(hudBundle, 'dist/hud');
  writeFileSync('dist/hud/loaders.json', JSON.stringify(oldestLoaders(hudBundle)));
} else console.warn('hud/build/bundle is missing: the launcher is built without the SlashClient mod (hud/build-all.sh)');

// Fonts and icons are bundled locally so the launcher looks right offline too.
const fonts = {
  'outfit-latin.woff2': '@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2',
  'outfit-latin-ext.woff2': '@fontsource-variable/outfit/files/outfit-latin-ext-wght-normal.woff2',
  'jetbrains-mono-latin-400.woff2': '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2',
  'jetbrains-mono-latin-ext-400.woff2': '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-400-normal.woff2',
};
mkdirSync('dist/renderer/fonts', { recursive: true });
for (const [name, src] of Object.entries(fonts)) cpSync(`node_modules/${src}`, `dist/renderer/fonts/${name}`);
cpSync('node_modules/@fortawesome/fontawesome-free/css/all.min.css', 'dist/renderer/fa/css/all.min.css');
cpSync('node_modules/@fortawesome/fontawesome-free/webfonts', 'dist/renderer/fa/webfonts', { recursive: true });

// the website (server/web) uses the same fonts, icons, logo and capes; it is served on its own, so it keeps copies
const web = 'server/web/vendor';
mkdirSync(`${web}/fonts`, { recursive: true });
for (const name of ['outfit-latin.woff2', 'outfit-latin-ext.woff2']) cpSync(`node_modules/${fonts[name]}`, `${web}/fonts/${name}`);
cpSync('node_modules/@fortawesome/fontawesome-free/css/all.min.css', `${web}/fa/css/all.min.css`);
cpSync('node_modules/@fortawesome/fontawesome-free/webfonts', `${web}/fa/webfonts`, { recursive: true });
cpSync('build/icons/256x256.png', `${web}/logo.png`);
for (const [from, to] of [['cape', 'capes'], ['wings', 'wings'], ['elytra', 'elytra'], ['clothing', 'clothing'], ['pet', 'pets'], ['suit', 'suits'], ['item/held', 'held'], ['gear', 'gear'], ['ring', 'rings'], ['spray', 'spray'], ['prop', 'props'], ['particle', 'particles']]) {
  cpSync(`hud/src/main/resources/assets/slashclient-hud/textures/${from}`, `${web}/${to}`, { recursive: true });
}


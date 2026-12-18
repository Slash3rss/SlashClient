// Google Play graphics for the Android app (android/): the store icon, the feature graphic, the
// framed phone screenshots (from the raw ones in android/store/raw, 1080×1920) and the launcher icons.
// Run: npx electron scripts/make-play.cjs
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const store = path.join(root, 'android', 'store');
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');

/** The screenshots in the store's order, with their captions (Polish and English listings). */
const SHOTS = [
  ['friends', 'Zobacz, w co <span>grają znajomi</span>', 'Kto jest w grze, na jakim serwerze i od kiedy.', 'See what your <span>friends play</span>', 'Who is in game, on which server, and since when.'],
  ['slash', 'Pisz ze znajomymi <span>z gry</span>', 'Szyfrowane wiadomości, gdy nie siedzisz przy komputerze.', 'Chat with your <span>game friends</span>', 'Encrypted messages when you are away from your PC.'],
  ['group', 'Czaty dla <span>całej ekipy</span>', 'Grupy ze znajomymi, żeby umówić się na wspólne granie.', 'Chats for <span>your whole crew</span>', 'Groups with friends to plan your next session.'],
  ['community', 'Społeczności <span>z kanałami</span>', 'Dołącz do społeczności graczy SlashClient.', 'Communities <span>with channels</span>', 'Join communities of SlashClient players.'],
  ['me', 'Powiadomienia <span>na bieżąco</span>', 'Nowa wiadomość, wzmianka lub zaproszenie, także przy zamkniętej aplikacji.', 'Notifications <span>right away</span>', 'New messages, mentions and invites, even when the app is closed.'],
];

/** Launcher icons: the legacy square per density, and the adaptive icon's full-bleed layer (108 dp). */
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

async function render(win, file, query, width, height) {
  win.setContentSize(width, height);
  await win.loadFile(file, { query });
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode()))).then(() => new Promise((r) => setTimeout(r, 500)))');
  let image = await win.webContents.capturePage();
  if (image.getSize().width !== width || image.getSize().height !== height) image = image.resize({ width, height, quality: 'best' });
  return image;
}

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1080, height: 1920, show: false, frame: false, useContentSize: true, enableLargerThanScreen: true, webPreferences: { offscreen: true } });
  win.webContents.setFrameRate(5);

  // the store icon: the app's full-bleed (maskable) one, Google Play rounds it itself
  const maskable = nativeImage.createFromPath(path.join(root, 'server', 'web', 'app', 'icon-maskable-512.png'));
  fs.writeFileSync(path.join(store, 'icon-512.png'), maskable.toPNG());

  fs.writeFileSync(path.join(store, 'feature-graphic.png'), (await render(win, path.join(__dirname, 'play', 'feature.html'), {}, 1024, 500)).toPNG());

  for (const lang of ['pl', 'en']) {
    const dir = path.join(store, 'screenshots', lang);
    fs.mkdirSync(dir, { recursive: true });
    for (const [i, [name, plTitle, plSub, enTitle, enSub]] of SHOTS.entries()) {
      const shot = `../../android/store/raw/${name}${lang === 'en' && fs.existsSync(path.join(store, 'raw', `${name}-en.png`)) ? '-en' : ''}.png`;
      const query = { shot, title: lang === 'pl' ? plTitle : enTitle, sub: lang === 'pl' ? plSub : enSub };
      fs.writeFileSync(path.join(dir, `${i + 1}-${name}.png`), (await render(win, path.join(__dirname, 'play', 'frame.html'), query, 1080, 1920)).toPNG());
    }
  }

  const square = nativeImage.createFromPath(path.join(root, 'server', 'web', 'app', 'icon-512.png'));
  for (const [density, scale] of Object.entries(DENSITIES)) {
    const dir = path.join(res, `mipmap-${density}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), square.resize({ width: 48 * scale, height: 48 * scale, quality: 'best' }).toPNG());
    fs.writeFileSync(path.join(dir, 'ic_launcher_background.png'), maskable.resize({ width: 108 * scale, height: 108 * scale, quality: 'best' }).toPNG());
  }
  fs.mkdirSync(path.join(res, 'drawable'), { recursive: true });
  fs.writeFileSync(path.join(res, 'drawable', 'splash.png'), square.resize({ width: 192, height: 192, quality: 'best' }).toPNG());

  console.log(`Grafiki do Sklepu Play: ${store}`);
  app.quit();
}).catch((err) => {
  console.error(err);
  app.exit(1);
});

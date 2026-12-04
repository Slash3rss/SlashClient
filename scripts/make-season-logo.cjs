// Makes SlashClient HUD's seasonal logos (the menus' and the loading screen's, ui/Season) as the launcher draws them
// (src/renderer/season.ts): the mod's icon.png with the blue turned orange and a carved pumpkin in its corner for
// Halloween, for Independence Day turned red with the letter's upper part white, for Christmas turned green with
// a Santa hat on its top-left corner and for the New Year the usual logo with gold sparkles on its top-right corner.
// Run with: npx electron scripts/make-season-logo.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'hud/src/main/resources/assets/slashclient-hud');
const source = fs.readFileSync(path.join(dir, 'icon.png')).toString('base64');

// Christmas' Santa hat and the New Year's sparkles, over the usual logo already drawn
const extras = `
function extra(x, size, season) {
  if (season === 'christmas') {
    x.save();
    x.translate(size * 0.24, size * 0.2);
    x.rotate(-0.42);
    const s = size / 128;
    // the red hat, its tip bending to the left, a white brim and pompom
    x.beginPath();
    x.moveTo(-17 * s, 8 * s);
    x.quadraticCurveTo(-8 * s, -16 * s, -2 * s, -20 * s);
    x.quadraticCurveTo(-18 * s, -24 * s, -24 * s, -16 * s);
    x.quadraticCurveTo(-8 * s, -30 * s, 6 * s, -18 * s);
    x.quadraticCurveTo(14 * s, -6 * s, 17 * s, 8 * s);
    x.closePath();
    const red = x.createLinearGradient(-17 * s, -20 * s, 17 * s, 8 * s);
    red.addColorStop(0, '#ef4444'); red.addColorStop(1, '#b91c1c');
    x.fillStyle = red;
    x.shadowColor = 'rgba(0, 0, 0, .45)'; x.shadowBlur = 4 * s; x.shadowOffsetY = 1.5 * s;
    x.fill();
    x.shadowColor = 'transparent';
    x.fillStyle = '#f8fafc';
    x.beginPath();
    x.roundRect(-21 * s, 4 * s, 42 * s, 10 * s, 5 * s);
    x.fill();
    x.beginPath();
    x.arc(-24 * s, -16 * s, 6 * s, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = 'rgba(148, 163, 184, .55)';
    x.fillRect(-19 * s, 11 * s, 38 * s, 1.5 * s);
    x.restore();
  } else {
    // a big four-pointed gold sparkle and two smaller ones, silver
    const star = (cx, cy, r, color) => {
      x.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 - Math.PI / 2, d = i % 2 ? r * 0.28 : r;
        x.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
      }
      x.closePath();
      x.fillStyle = color;
      x.fill();
    };
    x.shadowColor = 'rgba(250, 204, 21, .9)'; x.shadowBlur = size * 0.06;
    star(size * 0.8, size * 0.2, size * 0.15, '#facc15');
    star(size * 0.8, size * 0.2, size * 0.07, '#fef9c3');
    x.shadowColor = 'rgba(226, 232, 240, .8)'; x.shadowBlur = size * 0.04;
    star(size * 0.64, size * 0.1, size * 0.06, '#e2e8f0');
    star(size * 0.92, size * 0.37, size * 0.05, '#fde68a');
  }
  return x.canvas.toDataURL('image/png');
}`;

const draw = (season) => `${extras}
(async () => {
  const img = new Image();
  img.src = 'data:image/png;base64,${source}';
  await img.decode();
  const size = img.naturalWidth;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  // the usual logo first: where it is light is the letter
  x.drawImage(img, 0, 0, size, size);
  const plain = x.getImageData(0, 0, size, size);
  if (${season === 'christmas'}) {
    // the tile turned green under the hat, as the launcher's (season.ts makeLogo)
    x.clearRect(0, 0, size, size);
    x.filter = 'hue-rotate(-95deg) saturate(1.2)';
    x.drawImage(img, 0, 0, size, size);
    x.filter = 'none';
  }
  if (${season === 'christmas' || season === 'newyear'}) return extra(x, size, '${season}');
  x.clearRect(0, 0, size, size);
  x.filter = ${season === 'halloween' ? "'hue-rotate(170deg) saturate(1.25)'" : "'hue-rotate(145deg) saturate(3) brightness(1.15)'"};
  x.drawImage(img, 0, 0, size, size);
  x.filter = 'none';
  if (${season === 'halloween'}) {
    const px = size * 0.8, py = size * 0.8, r = size * 0.14;
    for (const [dx, w] of [[-0.45, 0.6], [0.45, 0.6], [0, 0.7]]) {
      x.beginPath();
      x.ellipse(px + dx * r, py, r * w, r * 0.8, 0, 0, Math.PI * 2);
      x.fillStyle = dx === 0 ? '#f97316' : '#ea580c';
      x.fill();
    }
    x.fillStyle = '#4d7c0f';
    x.fillRect(px - r * 0.08, py - r * 1.05, r * 0.16, r * 0.3);
    x.fillStyle = 'rgba(254, 240, 138, .9)';
    x.beginPath();
    x.moveTo(px - r * 0.42, py - r * 0.2); x.lineTo(px - r * 0.22, py - r * 0.42); x.lineTo(px - r * 0.12, py - r * 0.15);
    x.moveTo(px + r * 0.42, py - r * 0.2); x.lineTo(px + r * 0.22, py - r * 0.42); x.lineTo(px + r * 0.12, py - r * 0.15);
    x.moveTo(px - r * 0.45, py + r * 0.15); x.lineTo(px - r * 0.2, py + r * 0.4); x.lineTo(px, py + r * 0.25);
    x.lineTo(px + r * 0.2, py + r * 0.4); x.lineTo(px + r * 0.45, py + r * 0.15);
    x.closePath();
    x.fill();
  } else {
    // the tile red, the letter's light upper part white
    const image = x.getImageData(0, 0, size, size);
    const d = image.data, p = plain.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = (0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]) / 255;
      if (lum > 0.55) d[i] = d[i + 1] = d[i + 2] = 235 + lum * 20;
    }
    x.putImageData(image, 0, 0);
  }
  return c.toDataURL('image/png');
})()`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  for (const season of ['halloween', 'independence', 'christmas', 'newyear']) {
    const url = await win.webContents.executeJavaScript(draw(season));
    const out = path.join(dir, `icon-${season}.png`);
    fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${out}`);
  }
  app.quit();
});

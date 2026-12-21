/**
 * The seasonal looks. Around Halloween (25 October – 2 November) the launcher turns orange and violet,
 * bats fly over the sky, pumpkins glow at the bottom of the side bar and cobwebs hang at the top. Around
 * Poland's Independence Day (8 – 12 November) it turns white and red: bunting hangs across the top,
 * white and red confetti drifts down the sky and a flag waves at the bottom of the side bar over
 * "POLSKA GUROM!". From Saint Nicholas' Day to Boxing Day (6 – 26 December) it is Christmas: red, green
 * and gold, snow falls, a string of coloured lights twinkles across the top, a decorated tree with presents
 * stands at the bottom of the side bar over "Wesołych Świąt!" and the logo wears a Santa hat. Over New
 * Year's Eve (30 December – 2 January) it turns night blue and gold, fireworks burst over the sky and the
 * coming year shines at the bottom of the side bar. On by itself in that time; a player switches it off
 * in Settings ("Wygląd sezonowy"), an admin for everyone in the panel (Funkcje → "Wygląd sezonowy").
 * With fewer animations nothing moves. A player can also put any of them on by hand in the theme window
 * ("Motywy eventowe"), on any day, and go back to the date's look there; an admin can take that away
 * (Funkcje → "Ręczny wybór wyglądu sezonowego").
 */

import { t as tr } from '../shared/i18n';

export type SeasonId = 'halloween' | 'independence' | 'christmas' | 'newyear';
export const SEASONS: SeasonId[] = ['halloween', 'independence', 'christmas', 'newyear'];

/** The season of the day (the player's own calendar), or null outside them. */
export function seasonOf(d = new Date()): SeasonId | null {
  const month = d.getMonth();
  const day = d.getDate();
  if ((month === 9 && day >= 25) || (month === 10 && day <= 2)) return 'halloween';
  if (month === 10 && day >= 8 && day <= 12) return 'independence';
  if (month === 11 && day >= 6 && day <= 26) return 'christmas';
  if ((month === 11 && day >= 30) || (month === 0 && day <= 2)) return 'newyear';
  return null;
}

/** The year New Year's Eve looks forward to: the next one on 30 – 31 December, this one from 1 January. */
export function newYearOf(d = new Date()): number {
  return d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();
}

/** Whether the day is in the Halloween season. */
export function halloweenSeason(d = new Date()): boolean {
  return seasonOf(d) === 'halloween';
}

interface Bat { x: number; y: number; vx: number; vy: number; size: number; phase: number; speed: number }
/** A scrap of confetti: white or red, turning as it falls. */
interface Scrap { x: number; y: number; vy: number; drift: number; size: number; phase: number; spin: number; red: boolean }

/** A firework: where it burst, how long ago (s), how long it shines, and its sparks' speeds (px/s). */
interface Burst { x: number; y: number; age: number; life: number; sparks: { vx: number; vy: number; color: string }[] }

interface SeasonDeps {
  /** The player's setting (on unless switched off). */
  settingOn: () => boolean;
  /** The admin's switch (on unless the server says otherwise); undefined until the server has answered. */
  featureOn: () => boolean | undefined;
  /** Fewer animations: the bats and the confetti are drawn once and stay. */
  reduced: () => boolean;
  /** The window's (and the taskbar's) icon: a picture as a PNG data URL, or null for the usual one. */
  setWindowIcon?: (dataUrl: string | null) => unknown;
  /** The usual logo: logo.png, or the one with a DEV or BETA tag. */
  plainLogo?: () => string;
  /** The splash's usual logo: the animated one, or the still one with fewer animations or a tag. */
  splashLogo?: () => string;
  /** 'dev' or 'beta': the tag drawn over the season's logo too (logo-<tag>-tag.png), '' for none. */
  logoTag?: () => string;
  /**
   * The look the player picked by hand (shown on any day, even with the setting off), null for the date's;
   * undefined while the settings are not read yet.
   */
  picked?: () => SeasonId | null | undefined;
  /** Tells the game whether the look is allowed (the next game started gets it). */
  setAllowed?: (on: boolean) => unknown;
}

const WEB = `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round">
  <path d="M0 0 L120 120 M0 0 L60 120 M0 0 L120 60 M0 0 L0 120 M0 0 L120 0"/>
  <path d="M0 24 Q14 18 24 0 M0 48 Q28 36 34 26 Q40 14 48 0 M0 76 Q30 64 44 50 Q56 34 62 24 Q68 12 76 0 M0 104 Q36 92 56 72 Q72 52 82 42 Q92 24 104 0"/>
</svg>`;

/** White and red bunting: a cord sagging across the top with pennants hanging from it, one colour after the other. */
function bunting(): string {
  // the cord: a curve from (0, 3) through (480, 37) to (960, 3); its height at any x along it
  const cord = (x: number) => {
    const s = x / 960;
    return 3 + 68 * s * (1 - s);
  };
  const flags: string[] = [];
  for (let i = 0; i < 24; i++) {
    const x = 10 + i * 40;
    // both top corners on the cord, the tip hanging straight down from between them
    const y1 = cord(x), y2 = cord(x + 28);
    flags.push(`<path d="M${x} ${y1.toFixed(1)} L${x + 28} ${y2.toFixed(1)} L${x + 14} ${((y1 + y2) / 2 + 24).toFixed(1)} Z" fill="${i % 2 ? '#dc2626' : '#f8fafc'}"/>`);
  }
  return `<svg viewBox="0 0 960 48" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M0 3 Q480 37 960 3" fill="none" stroke="rgba(226, 232, 240, .5)" stroke-width="1.5"/>${flags.join('')}
</svg>`;
}

/** Christmas lights: a dark cord sagging across the top in three swags, coloured bulbs hanging from it, twinkling one after another (style.css). */
function lights(): string {
  const colors = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#f97316', '#e879f9'];
  // three swags, each the curve from one hook (y 4) through its control point (y 48) to the next: its height at x
  const swag = (x: number) => {
    const s = (x % 320) / 320;
    return 4 + 88 * s * (1 - s);
  };
  const bulbs: string[] = [];
  for (let i = 0; i < 30; i++) {
    const x = 16 + i * 32;
    const y = swag(x);
    const c = colors[i % colors.length];
    bulbs.push(`<g class="season-bulb" style="--c:${c};animation-delay:${((i * 0.37) % 2.4).toFixed(2)}s">`
      + `<rect x="${x - 2}" y="${(y - 1).toFixed(1)}" width="4" height="4" rx="1" fill="#1f2937"/>`
      + `<ellipse cx="${x}" cy="${(y + 8).toFixed(1)}" rx="4" ry="6" fill="${c}"/></g>`);
  }
  const cord = [0, 320, 640].map((x0) => `M${x0} 4 Q${x0 + 160} 48 ${x0 + 320} 4`).join(' ');
  return `<svg viewBox="0 0 960 40" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
  <path d="${cord}" fill="none" stroke="rgba(15, 23, 42, .9)" stroke-width="2"/>${bulbs.join('')}
</svg>`;
}

/** Whether the look was allowed last time (the player's setting and the admin's switch), for the splash before either is known. */
const REMEMBER = 'slashclient.season';
function remembered(): boolean {
  try {
    return localStorage.getItem(REMEMBER) !== 'off';
  } catch {
    return true;
  }
}
/** The look picked by hand last time, for the splash. */
const REMEMBER_PICK = 'slashclient.season.pick';
function rememberedPick(): SeasonId | null {
  try {
    const id = localStorage.getItem(REMEMBER_PICK) as SeasonId | null;
    return id && SEASONS.includes(id) ? id : null;
  } catch {
    return null;
  }
}

export function initSeason(deps: SeasonDeps) {
  const root = document.documentElement;
  // the splash already in the season's colours, from the first frame
  const pickedBefore = remembered() ? rememberedPick() : null;
  const today = pickedBefore ?? seasonOf();
  if (today && (pickedBefore || remembered())) root.classList.add(`season-${today}`);
  const canvas = document.createElement('canvas');
  canvas.className = 'season-sky';
  canvas.setAttribute('aria-hidden', 'true');
  // the pumpkins (or the flag) sit in the side bar's empty bottom, where the panels do not cover them
  const patch = document.createElement('canvas');
  patch.className = 'season-pumpkins';
  patch.setAttribute('aria-hidden', 'true');
  const PATCH_W = 150, PATCH_H = 72;
  const webs = ['left', 'right'].map((side) => {
    const web = document.createElement('div');
    web.className = `season-web season-web-${side}`;
    web.setAttribute('aria-hidden', 'true');
    web.innerHTML = WEB;
    return web;
  });
  const garland = document.createElement('div');
  garland.className = 'season-bunting';
  garland.setAttribute('aria-hidden', 'true');
  garland.innerHTML = bunting();
  // the bunting ends before the theme and shop buttons in the top right (and the window's own buttons there)
  const fitBunting = () => {
    const actions = document.querySelector('.top-actions');
    const left = actions ? actions.getBoundingClientRect().left : innerWidth;
    garland.style.right = `${Math.max(0, Math.round(innerWidth - left + 10))}px`;
  };
  const string = document.createElement('div');
  string.className = 'season-bunting season-lights';
  string.setAttribute('aria-hidden', 'true');
  string.innerHTML = lights();
  const fitTop = () => {
    fitBunting();
    string.style.right = garland.style.right;
  };
  const actions = document.querySelector('.top-actions');
  if (actions && 'ResizeObserver' in window) new ResizeObserver(fitTop).observe(actions);
  const ctx = canvas.getContext('2d');
  const pctx = patch.getContext('2d');
  let bats: Bat[] = [];
  let scraps: Scrap[] = [];
  let flakes: Scrap[] = [];
  let bursts: Burst[] = [];
  let nextBurst = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let on: SeasonId | null = null;
  let last = performance.now();

  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    canvas.style.width = `${innerWidth}px`;
    canvas.style.height = `${innerHeight}px`;
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    patch.width = PATCH_W * dpr;
    patch.height = PATCH_H * dpr;
    patch.style.width = `${PATCH_W}px`;
    patch.style.height = `${PATCH_H}px`;
    pctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    fitPatch();
    // after the top buttons found their place on this resize (app.ts, placeTopSparks)
    requestAnimationFrame(fitTop);
    const count = Math.max(4, Math.min(9, Math.round(innerWidth / 180)));
    bats = Array.from({ length: count }, () => ({
      x: Math.random() * innerWidth,
      y: 40 + Math.random() * innerHeight * 0.55,
      vx: (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 18),
      vy: (Math.random() - 0.5) * 6,
      size: 11 + Math.random() * 9,
      phase: Math.random() * Math.PI * 2,
      speed: 7 + Math.random() * 5,
    }));
    scraps = Array.from({ length: Math.max(14, Math.min(40, Math.round(innerWidth / 40))) }, (_, i) => ({
      x: Math.random() * innerWidth,
      y: Math.random() * innerHeight,
      vy: 14 + Math.random() * 20,
      drift: 6 + Math.random() * 10,
      size: 3 + Math.random() * 4,
      phase: Math.random() * Math.PI * 2,
      spin: 1.5 + Math.random() * 3,
      red: i % 2 === 1,
    }));
    flakes = Array.from({ length: Math.max(24, Math.min(70, Math.round(innerWidth / 22))) }, () => ({
      x: Math.random() * innerWidth,
      y: Math.random() * innerHeight,
      vy: 10 + Math.random() * 18,
      drift: 8 + Math.random() * 14,
      size: 1 + Math.random() * 2.4,
      phase: Math.random() * Math.PI * 2,
      spin: 0,
      red: false,
    }));
    // with fewer animations a few bursts stay on the sky, as if caught at their brightest
    bursts = [];
    if (deps.reduced()) for (let i = 0; i < 3; i++) bursts.push(burst(innerWidth * (0.2 + 0.3 * i), innerHeight * (0.2 + 0.12 * (i % 2)), 0.35));
  };

  /** A firework bursting at (x, y): sparks flying out in a ring, in one or two colours; `age` in seconds already gone. */
  const FIREWORK = ['#facc15', '#fde68a', '#e2e8f0', '#60a5fa', '#f472b6', '#4ade80'];
  function burst(x: number, y: number, age = 0): Burst {
    const color = FIREWORK[Math.floor(Math.random() * FIREWORK.length)];
    const second = Math.random() < 0.4 ? FIREWORK[Math.floor(Math.random() * FIREWORK.length)] : color;
    const n = 36 + Math.floor(Math.random() * 20);
    const power = 90 + Math.random() * 70;
    const sparks = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.1;
      const v = power * (0.75 + Math.random() * 0.25);
      return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, color: i % 2 ? second : color };
    });
    return { x, y, age, life: 1.6 + Math.random() * 0.6, sparks };
  }

  /** The logo in the season's colours with its sign in the corner (made once per season, from logo.png). */
  const logos = new Map<SeasonId, Promise<string | undefined>>();
  const makeLogo = async (season: SeasonId): Promise<string | undefined> => {
    const img = new Image();
    img.src = 'logo.png';
    await img.decode();
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    if (!x) return undefined;
    // where the tile is drawn: the whole picture, or (Christmas) a bit smaller in the bottom right, making room for the hat
    let at = 0, side = size;
    // Halloween: the blue turned orange, the night sky purple, a pumpkin in the corner
    if (season === 'halloween') {
      x.filter = 'hue-rotate(170deg) saturate(1.25)';
      x.drawImage(img, 0, 0, size, size);
      x.filter = 'none';
      pumpkin(x, size * 0.8, size * 0.8, size * 0.14, 0, false);
    } else if (season === 'christmas') {
      // Christmas: the tile turned green and a Santa hat pulled onto its top left corner
      at = size * 0.133;
      side = size * 0.86;
      x.filter = 'hue-rotate(-95deg) saturate(1.2)';
      x.drawImage(img, at, at, side, side);
      x.filter = 'none';
      santaHat(x, size * 0.33, size * 0.33, size * 0.4);
    } else if (season === 'newyear') {
      // New Year: the usual night-blue logo with a golden sparkle in its corner
      x.drawImage(img, 0, 0, size, size);
      sparkle(x, size * 0.8, size * 0.2, size * 0.16, '#facc15');
      sparkle(x, size * 0.66, size * 0.1, size * 0.06, '#fef9c3');
    } else {
      x.drawImage(img, 0, 0, size, size);
      const plain = x.getImageData(0, 0, size, size);
      x.clearRect(0, 0, size, size);
      x.filter = 'hue-rotate(145deg) saturate(3) brightness(1.15)';
      x.drawImage(img, 0, 0, size, size);
      x.filter = 'none';
      whiteAndRed(x, size, plain);
    }
    // a launcher run from the code or a beta keeps its tag in every season
    const tag = deps.logoTag?.();
    if (tag) {
      const label = new Image();
      label.src = `logo-${tag}-tag.png`;
      await label.decode().then(() => x.drawImage(label, at, at, side, side)).catch(() => {});
    }
    return c.toDataURL('image/png');
  };
  /**
   * Independence Day's logo: the tile turned red (drawn so on `x`) and the letter's light upper part white
   * (where the usual logo, `plain`, is light), so it reads white and red.
   */
  function whiteAndRed(x: CanvasRenderingContext2D, size: number, plain: ImageData) {
    const image = x.getImageData(0, 0, size, size);
    const d = image.data, p = plain.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = (0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]) / 255;
      if (lum <= 0.55) continue;
      const white = 235 + lum * 20;
      d[i] = d[i + 1] = d[i + 2] = white;
    }
    x.putImageData(image, 0, 0);
  }

  /** The logos on the page (the side bar's, the splash's, any other marked .season-logo) and the window's icon: the season's, or back to the usual. */
  let logoShown: SeasonId | null = null;
  async function logo(season: SeasonId | null) {
    logoShown = season;
    let url: string | undefined;
    if (season) {
      if (!logos.has(season)) logos.set(season, makeLogo(season).catch(() => undefined));
      url = await logos.get(season);
    }
    // switched again while the picture was being made: the later call decides
    if (logoShown !== season) return;
    for (const img of document.querySelectorAll<HTMLImageElement>('.brand-logo, .splash-logo, .season-logo')) {
      const usual = (img.classList.contains('splash-logo') ? deps.splashLogo?.() : undefined) ?? deps.plainLogo?.() ?? 'logo.png';
      img.src = url ?? usual;
    }
    deps.setWindowIcon?.(url ?? null);
  }

  /**
   * A Santa hat pulled onto a top left corner: its brim `w` long across the corner, slanted, its middle at (cx, cy),
   * the corner hidden inside the red cap, whose tip flops over to the left with the pompom. Under the brim a soft shadow
   * falls on the tile, so the hat looks worn rather than lying on top.
   */
  function santaHat(x: CanvasRenderingContext2D, cx: number, cy: number, w: number) {
    const h = w * 0.56;
    x.save();
    x.translate(cx, cy);
    x.rotate(-Math.PI / 4);
    // drawn mirrored, so the tip falls over to the left
    x.scale(-1, 1);
    x.save();
    x.fillStyle = 'rgba(0, 0, 0, 0.45)';
    x.filter = `blur(${w * 0.05}px)`;
    x.beginPath();
    x.roundRect(-w * 0.5, w * 0.02, w, w * 0.14, w * 0.07);
    x.fill();
    x.restore();
    const red = x.createLinearGradient(-w * 0.4, -h, w * 0.3, 0);
    red.addColorStop(0, '#f05252');
    red.addColorStop(1, '#a91b1b');
    x.fillStyle = red;
    x.beginPath();
    x.moveTo(-w * 0.48, 0);
    x.bezierCurveTo(-w * 0.5, -h * 0.7, -w * 0.15, -h, w * 0.15, -h);
    x.bezierCurveTo(w * 0.45, -h, w * 0.62, -h * 0.8, w * 0.66, -h * 0.45);
    x.quadraticCurveTo(w * 0.42, -h * 0.55, w * 0.48, 0);
    x.closePath();
    x.fill();
    // a fold of shade where the tip flops over
    x.fillStyle = 'rgba(0, 0, 0, 0.18)';
    x.beginPath();
    x.moveTo(w * 0.2, 0);
    x.quadraticCurveTo(w * 0.36, -h * 0.5, w * 0.62, -h * 0.5);
    x.quadraticCurveTo(w * 0.42, -h * 0.55, w * 0.48, 0);
    x.closePath();
    x.fill();
    // the white fur brim and the pompom
    const fur = x.createLinearGradient(0, -w * 0.12, 0, w * 0.12);
    fur.addColorStop(0, '#ffffff');
    fur.addColorStop(1, '#d7dde5');
    x.fillStyle = fur;
    x.beginPath();
    x.roundRect(-w * 0.56, -w * 0.11, w * 1.12, w * 0.22, w * 0.11);
    x.fill();
    x.beginPath();
    x.arc(w * 0.66, -h * 0.45, w * 0.12, 0, Math.PI * 2);
    x.fill();
    x.restore();
  }

  /** A four-pointed sparkle `r` from its middle to a point. */
  function sparkle(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
    x.save();
    x.fillStyle = color;
    x.shadowColor = color;
    x.shadowBlur = r * 0.6;
    x.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const d = i % 2 ? r * 0.28 : r;
      x.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    }
    x.closePath();
    x.fill();
    x.restore();
  }

  /** A little Christmas tree `h` tall standing on (x, y): three green tiers, a gold star, baubles twinkling (`t` in ms). */
  function tree(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, t: number, still: boolean) {
    // the trunk
    ctx.fillStyle = '#78350f';
    ctx.fillRect(x - h * 0.06, y - h * 0.12, h * 0.12, h * 0.12);
    // the tiers, widest at the bottom
    const tiers = [[0.12, 0.62, 0.4], [0.36, 0.84, 0.32], [0.58, 1, 0.24]] as const;
    for (const [bottom, top, half] of tiers) {
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.moveTo(x - h * half, y - h * bottom);
      ctx.lineTo(x, y - h * top);
      ctx.lineTo(x + h * half, y - h * bottom);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#166534';
      ctx.fillRect(x - h * half, y - h * bottom - 1, h * half * 2, 1.5);
    }
    // the baubles, each lit in turn
    const baubles = [[-0.22, 0.2, '#ef4444'], [0.18, 0.24, '#facc15'], [-0.08, 0.42, '#3b82f6'], [0.14, 0.5, '#ef4444'], [-0.12, 0.66, '#facc15'], [0.06, 0.78, '#e879f9']] as const;
    baubles.forEach(([dx, dy, c], i) => {
      const lit = still ? 1 : 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t / 260 + i * 1.7));
      ctx.globalAlpha = lit;
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x + dx * h, y - dy * h, h * 0.045, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    // the star on top
    sparkle(ctx, x, y - h * 1.02, h * 0.11, '#facc15');
  }

  /** A present `s` big standing on (x, y): a box in `color` with a ribbon and a bow. */
  function present(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, ribbon: string) {
    ctx.fillStyle = color;
    ctx.fillRect(x - s / 2, y - s, s, s);
    ctx.fillStyle = ribbon;
    ctx.fillRect(x - s * 0.08, y - s, s * 0.16, s);
    ctx.fillRect(x - s / 2, y - s * 0.6, s, s * 0.14);
    ctx.beginPath();
    ctx.ellipse(x - s * 0.17, y - s - 2, s * 0.17, s * 0.1, -0.4, 0, Math.PI * 2);
    ctx.ellipse(x + s * 0.17, y - s - 2, s * 0.17, s * 0.1, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  /** A line in gold, softly glowing, shrunk to fit `maxW` (`size` the largest font size it may have). */
  function golden(ctx: CanvasRenderingContext2D, text: string, cx: number, baseline: number, size: number, maxW: number, t: number, still: boolean) {
    ctx.save();
    let px = size;
    ctx.font = `800 ${px}px Inter, system-ui, sans-serif`;
    while (px > 8 && ctx.measureText(text).width > maxW) ctx.font = `800 ${--px}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const gold = ctx.createLinearGradient(0, baseline - px, 0, baseline + 2);
    gold.addColorStop(0, '#fef9c3');
    gold.addColorStop(0.5, '#facc15');
    gold.addColorStop(1, '#ca8a04');
    const glow = still ? 1 : 0.7 + 0.3 * Math.sin(t / 400);
    ctx.shadowColor = `rgba(250, 204, 21, ${(0.7 * glow).toFixed(2)})`;
    ctx.shadowBlur = 6;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(66, 32, 6, .9)';
    ctx.strokeText(text, cx, baseline);
    ctx.shadowBlur = 0;
    ctx.fillStyle = gold;
    ctx.fillText(text, cx, baseline);
    ctx.restore();
  }

  /** Snow falling (or caught still) over the sky. */
  function snow(t: number, dt: number, still: boolean) {
    if (!ctx) return;
    for (const f of flakes) {
      if (!still) {
        f.y += f.vy * dt;
        f.x += Math.sin(t / 1300 + f.phase) * f.drift * dt;
        if (f.y > innerHeight + 6) {
          f.y = -6;
          f.x = Math.random() * innerWidth;
        }
      }
      ctx.fillStyle = `rgba(248, 250, 252, ${(0.35 + f.size * 0.15).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Fireworks: a new one now and then high over the page, its sparks slowing, falling and fading. */
  function fireworks(t: number, dt: number, still: boolean) {
    if (!ctx) return;
    if (!still) {
      if (t >= nextBurst) {
        bursts.push(burst(innerWidth * (0.12 + Math.random() * 0.76), innerHeight * (0.12 + Math.random() * 0.35)));
        nextBurst = t + 700 + Math.random() * 1500;
      }
      for (const b of bursts) b.age += dt;
      bursts = bursts.filter((b) => b.age < b.life);
    }
    for (const b of bursts) {
      const k = b.age / b.life;
      // flying out fast and slowing (air), falling a little more as time goes (gravity)
      const reach = (1 - Math.exp(-b.age * 2.4)) / 2.4;
      const drop = 26 * b.age * b.age;
      ctx.globalAlpha = Math.max(0, 1 - k) * 0.85;
      for (const s of b.sparks) {
        const sx = b.x + s.vx * reach, sy = b.y + s.vy * reach + drop;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.6 * (1 - k * 0.6), 0, Math.PI * 2);
        ctx.fill();
        // a short tail back toward the middle
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(b.x + s.vx * reach * 0.86, b.y + s.vy * reach * 0.86 + drop * 0.9);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** The pumpkins or the flag only where the side bar has room under its menu: they never cover a button. */
  function fitPatch() {
    const bar = patch.parentElement;
    const last = bar ? [...bar.children].filter((c) => c !== patch).at(-1) : undefined;
    if (!bar || !last) return;
    const free = bar.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
    patch.hidden = free < PATCH_H + 14;
  }

  /** A bat's silhouette: a small body and two wings that beat (`flap` from -1 to 1). */
  function bat(b: Bat, flap: number) {
    if (!ctx) return;
    const s = b.size;
    const lift = flap * s * 0.55;
    ctx.save();
    ctx.translate(b.x, b.y);
    if (b.vx < 0) ctx.scale(-1, 1);
    ctx.fillStyle = 'rgba(12, 8, 20, .85)';
    ctx.strokeStyle = 'rgba(251, 146, 60, .35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    // the right wing, scalloped along its lower edge
    ctx.quadraticCurveTo(s * 0.6, -s * 0.5 - lift, s * 1.6, -s * 0.2 - lift);
    ctx.quadraticCurveTo(s * 1.3, s * 0.1 - lift * 0.4, s * 1.1, s * 0.2 - lift * 0.2);
    ctx.quadraticCurveTo(s * 0.8, 0, s * 0.6, s * 0.3);
    ctx.quadraticCurveTo(s * 0.4, s * 0.1, 0, s * 0.35);
    // and the left one
    ctx.quadraticCurveTo(-s * 0.4, s * 0.1, -s * 0.6, s * 0.3);
    ctx.quadraticCurveTo(-s * 0.8, 0, -s * 1.1, s * 0.2 - lift * 0.2);
    ctx.quadraticCurveTo(-s * 1.3, s * 0.1 - lift * 0.4, -s * 1.6, -s * 0.2 - lift);
    ctx.quadraticCurveTo(-s * 0.6, -s * 0.5 - lift, 0, 0);
    ctx.fill();
    ctx.stroke();
    // the head with its ears
    ctx.beginPath();
    ctx.arc(0, -s * 0.05, s * 0.22, 0, Math.PI * 2);
    ctx.moveTo(-s * 0.15, -s * 0.2);
    ctx.lineTo(-s * 0.1, -s * 0.45);
    ctx.lineTo(-s * 0.02, -s * 0.22);
    ctx.moveTo(s * 0.15, -s * 0.2);
    ctx.lineTo(s * 0.1, -s * 0.45);
    ctx.lineTo(s * 0.02, -s * 0.22);
    ctx.fill();
    ctx.restore();
  }

  /** A pumpkin glowing on the ground: ribs, a stem and a carved face lit from inside. */
  function pumpkin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, glowing = true) {
    const flicker = deps.reduced() || !glowing ? 1 : 0.85 + 0.15 * Math.sin(t / 180 + x);
    // the glow around it (not in the icon: the picture's edge would cut it into a square)
    if (glowing) {
      const glow = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 3);
      glow.addColorStop(0, `rgba(249, 115, 22, ${0.28 * flicker})`);
      glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
    }
    for (const [dx, w] of [[-0.45, 0.6], [0.45, 0.6], [0, 0.7]] as const) {
      ctx.beginPath();
      ctx.ellipse(x + dx * r, y, r * w, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fillStyle = dx === 0 ? '#f97316' : '#ea580c';
      ctx.fill();
    }
    ctx.fillStyle = '#4d7c0f';
    ctx.fillRect(x - r * 0.08, y - r * 1.05, r * 0.16, r * 0.3);
    ctx.fillStyle = `rgba(254, 240, 138, ${0.9 * flicker})`;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.42, y - r * 0.2);
    ctx.lineTo(x - r * 0.22, y - r * 0.42);
    ctx.lineTo(x - r * 0.12, y - r * 0.15);
    ctx.moveTo(x + r * 0.42, y - r * 0.2);
    ctx.lineTo(x + r * 0.22, y - r * 0.42);
    ctx.lineTo(x + r * 0.12, y - r * 0.15);
    ctx.moveTo(x - r * 0.45, y + r * 0.15);
    ctx.lineTo(x - r * 0.2, y + r * 0.4);
    ctx.lineTo(x, y + r * 0.25);
    ctx.lineTo(x + r * 0.2, y + r * 0.4);
    ctx.lineTo(x + r * 0.45, y + r * 0.15);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * Poland's flag on its pole, `w` wide from the pole at (x, y), white over red, waving (`t` in ms; still in
   * the icon and with fewer animations).
   */
  function flag(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, t: number, still: boolean) {
    const h = w * 0.62;
    // the pole
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x - w * 0.05, y - h * 0.15, w * 0.05, h * 1.45);
    ctx.beginPath();
    ctx.arc(x - w * 0.025, y - h * 0.18, w * 0.045, 0, Math.PI * 2);
    ctx.fill();
    // the cloth in thin strips, each lifted by the wave further from the pole
    const strips = 24;
    for (let i = 0; i < strips; i++) {
      const sx = x + (i / strips) * w;
      const wave = still ? Math.sin(i / 4) * h * 0.04 : Math.sin(t / 260 - i / 3.2) * h * 0.07 * (i / strips);
      const shade = 1 - (still ? 0 : 0.12 * (0.5 + 0.5 * Math.sin(t / 260 - i / 3.2 + 1)));
      ctx.fillStyle = `rgb(${Math.round(248 * shade)}, ${Math.round(250 * shade)}, ${Math.round(252 * shade)})`;
      ctx.fillRect(sx, y + wave, w / strips + 0.6, h / 2);
      ctx.fillStyle = `rgb(${Math.round(220 * shade)}, ${Math.round(38 * shade)}, ${Math.round(38 * shade)})`;
      ctx.fillRect(sx, y + wave + h / 2, w / strips + 0.6, h / 2);
    }
  }

  /**
   * A line on fire: flames licking up from behind its letters, the letters themselves yellow at the top,
   * orange and red below, glowing and flickering (`t` in ms; still with fewer animations).
   */
  function burning(ctx: CanvasRenderingContext2D, text: string, cx: number, baseline: number, t: number, still: boolean) {
    ctx.save();
    ctx.font = '800 12px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    const w = ctx.measureText(text).width;
    // the fire: one soft, rolling edge along the line (lower at its ends), an orange-red body and a
    // shorter yellow heart inside it
    const left = cx - w / 2 - 3, right = cx + w / 2 + 3, foot = baseline - 1;
    const edge = (x: number, scale: number) => {
      const n = still ? 0.6 * Math.sin(x * 0.35) + 0.4 * Math.sin(x * 0.9)
        : 0.5 * Math.sin(x * 0.35 + t / 110) + 0.3 * Math.sin(x * 0.8 - t / 70) + 0.2 * Math.sin(x * 1.7 + t / 45);
      const taper = Math.pow(Math.max(0, Math.sin((Math.PI * (x - left)) / (right - left))), 0.5);
      return foot - (10 + 9 * (0.5 + 0.5 * n)) * scale * taper;
    };
    ctx.filter = 'blur(0.7px)';
    for (const [scale, from, mid, to] of [[1, 'rgba(220, 38, 38, .9)', 'rgba(249, 115, 22, .75)', 'rgba(251, 146, 60, 0)'], [0.5, 'rgba(253, 224, 71, .95)', 'rgba(254, 240, 138, .6)', 'rgba(254, 249, 195, 0)']] as const) {
      const fire = ctx.createLinearGradient(0, foot, 0, foot - 20 * scale);
      fire.addColorStop(0, from);
      fire.addColorStop(0.55, mid);
      fire.addColorStop(1, to);
      ctx.fillStyle = fire;
      ctx.beginPath();
      ctx.moveTo(left, foot);
      for (let x = left; x <= right; x += 1.5) ctx.lineTo(x, edge(x, scale));
      ctx.lineTo(right, foot);
      ctx.closePath();
      ctx.fill();
    }
    ctx.filter = 'none';
    // the letters, hot at the top, glowing
    const flicker = still ? 1 : 0.75 + 0.25 * Math.sin(t / 70) * Math.sin(t / 113);
    const hot = ctx.createLinearGradient(0, baseline - 10, 0, baseline + 1);
    hot.addColorStop(0, '#fef08a');
    hot.addColorStop(0.5, '#fb923c');
    hot.addColorStop(1, '#dc2626');
    ctx.shadowColor = `rgba(249, 115, 22, ${(0.9 * flicker).toFixed(2)})`;
    ctx.shadowBlur = 3 + 3 * flicker;
    // a dark red outline keeps the letters readable in the fire
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(69, 10, 10, .95)';
    ctx.strokeText(text, cx, baseline);
    ctx.shadowBlur = 0;
    ctx.fillStyle = hot;
    ctx.fillText(text, cx, baseline);
    ctx.restore();
  }

  function draw(t: number) {
    if (!ctx) return;
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    const still = deps.reduced();
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (on === 'halloween') {
      for (const b of bats) {
        if (!still) {
          b.x += b.vx * dt;
          b.y += (b.vy + Math.sin(t / 700 + b.phase) * 8) * dt;
          // off one side: back in on the other, at another height
          if (b.x < -40) b.x = innerWidth + 30;
          if (b.x > innerWidth + 40) b.x = -30;
          if (b.y < 30 || b.y > innerHeight * 0.7) b.vy = -b.vy;
        }
        bat(b, still ? 0.3 : Math.sin(t / 1000 * b.speed + b.phase));
      }
    } else if (on === 'christmas') {
      snow(t, dt, still);
    } else if (on === 'newyear') {
      fireworks(t, dt, still);
    } else {
      for (const s of scraps) {
        if (!still) {
          s.y += s.vy * dt;
          s.x += Math.sin(t / 900 + s.phase) * s.drift * dt;
          // through the bottom: again from the top, somewhere else
          if (s.y > innerHeight + 10) {
            s.y = -10;
            s.x = Math.random() * innerWidth;
          }
        }
        // turning as it falls: narrower and wider
        const turn = still ? 0.8 : Math.abs(Math.cos(t / 1000 * s.spin + s.phase));
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.phase);
        ctx.fillStyle = s.red ? 'rgba(220, 38, 38, .55)' : 'rgba(248, 250, 252, .5)';
        ctx.fillRect(-s.size / 2, (-s.size * turn) / 2, s.size, Math.max(0.6, s.size * turn));
        ctx.restore();
      }
    }
    if (pctx) {
      pctx.clearRect(0, 0, PATCH_W, PATCH_H);
      if (on === 'halloween') {
        pumpkin(pctx, PATCH_W / 2 - 22, 50, 15, t);
        pumpkin(pctx, PATCH_W / 2 + 18, 55, 10, t + 400);
      } else if (on === 'christmas') {
        tree(pctx, PATCH_W / 2, 50, 44, t, still);
        present(pctx, PATCH_W / 2 - 30, 50, 13, '#dc2626', '#facc15');
        present(pctx, PATCH_W / 2 + 28, 50, 11, '#2563eb', '#f8fafc');
        present(pctx, PATCH_W / 2 + 41, 50, 8, '#16a34a', '#fecaca');
        golden(pctx, tr('Wesołych Świąt!'), PATCH_W / 2, 66, 12, PATCH_W - 8, t, still);
      } else if (on === 'newyear') {
        golden(pctx, String(newYearOf()), PATCH_W / 2, 38, 30, PATCH_W - 20, t, still);
        const twinkle = (i: number) => (still ? 1 : 0.4 + 0.6 * Math.abs(Math.sin(t / 500 + i * 2.1)));
        sparkle(pctx, PATCH_W / 2 - 46, 14, 6 * twinkle(0), '#fde68a');
        sparkle(pctx, PATCH_W / 2 + 47, 20, 5 * twinkle(1), '#e2e8f0');
        sparkle(pctx, PATCH_W / 2 + 34, 6, 3.5 * twinkle(2), '#facc15');
        golden(pctx, tr('Szczęśliwego Nowego Roku!'), PATCH_W / 2, 62, 11, PATCH_W - 6, t, still);
      } else {
        flag(pctx, PATCH_W / 2 - 18, 4, 40, t, still);
        burning(pctx, tr('POLSKA GUROM!'), PATCH_W / 2, 66, t, still);
      }
    }
  }

  const tick = () => {
    draw(performance.now());
    timer = !on || document.hidden || deps.reduced() ? undefined : setTimeout(tick, document.hasFocus() ? 33 : 250);
  };

  /** Turns the look on or off as the day, the setting and the switch say; again on any change of them. */
  function apply() {
    // before the server's switches are known (or offline): as decided last time, so an admin's "off" does not flash
    const feature = deps.featureOn();
    const allowed = deps.settingOn() && (feature ?? remembered());
    deps.setAllowed?.(allowed);
    if (feature !== undefined) {
      try {
        localStorage.setItem(REMEMBER, allowed ? 'on' : 'off');
      } catch {
        // nothing to remember it in: the splash goes by the date alone
      }
    }
    // a look picked by hand: whatever the day and the player's own switch, but never against the admin's
    const picked = deps.picked?.();
    if (picked !== undefined) {
      try {
        localStorage.setItem(REMEMBER_PICK, picked ?? '');
      } catch {
        // nothing to remember it in: the splash goes by the date
      }
    }
    const next = picked && (feature ?? remembered()) ? picked : allowed ? seasonOf() : null;
    for (const s of SEASONS) root.classList.toggle(`season-${s}`, next === s);
    clearTimeout(timer);
    timer = undefined;
    if (next !== logoShown) void logo(next);
    if (next !== on) {
      canvas.remove();
      patch.remove();
      for (const w of webs) w.remove();
      garland.remove();
      string.remove();
      if (next) {
        // the top: cobwebs at Halloween, bunting on 11 November, lights at Christmas, nothing over New Year (the fireworks are enough)
        const top = { halloween: webs, independence: [garland], christmas: [string], newyear: [] as HTMLElement[] }[next];
        document.body.append(canvas, ...top);
        nextBurst = 0;
        document.querySelector('.sidebar')?.append(patch);
        fitPatch();
        resize();
      }
    }
    on = next;
    if (on) {
      last = performance.now();
      tick();
    }
  }

  addEventListener('resize', () => {
    if (!on) return;
    resize();
    draw(performance.now());
  });
  const wake = () => {
    if (on && timer === undefined) tick();
  };
  document.addEventListener('visibilitychange', wake);
  addEventListener('focus', () => {
    clearTimeout(timer);
    timer = undefined;
    wake();
  });
  // the season may start or end while the launcher stays open
  setInterval(apply, 60 * 60_000);
  // and its logo
  if (today && root.classList.contains(`season-${today}`)) void logo(today);
  /** The DEV or BETA tag became known: the logos are drawn again with it. */
  function retag() {
    logos.clear();
    void logo(logoShown);
  }

  return { apply, retag };
}

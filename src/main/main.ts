import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, net, Notification, powerMonitor, protocol, safeStorage, screen, shell } from 'electron';
import { randomBytes, randomUUID } from 'node:crypto';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { completeMicrosoftLogin, createOfflineAccount, ensureFreshAccount, gameSessionAccount, gameSessionMargin, LAUNCH_MIN_MS, LAUNCH_RENEW_MS, needsRefresh, pollDeviceCode, startDeviceCode } from './auth';
import { setLang } from '../shared/i18n';
import { analyzeCrash } from './crash';
import { currentIconId, iconFile, iconFromFile, iconFromLibrary, iconFromUrl, LIBRARY } from './profileIcon';
import { libraryIcons, removeFromLibrary } from './iconLibrary';
import { markPlaying, pullShared, pushLeftover, pushShared, sharedDirFor, writesKeyNumbers } from './sync';
import { clearUnfinishedCopies, inGame, shareOwnPacks, usePackSharing } from './sharedPacks';
import { createLineBatcher } from './gamelog';
import { createConsoleWindows } from './consoleWindow';
import { profileLinkHandle } from '../shared/profileLinks';
import { openLoopback } from './oauthLoopback';
import { recommendedMemoryMb } from './jvm';
import { markExistingUser } from '../shared/firstRun';
import { sendBugDraft, shareLog, type BugDetails } from './logshare';
import { httpMessage, netFetch } from './download';
import { clipFrameResponse, registerMediaSharing } from './mediaShare';
import { createClipConverter } from './clipConvert';
import { previewPack } from './packPreview';
import { lastTarget, serverFromLog, worldPlayedSince } from './sessions';
import { checkForUpdates, installUpdate, startUpdateChecks, updateStatus, moveToApplications, retryMacUpdate, updateChannelChanged } from './updates';
import { initChangelog } from './changelog';
import { DiscordPresence, presenceFromLog, type Presence } from './discord';
import { activityFromLog, SocialClient, SocialError, type Activity, type SocialUser, type Status } from './social';
import { decorate, serverKey, StatusRules, Throttle, type GameStatus } from './serverStatus';
import { encrypt, isEncrypted, newDeviceKey, senderKey, type DeviceKey, type PublicDevice } from './chatCrypto';
import { groupAad, openGroupMessage, sealGroupText, type GroupChatMessage, type GroupKey } from './groupChat';
import { ChatKeys, type WrapRef } from './chatKeys';
import { createGifMedia } from './gifMedia';
import { ClanLogoCache, isLogoPng } from './clanLogo';
import { RankIconCache } from './rankIcons';
import { fitSize, GAME_SIDE, ImageCache, keyText, MAX_BYTES, openImage, parseKey, PICTURE_LOOK, pictureLook, qualitySteps, sealImage, type ChatImageView, type ImageKey, type PictureLook } from './chatImages';
import { removedText, thumbnail, ThumbCache, type MediaItem, type RemovedImage } from './chatMedia';
import { launch, resolveVersionId } from './launch';
import { registerJavaCompare } from './javaCompare';
import type { JavaChoice } from './javaVendors';
import { effectiveJavaVendor, type JavaVendor } from '../shared/javaVendors';
import { paths } from './paths';
import { loadStore, newProfile, orphanProfiles, profileGameDir, saveStore, secrets, setSecretCodec, sharingFolder, storeReadOnly, storeRecovered, type Account, type MicrosoftAccount, type Profile, type Settings, type StoreData } from './store';
import { LOADER_NAMES, loaderVersions, pickLoaderVersion, type Loader } from './loaders';
import {
  checkUpdates, contentFile, datapackFile, downloadModpack, identifyModpack, installMrpack, installProject, latestModpackVersion, listContentVersions,
  findFitting, installedProjectIds, listInstalled, modrinthLinks, projectGallery, projectsByIds, readManifest, search, setEnabled, updateMrpack, type ManifestEntry,
  type ContentType, type InstallRole, type ModpackInfo, type ProjectType, type UpdateInfo, type VersionInfo,
  shareManifest,
} from './modrinth';
import {
  checkCurseForgeUpdates, curseForgeLinks, curseForgeMoveCheck, curseForgePackIcon, CurseForgeUnavailable, downloadCurseForgePack, installCurseForgePack, installCurseForgeProject, isCurseForgePack, readCursePack,
  curseForgeProjects, curseForgeScreenshots, latestCurseForgePack, listCurseForgeVersions, searchCurseForge, setCurseForgeServer, updateCurseForgePack, type ManualFile,
} from './curseforge';
import { copyManualFiles, downloadLink, findManualFiles, FolderWatch, manualKey } from './manualFiles';
import { listServers, pingServer, serverDetails, serverHistory } from './servers';
import {
  applySettings, countParts, DEFAULT_PARTS, includePath, manualFilesOf, PACK_PARTS, readPackSummary, settingsOf, uniqueName, writeProfilePack,
  type LinkResolver, type PackPart, type PackSummary,
} from './profilePack';
import {
  cleanShareTemp, deleteShare, downloadShare, formatCode, listShares, normalizeCode, refuseSecrets, scanSecrets, shareErrorText, shareInfo, uploadShare, type SharedProfile,
} from './profileShare';
import { getManifest } from './versions';
import { newsArticle, newsPage, type NewsFilter } from './news';
import { mcLinkBody, offlineSkinArgs, offlineSkinError, offlineSkinOf, offlineSkinUpload, ownedCapes, readSkinFile, resetSkin, setCape, skinFor, uploadSkin, type OfflineSkin } from './skins';
import { GameBridge } from './bridge';
import { CoverCache, NowPlayingReader } from './nowPlaying';
import { skyupGameArticle, skyupIndex, skyupSearch } from './skyupWiki';
import { gamePictureBytes } from './gamePictures';
import { mcWikiArticle, mcWikiLookup, mcWikiSearch } from './mcWiki';
import { LanTunnels } from './lan';
import { BLOCK_FACES, blockTextures, cosmeticTextures } from './blockTextures';
import { ConsoleHistory } from './consoleHistory';
import { appendLauncherLog, errorDetails, installErrorHandlers } from './launcherErrors';

/** The launcher's own log (errors nobody caught, a start that failed), next to update.log. */
function launcherLogFile(): string {
  try {
    return path.join(app.getPath('logs'), 'launcher.log');
  } catch {
    return path.join(paths.root, 'logs', 'launcher.log');
  }
}
/** The window is open: from then on an uncaught error is only logged, the launcher keeps running. */
let windowOpened = false;
/** The player's language from Settings is set (before that a failed start speaks the system's language). */
let languageSet = false;

/** The launcher could not start: a plain message in the player's language, no stack trace (that is in the log), then quit. */
function startFailed(): void {
  if (!languageSet) setLang(app.getLocale().toLowerCase().startsWith('pl') ? 'pl' : 'en');
  dialog.showErrorBox(t('SlashClient nie mógł się uruchomić'), t('Coś poszło nie tak przy uruchamianiu launchera. Uruchom go ponownie; jeśli to się powtórzy, wyślij nam plik z logiem: {0}', launcherLogFile()));
  app.quit();
}

installErrorHandlers({ logFile: launcherLogFile, started: () => windowOpened, fatal: startFailed });

/** Every game session's console, kept for the Play screen (the last ones of each profile). */
const consoleHistory = new ConsoleHistory(path.join(paths.root, 'console'));
/** The GNOME title bar hint (gnomeWindow.ts) said once a session. */
let gnomeHintShown = false;
import { checkModsFolder, inspectModsFolder, installedModIds, type ModOrigin } from './modcheck';
import { binContent, emptyBin, restoreContent } from './contentBin';
import { addModsArgs, hudVersions, prepareHud } from './hud';
import { NO_HUD } from '../shared/hudLoaders';
import { exportHud, importHud } from './hudShare';
import { distroName, osName, readBenchmarks, type BenchmarkResult, type DeviceSpecs } from './benchmark';
import { benchSharePayload, benchShareText, cpuName, gpuName } from '../shared/benchShare';
import { comparableBefore } from '../shared/benchTips';
import { appendSession, readSessions, summarize } from './stats';
import { contentOf, PopularReporter, recentServers } from './friendsPopular';
import { jumpLists, jumpTarget, type JumpTarget } from './jumpList';
import { gameVersion, joinLinkIn, joinPageUrl, parseJoinLink, PROTOCOL, publicServer, serverIconUrl, type JoinTarget } from './joinLink';
import { appendSummary, collectSummary, MIN_SESSION_MS, readSummaries, removeSummary, summaryDisplay, withStats } from './sessionSummary';
import { copyInstance, findInstances, instanceFromFolder, SOURCE_NAMES, type ForeignInstance } from './importers';
import { perfModsFor } from './perfmods';
import { applyPerfPreset, piSodiumChecks } from './perfPreset';
import { isOtherArmBoard, partOn, presetEnv, presetMemoryCap, presetNiceness } from '../shared/perfPresets';
import { gnomeWindowEnv, installCommand } from './gnomeWindow';
import { addDesktopShortcut, desktopDir, install as installLinux, installState as linuxInstallState, linuxPlaces } from './linuxInstall';
import { addPreset, listPresets, looksSlim, readPreset, rememberSkin, removePreset, updatePreset, type SkinPreset } from './skinLibrary';
import fsp from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { backupWorld, deleteFile, listBackups, listClips, listScreenshots, listWorlds, restoreBackup } from './worlds';
import { applySnapshot, clearReplacing, copyContents, createSnapshot, deleteSnapshot, finishReplacing, listSnapshots, markReplacing, restoreSnapshot, wasReplacing } from './snapshots';
import { exportWorld, importWorldZip, installDatapack, listDatapacks, readWorldZip, removeDatapack, type WorldZipSummary } from './worldFiles';
import { getLang, t } from '../shared/i18n';
import { APP_USER_MODEL_ID, cleanTarget, Notifier } from './notifications';
import { registerMaintenance } from './maintenance';
import { applyToolSettings, gpuLaunchOptions, registerLauncherTools } from './launcherTools';
import { registerCloudProfiles, skipAfterUpdate } from './cloudProfiles';
import { modrinthSource, registerVersionMove } from './versionMove';

let win: BrowserWindow | undefined;
let store: StoreData;
/**
 * The games running now, one per profile: several profiles can play at once, one profile only
 * once (two games in the same folder would fight over its worlds and settings).
 */
/** `account`: the one played as now (the game can switch it). `accounts`: what the game started as, and accounts the player let it switch to: only those get a token through the bridge. */
interface RunningGame { child: ChildProcess; hasHud: boolean; killRequested: boolean; presence: Presence; link: () => void; discord: GameDiscord; account: Account; accounts: Set<string> }
/**
 * What Discord needs of one game when several run (it shows one status of SlashClient at a time): its server, its
 * tab list's status, when its window was used last and whether its HUD lets it show (the mod's switch).
 */
interface GameDiscord { activity: Activity; status?: GameStatus; focusedAt: number; show: boolean }
const games = new Map<string, RunningGame>();
/**
 * Profiles being prepared to play (Java, libraries and assets can take minutes): they count as
 * running, so the folder is not deleted, restored or replaced from the cloud under the starting game.
 */
const launching = new Set<string>();
/** Profiles whose files are being replaced (a modpack update, the account's copy): no Play and no form save meanwhile. */
const updating = new Set<string>();
/** Also while another profile that plays in the same folder is: the files are the same ones. */
const profileBusy = (id: string) => {
  const profile = store.profiles.find((p) => p.id === id);
  return [id, ...(profile ? sharingFolder(profile, store.profiles).map((p) => p.id) : [])].some((x) => games.has(x) || launching.has(x) || updating.has(x));
};
/** The profile's files are whole again: a launcher update that waited for it can install now. */
function doneUpdating(id: string) {
  updating.delete(id);
  installAfterLastGame();
}
/** New profiles being filled (a modpack install, an import, a copy): a launcher update waits for them too instead of quitting halfway. */
let making = 0;
function doneMaking() {
  making--;
  installAfterLastGame();
}
let loginAbort: AbortController | undefined;
let discord: DiscordPresence | undefined;

/**
 * SlashClient's Discord application (shows as "Playing SlashClient"); public, not a secret. A launcher run from the
 * code (development, testing) and a beta use separate ones: Discord shows one status of an application at a time, so a
 * test launcher would otherwise take over the status of the player's real one.
 */
const DISCORD_APP_ID = !app.isPackaged ? '750465272703615116' : app.getVersion().includes('-') ? '801771179463409664' : '812524751053914112';

/** Discord Rich Presence client, unless the player turned it off in Settings. */
function discordClient(): DiscordPresence | undefined {
  if (!store.settings.discordEnabled) {
    discord?.close();
    discord = undefined;
    return undefined;
  }
  discord ??= new DiscordPresence(DISCORD_APP_ID);
  return discord;
}

const launcherStartedAt = Date.now();
/** What Discord shows while no game is running. */
const idlePresence = (): Presence => ({
  details: t('W launcherze'),
  startTimestamp: launcherStartedAt,
  largeImageKey: 'logo',
  largeImageText: 'SlashClient',
});
let currentPresence: Presence | undefined;

/** Shows a status on Discord and remembers it, so it can be re-sent if Discord restarts. */
function showPresence(p: Presence) {
  currentPresence = p;
  if (store.settings.discordEnabled) discordClient()?.set(discordLook(p));
}

// the server's tab list (serverStatus.ts): its rule's lines and pictures on Discord, the status for friends
const statusRules = new StatusRules(() => store.settings.socialUrl);
let gameStatus: GameStatus | undefined;
// Discord takes about 5 changes in 20 s: a sector change waits its turn (joining a server does not)
const discordStatusThrottle = new Throttle(15_000);
function discordLook(p: Presence): Presence {
  // the game this status is of: its own server and tab list status (a HUD from before 0.9.74 does not say which
  // game it is, so its status is the one of every game, as before)
  const game = [...games.values()].find((g) => g.presence === p)?.discord;
  const a = game?.activity ?? social.currentActivity();
  const user = social.state().user;
  const hideServer = !!user && !user.showServer;
  const look = decorate(p, { server: a.kind === 'server' ? a.server : undefined, status: game?.status ?? gameStatus, rules: statusRules.current(), hideServer });
  // "Dołącz do gry": others on Discord open the website's page, which joins with the launcher or offers the download
  // (only for a server on the internet, and not when the player hides their server from others)
  const shown = a.kind === 'server' && !hideServer ? publicServer(a.server) : undefined;
  const server = shown && store.settings.discordJoinButton !== false ? shown : undefined;
  if (server) look.buttons = [{ label: t('Dołącz do gry'), url: joinPageUrl(store.settings.socialUrl, { server, version: gameVersion(a.version) }) }];
  // a server without its own picture in the status rules (not a partner): its icon from the game's server list,
  // and SlashClient's logo in the corner
  if (shown && look.largeImageKey === p.largeImageKey && serverIconKnown(shown)) {
    look.smallImageKey ??= p.largeImageKey;
    look.smallImageText ??= p.largeImageText;
    look.largeImageKey = serverIconUrl(store.settings.socialUrl, shown);
    look.largeImageText = shown;
  }
  return look;
}
/** Servers whose icon the SlashClient server has (true) or not (false), asked once a launcher run (or an hour). */
const serverIcons = new Map<string, { has: boolean; at: number }>();
const askingIcons = new Set<string>();
/** Whether the status may show a server's icon now; the first time it asks, and the status follows when it knows. */
function serverIconKnown(server: string): boolean {
  const hit = serverIcons.get(server);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.has;
  if (!askingIcons.has(server)) {
    askingIcons.add(server);
    // an older server without icons answers 404 too, and the logo stays
    void fetch(serverIconUrl(store.settings.socialUrl, server), { method: 'HEAD', signal: AbortSignal.timeout(10_000) })
      .then((res) => res.ok && res.headers.get('content-type') === 'image/png', () => false)
      .then((has) => {
        serverIcons.set(server, { has, at: Date.now() });
        askingIcons.delete(server);
        if (has) discordStatusThrottle.run(() => currentPresence && showPresence(currentPresence));
      });
  }
  return hit?.has ?? false;
}
function onGameStatus(status: GameStatus | undefined, gameId?: string) {
  void statusRules.refresh();
  const game = gameId ? games.get(gameId)?.discord : undefined;
  const a = game?.activity ?? social.currentActivity();
  // a status about another server than the one the log says (just switched): wait for the next one
  const here = status && a.kind === 'server' && serverKey(a.server) === serverKey(status.server) ? status : undefined;
  social.setDetail(here?.detail);
  const changed = JSON.stringify(here) !== JSON.stringify(game ? game.status : gameStatus);
  if (game) game.status = here;
  else gameStatus = here;
  if (changed) discordStatusThrottle.run(() => currentPresence && showPresence(currentPresence));
}

/** The game Discord shows: of the games that let it (the mod's switch), the one whose window was used last. */
function discordGame(): RunningGame | undefined {
  let best: RunningGame | undefined;
  for (const g of games.values()) if (g.discord.show && (!best || g.discord.focusedAt >= best.discord.focusedAt)) best = g;
  return best;
}
/** Discord shows that game, the launcher when no game runs, and nothing when every running game hides it. */
function refreshPresence() {
  if (!games.size) return showPresence(idlePresence());
  const g = discordGame();
  if (g) return showPresence(g.presence);
  currentPresence = undefined;
  if (store.settings.discordEnabled) void discordClient()?.set(null);
}
// switching between two games' windows: Discord takes about 5 changes in 20 s
const discordFocusThrottle = new Throttle(4_000);
/** A game's HUD says its window is the one in use, or whether its status may show (bridge.ts /window). */
function onGameWindow(gameId: string, w: { focused?: boolean; show?: boolean }) {
  const game = games.get(gameId)?.discord;
  if (!game) return;
  const before = discordGame();
  if (w.focused) game.focusedAt = Date.now();
  const showChanged = w.show !== undefined && w.show !== game.show;
  if (w.show !== undefined) game.show = w.show;
  if (showChanged) refreshPresence();
  else if (discordGame() !== before) discordFocusThrottle.run(refreshPresence);
}

// re-send the status regularly: picks Discord up when it starts after the launcher or reconnects after a restart
setInterval(() => {
  if (currentPresence && store?.settings.discordEnabled) discordClient()?.set(discordLook(currentPresence));
}, 30_000);

/** A launcher run from the code ('dev') or a beta version ('beta'): its icon and logo carry that tag. */
const LAUNCHER_TAG = !app.isPackaged ? 'dev' : app.getVersion().includes('-') ? 'beta' : '';
/** The window's name, with the tag too (on the taskbar and in Alt+Tab). */
const WINDOW_TITLE = LAUNCHER_TAG === 'dev' ? 'SlashClient DEV' : LAUNCHER_TAG === 'beta' ? 'SlashClient Beta' : 'SlashClient';
/**
 * App icon generated by `npm run icons` (source: scripts/icon/icon.html); with a DEV or BETA tag
 * (scripts/icon/tag-icons.py) for a launcher run from the code or a beta, told from the usual one on the taskbar.
 */
const ICON = path.join(__dirname, '..', 'build', LAUNCHER_TAG ? `icon-${LAUNCHER_TAG}.png` : 'icon.png');
/** "Okno konsoli": a game's log in a window of its own (consoleWindow.ts). */
const consoleWindows = createConsoleWindows({
  dir: __dirname, icon: ICON,
  name: (profileId) => `${t('Konsola')} – ${store?.profiles.find((p) => p.id === profileId)?.name ?? 'SlashClient'}`,
});
/** The SlashClient HUD jars built from hud/ (see build.mjs). */
const HUD_DIR = path.join(__dirname, 'hud');
let hudSupported = NO_HUD;

function send(channel: string, payload: unknown) {
  // the window may be closed (the app keeps running): a friend's message then has nowhere to go
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

async function persist() {
  await saveStore(store);
  send('store', publicStore());
  updateJumpList();
}

// ---------- Windows' jump list (jumpList.ts) ----------

let jumpTimer: NodeJS.Timeout | undefined;
/** The recent profiles and servers in the Start menu and the taskbar's menu, a moment after things change. */
function updateJumpList() {
  if (process.platform !== 'win32') return;
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(() => void writeJumpList().catch((err) => console.error('jump list:', (err as Error).message)), 2_000);
}
async function writeJumpList() {
  const removed = new Set(app.getJumpListSettings().removedItems.map((i) => (i.args ?? '').replace(/^.*?(?=--play=)/, '')));
  const lists = jumpLists(store.profiles, await readSessions().catch(() => []), removed, {
    profile: (versionId) => t('Uruchom profil · {0}', versionId),
    server: (profile) => t('Dołącz do serwera · profil {0}', profile),
  });
  // run from the code (development): Electron's own executable needs the app's folder, and the test data folder
  const prefix = app.isPackaged ? '' : [`"${app.getAppPath()}"`, ...process.argv.filter((a) => a.startsWith('--user-data-dir=')).map((a) => `"${a}"`)].join(' ') + ' ';
  const items = (list: typeof lists.profiles) => list.map((e) => ({
    type: 'task' as const, title: e.title, description: e.description, program: process.execPath, args: prefix + e.args, iconPath: process.execPath, iconIndex: 0,
  }));
  const categories: Electron.JumpListCategory[] = [];
  if (lists.profiles.length) categories.push({ type: 'custom', name: t('Ostatnie profile'), items: items(lists.profiles) });
  if (lists.servers.length) categories.push({ type: 'custom', name: t('Ostatnie serwery'), items: items(lists.servers) });
  let res = app.setJumpList(categories.length ? categories : null);
  // "Pokaż ostatnio otwierane elementy" off in Windows' settings: lists of recent ones are refused, but the app's
  // own tasks are not, so the profiles and servers go there (without the headings)
  if (res === 'customCategoryAccessDeniedError') res = app.setJumpList([{ type: 'tasks', items: [...items(lists.profiles), ...items(lists.servers)] }]);
  if (res !== 'ok') console.error('jump list:', res);
}

/** A jump list click before the page was ready: it asks for it once it is. */
let pendingJump: JumpTarget | undefined = jumpTarget(process.argv);
/** A jump list click: the launcher to the front, the profile started as from Play (and the server joined). */
function playFromJump(target: JumpTarget) {
  focusWindow();
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) send('jump:play', target);
  else pendingJump = target;
}
handle('jump:pending', () => {
  const target = pendingJump;
  pendingJump = undefined;
  return target;
});

/** A `slashclient://join` link (the website's /dolacz page, from the Discord button) before the page was ready. */
let pendingLink: JoinTarget | undefined = joinLinkIn(process.argv);
/** A join link: the launcher to the front with the "join a server" window (the player picks the profile and starts). */
function joinFromLink(target: JoinTarget) {
  focusWindow();
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) send('link:join', target);
  else pendingLink = target;
}
handle('link:pending', () => {
  const target = pendingLink;
  pendingLink = undefined;
  return target;
});

/** The store as the renderer sees it: no tokens ever leave the main process. */
function publicStore() {
  return {
    ...store,
    // secrets stay in the main process
    settings: { ...store.settings, socialToken: undefined, chatKey: undefined, chatKeysRetired: undefined, chatShares: undefined },
    accounts: store.accounts.map(({ id, type, name, uuid }) => ({ id, type, name, uuid })),
    profiles: store.profiles.map((p) => ({ ...p, iconFile: p.icon === 'custom' ? iconFile(profileGameDir(p)) : undefined })),
    running: games.size > 0,
    runningProfiles: [...games.keys()],
    dataDir: paths.root,
    systemMemoryMb: Math.round(os.totalmem() / 1024 / 1024),
    // for the preset suggested for slower computers (the Raspberry Pi's on a Raspberry Pi, a lighter one on other ARM boards)
    platform: process.platform,
    arch: process.arch,
    board: boardModel(),
    hudVersions: hudSupported,
  };
}

/** The single-board computer this runs on ("Raspberry Pi 5 Model B Rev 1.1", "Radxa ROCK 5B+"), or '' elsewhere. */
let board: string | undefined;
function boardModel(): string {
  if (board === undefined) {
    try {
      board = process.platform === 'linux' ? readFileSync('/proc/device-tree/model', 'utf8').replace(/\0/g, '').trim() : '';
    } catch {
      board = '';
    }
  }
  return board;
}

/** The size the window opens with, from the setting (Settings → Okno launchera). */
function windowSize(choice: string | undefined, saved: Settings['launcherBounds']): { width: number; height: number; x?: number; y?: number } {
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(choice ?? '');
  if (m) return { width: Math.max(820, Number(m[1])), height: Math.max(540, Number(m[2])) };
  if (choice === 'remember' && saved && saved.width >= 820 && saved.height >= 540) {
    // a place on a screen that is still there (a monitor may have been unplugged)
    const visible = screen.getAllDisplays().some((d) => saved.x >= d.workArea.x - 50 && saved.y >= d.workArea.y - 50
      && saved.x < d.workArea.x + d.workArea.width - 100 && saved.y < d.workArea.y + d.workArea.height - 100);
    return visible ? { width: saved.width, height: saved.height, x: saved.x, y: saved.y } : { width: saved.width, height: saved.height };
  }
  return { width: 1000, height: 640 };
}

/** A new choice in Settings, at once: the window takes that size (centred), maximizes or goes full screen. */
function applyWindowChoice(choice: string | undefined) {
  if (!win || win.isDestroyed()) return;
  if (choice === 'remember') return; // the window stays as it is, and is remembered as it closes
  if (win.isFullScreen() && choice !== 'fullscreen') win.setFullScreen(false);
  if (choice === 'fullscreen') return win.setFullScreen(true);
  if (choice === 'maximized') return win.maximize();
  if (win.isMaximized()) win.unmaximize();
  const { width, height } = windowSize(choice, undefined);
  // no bigger than the screen the window is on
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  const w = Math.min(width, area.width), h = Math.min(height, area.height);
  win.setBounds({ x: Math.round(area.x + (area.width - w) / 2), y: Math.round(area.y + (area.height - h) / 2), width: w, height: h });
}

function createWindow() {
  const choice = store.settings.launcherWindow;
  win = new BrowserWindow({
    ...windowSize(choice, store.settings.launcherBounds),
    minWidth: 820,
    minHeight: 540,
    title: WINDOW_TITLE,
    backgroundColor: '#0a0d14',
    icon: ICON,
    // shown once the first frame is ready, so there's no flash of an empty window
    show: false,
    // no system title bar: the page runs to the top and the window's buttons sit on it (traffic lights
    // on macOS, an overlay on Windows and Linux), so they are one with the launcher
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 16, y: 13 } }
      : { titleBarOverlay: { color: '#00000000', symbolColor: '#c7cbe0', height: 36 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  win.once('ready-to-show', () => {
    if (choice === 'maximized' || (choice === 'remember' && store.settings.launcherBounds?.maximized)) win?.maximize();
    if (choice === 'fullscreen') win?.setFullScreen(true);
    win?.show();
  });
  // 'remember': the size and place as the window closes
  win.on('close', () => {
    if (!win || store.settings.launcherWindow !== 'remember') return;
    const maximized = win.isMaximized();
    const b = maximized || win.isFullScreen() ? win.getNormalBounds() : win.getBounds();
    store.settings.launcherBounds = { ...b, maximized };
    // an antivirus holding the file must not leave an unhandled error in the main process
    saveStore(store).catch((err) => console.error('launcher.json:', (err as Error).message));
  });
  // the page's <title> is plain "SlashClient": the window keeps the name with the tag
  win.on('page-title-updated', (e) => e.preventDefault());
  // closed: nothing may reach it any more (sending to a destroyed window throws in the main process)
  const opened = win;
  opened.on('closed', () => {
    if (win === opened) win = undefined;
    // the launcher's window closing quits it (except on macOS): the console windows must not keep it running
    consoleWindows.closeAll();
  });
  // development: surface page errors in the terminal
  if (!app.isPackaged) {
    win.webContents.on('console-message', (e) => {
      if (e.level === 'error' || e.level === 'warning') console.error(`[renderer ${e.level}] ${e.message} (${e.sourceId}:${e.lineNumber})`);
    });
  }
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Open external links in the system browser instead of inside the launcher.
  win.webContents.setWindowOpenHandler(({ url }) => {
    // a link to a SlashClient player's profile opens it in the launcher (playerProfile.ts)
    const profileHandle = profileLinkHandle(url, store.settings.socialUrl);
    if (profileHandle) send('profile:open', profileHandle);
    else if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  // the window only ever shows the launcher's own page: a page from elsewhere would get its API (preload)
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    event.preventDefault();
    if (url.startsWith('https://')) shell.openExternal(url);
  });
}

/** Brings the launcher to the front: restored when minimized, shown when hidden, a new one when closed (macOS). */
function focusWindow() {
  if (!win || win.isDestroyed()) createWindow();
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
  if (process.platform === 'darwin') app.focus({ steal: true });
}

/** System notifications: a click brings the launcher back and opens where the notification points. */
const notifier = new Notifier({
  // both switched in Settings: off, and with or without the system's sound (off by default)
  supported: () => Notification.isSupported() && store.settings.systemNotifications !== false,
  create: (title, body) => new Notification({ title, body, icon: ICON, silent: store.settings.notificationSound !== true }),
  focus: focusWindow,
  open: (target) => {
    // a bug report is on the site, not in the launcher
    if (target.view === 'bug') return void shell.openExternal(`${store.settings.socialUrl.replace(/\/$/, '')}/zgloszenia/${target.id}`);
    // a window made just now gets it once its page has loaded
    if (win?.webContents.isLoading()) win.webContents.once('did-finish-load', () => send('notify:open', target));
    else send('notify:open', target);
  },
});

function handle<T extends unknown[], R>(channel: string, fn: (...args: T) => Promise<R> | R) {
  ipcMain.handle(channel, async (_event, ...args) => fn(...(args as T)));
}

handle('store:get', () => publicStore());
handle('versions:list', async () => (await getManifest()).versions.map(({ id, type }) => ({ id, type })));

handle('settings:save', async (settings: Partial<Settings>) => {
  // the chat's keys and the history hand-overs the player agreed to are the main process's alone; the server's
  // address and the Microsoft app are built in (the page no longer sets them), so the page cannot point them elsewhere
  const { socialToken: _ignored, chatKey: _key, chatKeysRetired: _retired, chatShares: _shares, socialUrl: _url, msClientId: _client, ...allowed } = settings;
  const accountChanged = allowed.selectedAccountId !== undefined && allowed.selectedAccountId !== store.settings.selectedAccountId;
  const previous = store.settings;
  if (allowed.updateChannel !== undefined && allowed.updateChannel !== 'beta') allowed.updateChannel = 'stable';
  // the theme is only a name and a colour: anything else is not kept
  if (allowed.theme !== undefined && !(typeof allowed.theme === 'string' && /^[a-z]{1,16}$/.test(allowed.theme))) delete allowed.theme;
  if (allowed.seasonTheme !== undefined && !(typeof allowed.seasonTheme === 'string' && /^[a-z]{0,16}$/.test(allowed.seasonTheme))) delete allowed.seasonTheme;
  if (allowed.themeAccent !== undefined && !(typeof allowed.themeAccent === 'string' && /^#[0-9a-f]{6}$/i.test(allowed.themeAccent))) delete allowed.themeAccent;
  if (allowed.sharedPerAccount !== undefined) {
    const picked = Array.isArray(allowed.sharedPerAccount) ? allowed.sharedPerAccount : [];
    allowed.sharedPerAccount = store.accounts.map((a) => a.id).filter((id) => picked.includes(id));
  }
  if (allowed.referralPromptSkipped !== undefined) {
    const ids = Array.isArray(allowed.referralPromptSkipped) ? allowed.referralPromptSkipped : [];
    allowed.referralPromptSkipped = [...new Set(ids.filter((id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)))].slice(-50);
  }
  store.settings = { ...store.settings, ...allowed };
  if (allowed.launcherWindow !== undefined && (allowed.launcherWindow || '') !== (previous.launcherWindow || '')) applyWindowChoice(allowed.launcherWindow);
  await applyToolSettings(store.settings, previous);
  if (accountChanged) void signInWithMinecraft();
  setLang(store.settings.language);
  if (store.settings.discordEnabled) refreshPresence();
  else discordClient(); // closes the connection, which clears the status
  await persist();
  // another update channel: its feed, checked at once
  if ((store.settings.updateChannel ?? 'stable') !== (previous.updateChannel ?? 'stable')) void updateChannelChanged();
});

handle('profile:save', async (profile: Profile) => {
  const clean = newProfile(profile);
  // the id names the profile's folder (and what Delete may trash): never a path like '..'; ids already saved stay usable
  if (typeof clean.id !== 'string' || (!/^[\w-]{1,64}$/.test(clean.id) && !store.profiles.some((p) => p.id === clean.id))) throw new Error(t('Nie znaleziono profilu.'));
  // the update changes the profile in place (its version, its modpack): a form saved meanwhile would undo that
  if (updating.has(clean.id)) throw new Error(t('Poczekaj, aż skończy się aktualizacja profilu.'));
  const i = store.profiles.findIndex((p) => p.id === clean.id);
  // chosen in a window of its own: a form opened before that would bring the old list back
  if (i >= 0) store.profiles[i] = { ...clean, cloudSkip: store.profiles[i].cloudSkip };
  else store.profiles.push(clean);
  await persist();
  return clean.id;
});
/** "Wspólny folder paczek zasobów" just ticked: the profile's packs join the shared ones before it is saved; answers the names that differ from the ones there. */
handle('profile:sharePacks', async (id: string, folder: string) => {
  // the folder as in the form, which may be changed in the same go
  const gameDir = profileGameDir({ ...profileById(id), gameDir: folder });
  const { copied, kept } = await shareOwnPacks(gameDir);
  await shareManifest(gameDir, copied);
  return { copied: copied.length, kept };
});
/** The right-click menu's "Zmień nazwę": only the name, so the profile's form being edited keeps the rest. */
handle('profile:rename', async (id: string, name: unknown) => {
  const profile = store.profiles.find((p) => p.id === id);
  const clean = typeof name === 'string' ? name.trim().slice(0, 64) : '';
  if (!profile || !clean) return false;
  profile.name = clean;
  await persist();
  return true;
});
/** "Przenieś wyżej / niżej / na górę": the profile's place in the list (the Play tab's picker follows the same order). */
handle('profile:move', async (id: string, delta: number) => {
  const i = store.profiles.findIndex((p) => p.id === id);
  const to = Math.max(0, Math.min(store.profiles.length - 1, i + Math.trunc(Number(delta) || 0)));
  if (i < 0 || to === i) return false;
  const [profile] = store.profiles.splice(i, 1);
  store.profiles.splice(to, 0, profile);
  await persist();
  return true;
});
/** New profiles (made, imported, from a modpack) start with the memory set in Settings. */
const systemMemoryMb = () => Math.round(os.totalmem() / 1024 / 1024);
const newMemory = () => ({ memoryMb: store.settings.autoMemory ? recommendedMemoryMb(systemMemoryMb(), 'vanilla', 0) : store.settings.defaultMemoryMb ?? 4096 });

/** What a profile should get: by its loader, its mods and what its modpack's authors recommend. */
async function profileRecommendedMemory(profile: Profile): Promise<{ mb: number; mods: number }> {
  const mods = (await listInstalled(profileGameDir(profile))).filter((i) => i.type === 'mod' && i.enabled).length;
  return { mb: recommendedMemoryMb(systemMemoryMb(), profile.loader, mods, profile.packMemoryMb), mods };
}

/**
 * After a modpack is installed: the recommended memory with "use recommended" on, else at least it, so
 * a big pack does not crash out of memory on the default 4 GB (more chosen by the player stays).
 * A note for the finished task when it raised the memory.
 */
async function fitPackMemory(profile: Profile, raiseOnly = false): Promise<string> {
  const before = profile.memoryMb;
  const { mb } = await profileRecommendedMemory(profile).catch(() => ({ mb: before }));
  profile.memoryMb = store.settings.autoMemory && !raiseOnly ? mb : Math.max(before, mb);
  return profile.memoryMb > before
    ? ` ${t('Pamięć RAM profilu: {0} GB (zalecane dla tego modpacka).', (profile.memoryMb / 1024).toLocaleString(store.settings.language === 'en' ? 'en' : 'pl', { maximumFractionDigits: 1 }))}`
    : '';
}
handle('profile:new', () => newProfile({ versionId: 'latest-release', ...newMemory() }));
handle('console:sessions', (profileId: string) => consoleHistory.list(profileId));
handle('console:read', (profileId: string, id: string) => consoleHistory.read(profileId, id));
handle('console:open', (profileId: string) => consoleWindows.open(String(profileId)));
handle('console:live', (profileId: string) => consoleWindows.state(String(profileId)));
/** "Zawsze na wierzchu" of a console window (only theirs: the launcher's own window is not one). */
ipcMain.handle('console:pin', (event, on: unknown) => {
  const w = BrowserWindow.fromWebContents(event.sender);
  if (!w || w === win) return false;
  w.setAlwaysOnTop(on === true);
  return w.isAlwaysOnTop();
});
/** A profile's game folder is the launcher's own (instances/<id>), not one from another launcher. */
function ownsGameDir(profile: Profile): boolean {
  const own = path.join(paths.instances, profile.id);
  return !profile.gameDir || path.resolve(profile.gameDir) === path.resolve(own);
}

/** Bytes in a folder, all the way down (links are not followed). */
async function folderSize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await folderSize(full);
    else if (entry.isFile()) total += (await fsp.stat(full).catch(() => undefined))?.size ?? 0;
  }
  return total;
}

handle('profile:folderInfo', async (id: string) => {
  const profile = store.profiles.find((p) => p.id === id);
  if (!profile) return { own: false, shared: false, exists: false, sizeBytes: 0 };
  const dir = profileGameDir(profile);
  const exists = await fsp.stat(dir).then((s) => s.isDirectory(), () => false);
  return { own: ownsGameDir(profile), shared: sharingFolder(profile, store.profiles).length > 0, exists, sizeBytes: exists ? await folderSize(dir) : 0 };
});

/** Profiles found again at start (shown once by the page), and the folders with a game but no profile. */
let recoveredAtStart = 0;
handle('profiles:recovered', () => {
  const n = recoveredAtStart;
  recoveredAtStart = 0;
  // the list is locked by another program: nothing is saved this time, which the page says (as a negative number)
  return storeReadOnly ? -1 : n;
});
/** Profiles whose files were being replaced when the launcher last closed: put back at start, the page then says so (once). */
const putBack: Promise<{ name: string; ok: boolean }>[] = [];
handle('profiles:putBack', () => Promise.all(putBack.splice(0)));
handle('profiles:orphans', async () => (await orphanProfiles(store.profiles)).length);
/** The folders that could come back, with what helps tell them apart (version, mods, worlds, last change). */
handle('profiles:orphanList', async () => Promise.all((await orphanProfiles(store.profiles)).map(async (p) => {
  const dir = profileGameDir(p);
  const list = (sub: string) => fsp.readdir(path.join(dir, sub), { withFileTypes: true }).catch(() => []);
  const mods = (await list('mods')).filter((e) => e.isFile() && /\.jar$/i.test(e.name)).length;
  const worlds = (await list('saves')).filter((e) => e.isDirectory()).map((e) => e.name);
  const changedAt = (await fsp.stat(dir).catch(() => undefined))?.mtimeMs ?? 0;
  return { id: p.id, versionId: p.versionId, loader: p.loader, loaderVersion: p.loaderVersion, mods, worlds: worlds.slice(0, 3), worldCount: worlds.length, changedAt };
})));
/** "Odzyskaj profile": the chosen folders in instances/ with a game but no profile become profiles again (all of them without a choice). */
handle('profiles:recover', async (ids?: string[]) => {
  const chosen = Array.isArray(ids) ? new Set(ids) : undefined;
  const found = (await orphanProfiles(store.profiles)).filter((p) => !chosen || chosen.has(p.id));
  // a folder with a readable name keeps it, a random id gets a number; never the name of another profile
  for (const p of found) {
    const taken = store.profiles.map((x) => x.name.toLowerCase());
    let n = 1;
    while (taken.includes(t('Odzyskany profil {0}', n).toLowerCase())) n++;
    p.name = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(p.id) ? t('Odzyskany profil {0}', n) : uniqueName(p.id.slice(0, 40), taken);
    store.profiles.push(p);
  }
  if (found.length) await persist();
  return found.length;
});

handle('profile:delete', async (id: string, trashFiles = false) => {
  if (store.profiles.length <= 1) throw new Error('Musi zostać przynajmniej jeden profil.');
  const profile = store.profiles.find((p) => p.id === id);
  // the folder only when it is the launcher's own and no other profile plays in it, to the system trash (it can be brought back), never while the game runs in it
  if (trashFiles && profile && ownsGameDir(profile) && !sharingFolder(profile, store.profiles).length) {
    if (profileBusy(id)) throw new Error(t('Najpierw zamknij grę tego profilu.'));
    const dir = profileGameDir(profile);
    if (await fsp.stat(dir).then(() => true, () => false)) await shell.trashItem(dir);
  }
  store.profiles = store.profiles.filter((p) => p.id !== id);
  void consoleHistory.forget(id).catch(() => {});
  // snapshots cannot be restored without their profile: they go to the trash
  if (profile && /^[\w-]+$/.test(id)) {
    const dir = snapshotsDirOf(profile);
    void fsp.stat(dir).then(() => shell.trashItem(dir), () => {}).catch(() => {});
  }
  // the Play bar and Profiles must not point at a profile that is gone
  if (store.settings.selectedProfileId === id) store.settings.selectedProfileId = store.profiles[0].id;
  await persist();
});
handle('profile:openDir', async (id: string) => {
  const profile = store.profiles.find((p) => p.id === id);
  if (!profile) return;
  const dir = profileGameDir(profile);
  await import('node:fs/promises').then((fs) => fs.mkdir(dir, { recursive: true }));
  await shell.openPath(dir);
});

handle('account:addOffline', async (name: string) => {
  const account = createOfflineAccount(name.trim());
  store.accounts.push(account);
  store.settings.selectedAccountId = account.id;
  await persist();
});
handle('account:delete', async (id: string) => {
  store.accounts = store.accounts.filter((a) => a.id !== id);
  await persist();
});

handle('account:loginMicrosoft', async () => {
  loginAbort?.abort();
  loginAbort = new AbortController();
  const clientId = store.settings.msClientId.trim();
  const code = await startDeviceCode(clientId);
  // copied right away so the player only has to paste it on the Microsoft page
  clipboard.writeText(code.user_code);
  send('login:code', { userCode: code.user_code, url: code.verification_uri, copied: true });
  if (code.verification_uri.startsWith('https://')) shell.openExternal(code.verification_uri);
  const tokens = await pollDeviceCode(clientId, code, loginAbort.signal);
  const account = await completeMicrosoftLogin(tokens, clientId);
  // Signing in again with the same Minecraft profile replaces the old entry, under the same id
  // (profiles that play as this account keep it)
  const before = store.accounts.find((a) => a.uuid === account.uuid);
  if (before) account.id = before.id;
  store.accounts = store.accounts.filter((a) => a.uuid !== account.uuid);
  store.accounts.push(account);
  store.settings.selectedAccountId = account.id;
  await persist();
  void signInWithMinecraft();
  return account.name;
});
handle('account:cancelLogin', () => loginAbort?.abort());

handle('loaders:versions', async (loader: Loader, versionId: string) => loaderVersions(loader, await resolveVersionId(versionId)));
/** One of the profile's content folders, e.g. to drop in files downloaded by hand from CurseForge. */
handle('profile:openFolder', async (id: string, folder: string) => {
  const profile = store.profiles.find((p) => p.id === id);
  if (!profile || !['mods', 'resourcepacks', 'shaderpacks', 'datapacks'].includes(folder)) return;
  const dir = inGame(profileGameDir(profile), folder);
  await import('node:fs/promises').then((fs) => fs.mkdir(dir, { recursive: true }));
  await shell.openPath(dir);
});
handle('profile:openMods', async (id: string) => {
  const profile = store.profiles.find((p) => p.id === id);
  if (!profile) return;
  const dir = path.join(profileGameDir(profile), 'mods');
  await import('node:fs/promises').then((fs) => fs.mkdir(dir, { recursive: true }));
  await shell.openPath(dir);
});
// ---------- background tasks (shown in the page's task panel) ----------

/** A long-running job the page shows with its own progress panel and a completion message. */
function startTask(title: string, icon?: string) {
  const id = randomUUID();
  send('task:start', { id, title, icon });
  return {
    progress: (stage: string, done: number, total: number, stats?: { bytes: number; totalBytes: number; speed: number }) =>
      send('task:progress', { id, stage, done, total, ...stats }),
    /** `missing`: files the player still has to download by hand (no "Play now" until they are there);
     * `action` 'cloud': the account's copy needs the player's choice (a button to it on the card). */
    finish: (ok: boolean, message: string, profileId?: string, missing = 0, action?: 'cloud') => {
      send('task:done', { id, ok, message, profileId, missing, action });
      // tell the player even when the launcher is in the background
      if (!win?.isFocused()) notifier.show({ title: 'SlashClient', body: message });
    },
  };
}

// ---------- profile icons ----------

handle('blocks:textures', async () => {
  const textures = await blockTextures();
  return textures && { faces: BLOCK_FACES, textures };
});
handle('cosmetics:textures', () => cosmeticTextures());
handle('profile:setIcon', async (id: string, icon: string) => {
  const profile = profileById(id);
  if (!/^block:[a-z-]+$/.test(icon) && icon !== '') throw new Error('Nieprawidłowa ikona');
  profile.icon = icon;
  await persist();
});
handle('profile:chooseIcon', async (id: string) => {
  const profile = profileById(id);
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
    title: t('Wybierz ikonę profilu'), filters: [{ name: t('Obrazy'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }], properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return false;
  await iconFromFile(profileGameDir(profile), filePaths[0]);
  profile.icon = 'custom';
  profile.iconVersion = Date.now();
  await persist();
  return true;
});
/** The icons any profile got before (the library), and which of them this profile has now. */
handle('icons:library', async (id: string) => {
  const profile = profileById(id);
  const existing = store.profiles.map((p) => iconFile(profileGameDir(p))).filter((f): f is string => !!f);
  const icons = await libraryIcons(LIBRARY, existing);
  const current = profile.icon === 'custom' ? await currentIconId(profileGameDir(profile)).catch(() => undefined) : undefined;
  return { icons, current };
});
handle('icons:use', async (id: string, iconId: string) => {
  const profile = profileById(id);
  await iconFromLibrary(profileGameDir(profile), iconId);
  profile.icon = 'custom';
  profile.iconVersion = Date.now();
  await persist();
});
handle('icons:remove', (iconId: string) => removeFromLibrary(LIBRARY, iconId));

// ---------- Modrinth and CurseForge content ----------

/** Where content comes from; the page switches between the two. */
type Source = 'modrinth' | 'curseforge';
/** CurseForge goes through the SlashClient server set in Settings (it holds the API key). */
const curseforge = () => setCurseForgeServer(store.settings.socialUrl);

function profileById(id: string): Profile {
  const profile = store.profiles.find((p) => p.id === id);
  if (!profile) throw new Error('Nie znaleziono profilu.');
  return profile;
}

async function profileTarget(id: string) {
  const profile = profileById(id);
  return { profile, gameDir: profileGameDir(profile), gameVersion: await resolveVersionId(profile.versionId) };
}

handle('content:search', async (profileId: string, query: string, type: ProjectType, offset?: number, source: Source = 'modrinth') => {
  // datapacks come from Modrinth only
  const find = source === 'curseforge' && type !== 'datapack' ? (curseforge(), searchCurseForge) : search;
  try {
    if (type === 'modpack') return await find({ query, type, offset });
    const { profile, gameVersion } = await profileTarget(profileId);
    return await find({ query, type, gameVersion, loader: profile.loader === 'vanilla' ? undefined : profile.loader, offset });
  } catch (err) {
    // the page shows CurseForge as unavailable instead of an error
    if (err instanceof CurseForgeUnavailable) return { hits: [], total: 0, unavailable: true };
    throw err;
  }
});
/** Removed files whose notification is long gone (the launcher was closed meanwhile) go to the system trash. */
const BIN_KEEP_MS = 30 * 60_000;
const trashFile = (file: string) => shell.trashItem(file);
handle('content:list', async (profileId: string) => {
  const { gameDir } = await profileTarget(profileId);
  void emptyBin(gameDir, trashFile, { olderThanMs: BIN_KEEP_MS }).catch(() => {});
  return listInstalled(gameDir);
});
/** A resource pack's textures next to the game's, before installing it (packPreview.ts). */
handle('content:packPreview', async (profileId: string, projectId: string, source: Source = 'modrinth', versionId?: string) => {
  const { gameVersion } = await profileTarget(profileId);
  if (source === 'curseforge') curseforge();
  return previewPack({ projectId: String(projectId), source: source === 'curseforge' ? 'curseforge' : 'modrinth', gameVersion, versionId, temp: app.getPath('temp') });
});
/** The pictures in a project's details window (its gallery on Modrinth, its screenshots on CurseForge). */
handle('content:gallery', async (projectId: string, source: Source = 'modrinth') => {
  if (source !== 'curseforge') return projectGallery(String(projectId));
  curseforge();
  return curseForgeScreenshots(String(projectId));
});
handle('content:versions', async (profileId: string, projectId: string, type: ProjectType, onlyCompatible: boolean, source: Source = 'modrinth') => {
  const list = source === 'curseforge' && type !== 'datapack' ? (curseforge(), listCurseForgeVersions) : listContentVersions;
  if (!onlyCompatible || type === 'modpack') return list(projectId, 'modpack');
  const { profile, gameVersion } = await profileTarget(profileId);
  return list(projectId, type, gameVersion, profile.loader === 'vanilla' ? undefined : profile.loader);
});
handle('content:checkUpdates', async (profileId: string) => {
  const { profile, gameDir, gameVersion } = await profileTarget(profileId);
  const loader = profile.loader === 'vanilla' ? undefined : profile.loader;
  curseforge();
  // CurseForge being off only hides updates of what came from there
  const [modrinth, cf] = await Promise.all([
    checkUpdates(gameDir, gameVersion, loader),
    checkCurseForgeUpdates(gameDir, gameVersion, loader).catch((err) => {
      if (err instanceof CurseForgeUnavailable) return [];
      throw err;
    }),
  ]);
  return [...modrinth, ...cf];
});
/** What the player is told when a mod went in without some library it needs. */
const lacks = (missing: string[]) => (missing.length ? [t('Nie udało się doinstalować wymaganych bibliotek: {0}.', [...new Set(missing)].join(', '))] : []);
/**
 * Mods being swapped for other versions (`holds`): not while the game runs, and no Play until it is done. Windows
 * does not let go of a jar the game runs from, so the old version would stay next to the new one.
 */
async function swappingMods<T>(profileId: string, holds: boolean, work: () => Promise<T>): Promise<T> {
  if (!holds) return work();
  // several mods updated one by one may overlap: the last one lets the profile go
  const others = swaps.get(profileId) ?? 0;
  if (!others && updating.has(profileId)) throw new Error(t('Poczekaj, aż skończy się aktualizacja profilu.'));
  if (!others && profileBusy(profileId)) throw new Error(t('Zamknij grę przed aktualizacją modów.'));
  if (snapshotRuns(profileById(profileId))) throw new Error(t('Poczekaj, aż skończy się zapisywanie lub przywracanie migawki.'));
  swaps.set(profileId, others + 1);
  updating.add(profileId);
  try {
    return await work();
  } finally {
    const left = swaps.get(profileId)! - 1;
    if (left) swaps.set(profileId, left);
    else {
      swaps.delete(profileId);
      doneUpdating(profileId);
    }
  }
}
const swaps = new Map<string, number>();
/** Updates (or changes the version of) installed items, one task for the whole batch. */
handle('content:update', async (profileId: string, items: Pick<UpdateInfo, 'type' | 'projectId' | 'latestVersionId' | 'title' | 'source'>[]) => {
  const { profile, gameDir, gameVersion } = await profileTarget(profileId);
  return swappingMods(profileId, items.some((i) => i.type === 'mod'), async () => {
    const before = await readManifest(gameDir);
    const task = startTask(items.length === 1 ? t('Aktualizowanie: {0}', items[0].title) : t('Aktualizowanie {0} elementów', items.length));
    const missing: string[] = [];
    try {
      for (const [i, item] of items.entries()) {
        task.progress(t('{0} ({1}/{2})', item.title, i + 1, items.length), i, items.length);
        if (item.source === 'curseforge') {
          curseforge();
          const res = await installCurseForgeProject(gameDir, item.projectId, item.type, gameVersion, profile.loader, undefined, item.latestVersionId, 'keep');
          missing.push(...res.missing, ...res.manual.map((m) => m.title));
        } else missing.push(...(await installProject(gameDir, item.projectId, item.type, gameVersion, profile.loader, undefined, item.latestVersionId, 'keep')).missing);
      }
      task.finish(true, [items.length === 1 ? t('Zaktualizowano {0}.', items[0].title) : t('Zaktualizowano {0} elementów.', items.length), ...lacks(missing)].join(' '));
    } catch (err) {
      task.finish(false, (err as Error).message);
      throw err;
    } finally {
      await keepSkipped(profile, gameDir, before);
    }
  });
});
// ---------- statistics ----------

handle('stats:get', async (days: number) => {
  const sessions = await readSessions();
  const summary = summarize(sessions, Date.now(), days);
  // profiles counted play time before stats.json existed; sessions also cover deleted profiles: take the larger
  const allTimeMs = Math.max(store.profiles.reduce((sum, p) => sum + (p.playTimeMs ?? 0), 0), sessions.reduce((sum, s) => sum + s.end - s.start, 0));
  return { ...summary, allTimeMs, names: Object.fromEntries(store.profiles.map((p) => [p.id, p.name])) };
});

// the last session summaries, for the statistics page
handle('sessionSummary:list', () => readSummaries());

/** Whether the seasonal look is allowed (the player's setting and the admin's switch, as the page knows them): the game is told so. */
let seasonAllowed = true;
handle('season:allowed', (on: unknown) => {
  seasonAllowed = on !== false;
});

/** The seasonal look's icon for the window and the taskbar (season.ts), or the usual one for null; only a PNG made by the page. */
handle('window:setIcon', (dataUrl: unknown) => {
  const own = typeof dataUrl === 'string' && dataUrl.length < 2_000_000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl);
  const img = own ? nativeImage.createFromDataURL(dataUrl) : nativeImage.createFromPath(ICON);
  if (img.isEmpty()) return;
  win?.setIcon(img);
  if (process.platform === 'darwin') app.dock?.setIcon(img);
});
/**
 * The Friends tab's red number (unread messages and invites) on the launcher's icon too, as Discord has it: a red dot
 * with the number over the taskbar's icon (Windows, the picture made by the page), the Dock's badge (macOS) or the
 * launcher's count (Linux, where the desktop shows one); 0, or the setting off, takes it away.
 */
handle('window:setBadge', (count: unknown, dataUrl: unknown) => {
  const n = store.settings.taskbarBadge === false ? 0 : Math.max(0, Math.min(9999, Math.floor(Number(count) || 0)));
  const label = n > 99 ? '99+' : String(n);
  if (process.platform === 'win32') {
    const own = n > 0 && typeof dataUrl === 'string' && dataUrl.length < 200_000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl);
    const img = own ? nativeImage.createFromDataURL(dataUrl) : null;
    win?.setOverlayIcon(img && !img.isEmpty() ? img : null, img ? label : '');
  } else if (process.platform === 'darwin') app.dock?.setBadge(n ? label : '');
  else app.setBadgeCount(n);
});
handle('sessionSummary:remove', (id: string) => (typeof id === 'string' ? removeSummary(id) : undefined));

async function finishSessionSummary(o: { profile: Profile; versionId: string; startedAt: number; endedAt: number; joins: { address: string; at: number }[]; code: number | null; byUser: boolean; benchmark: boolean }) {
  const display = summaryDisplay({ enabled: store.settings.sessionSummary !== false, code: o.code, byUser: o.byUser, durationMs: o.endedAt - o.startedAt, benchmark: o.benchmark });
  if (o.endedAt - o.startedAt < MIN_SESSION_MS || o.benchmark) return;
  const crashed = o.code !== 0 && !o.byUser;
  const summary = withStats(await collectSummary({
    gameDir: profileGameDir(o.profile), start: o.startedAt, end: o.endedAt, profile: o.profile, versionId: o.versionId, crashed, joins: o.joins,
  }), await readSessions().catch(() => []));
  await appendSummary(summary);
  if (display !== 'none') send('session:summary', { summary, display });
}

// ---------- importing instances from other launchers ----------

/** Instances found by the last scan; the page picks from these by key, never by path. */
let foreign = new Map<string, ForeignInstance>();
const foreignKey = (i: ForeignInstance) => `${i.source}|${i.gameDir}|${i.name}`;
function remember(list: ForeignInstance[]) {
  for (const i of list) foreign.set(foreignKey(i), i);
  return list.map((i) => ({ key: foreignKey(i), source: i.source, sourceName: SOURCE_NAMES[i.source], name: i.name, versionId: i.versionId, loader: i.loader, loaderVersion: i.loaderVersion, mods: i.mods, sharedDir: i.sharedDir, gameDir: i.gameDir }));
}
handle('import:find', async () => {
  foreign = new Map();
  return remember(await findInstances());
});
handle('import:folder', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, { title: t('Wybierz folder instancji'), properties: ['openDirectory'] });
  if (canceled || !filePaths[0]) return undefined;
  return remember(await instanceFromFolder(filePaths[0]));
});
handle('import:run', async (keys: string[]) => {
  const chosen = keys.map((k) => foreign.get(k)).filter((i): i is ForeignInstance => !!i);
  const created: string[] = [];
  const failed: string[] = [];
  // several instances share one progress card, so a big import does not flood the notification stack
  const many = chosen.length > 1;
  const shared = many ? startTask(t('Import profili ({0})', chosen.length)) : undefined;
  for (const [n, inst] of chosen.entries()) {
    const task = shared ?? startTask(t('Import: {0}', inst.name));
    const prefix = many ? `${inst.name} (${n + 1}/${chosen.length}) · ` : '';
    let fresh: Profile | undefined;
    making++;
    try {
      const profile = (fresh = newProfile({ name: inst.name, versionId: inst.versionId, loader: inst.loader, loaderVersion: inst.loaderVersion, ...newMemory() }));
      const dest = profileGameDir(profile);
      await copyInstance(inst, dest, (done, total, item) => task.progress(prefix + (item ? t('Kopiowanie: {0}', item) : t('Gotowe')), done, total));
      if (inst.icon) await iconFromFile(dest, inst.icon).then(() => { profile.icon = 'custom'; profile.iconVersion = Date.now(); }, () => {});
      store.profiles.push(profile);
      await persist();
      created.push(profile.id);
      if (!many) task.finish(true, t('Zaimportowano {0} z {1}.', inst.name, SOURCE_NAMES[inst.source]), profile.id);
    } catch (err) {
      // the half-copied folder of a profile never added would come back as a broken "Odzyskany profil"
      if (fresh && !store.profiles.includes(fresh)) await fsp.rm(profileGameDir(fresh), { recursive: true, force: true }).catch(() => {});
      failed.push(inst.name);
      if (!many) task.finish(false, (err as Error).message);
    } finally {
      doneMaking();
    }
  }
  if (shared) {
    const summary = t('Zaimportowane profile: {0} z {1}.', created.length, chosen.length);
    shared.finish(created.length > 0, failed.length ? `${summary} ${t('Nie udało się: {0}.', failed.join(', '))}` : summary);
  }
  return created;
});

// ---------- performance mods and mod checks ----------

interface PerfPlanItem { slug: string; projectId?: string; title: string; why: string; iconUrl?: string; installed: boolean }

/** Which performance mods fit this profile, and which of them are already there. */
handle('perf:plan', async (profileId: string): Promise<PerfPlanItem[]> => {
  const { profile, gameDir, gameVersion } = await profileTarget(profileId);
  const entries = perfModsFor(profile.loader);
  const have = await installedProjectIds(gameDir);
  // mods from a modpack or added by hand are not in our list: match them by mod id ("ferrite-core" ↔ "ferritecore")
  const norm = (s: string) => s.toLowerCase().replace(/[-_]/g, '');
  const ids = new Set([...(await installedModIds(gameDir))].map(norm));
  return Promise.all(entries.map(async (e) => {
    for (const slug of e.slugs) {
      const hit = await findFitting(slug, gameVersion, profile.loader);
      if (hit) return { slug: e.slugs[0], projectId: hit.projectId, title: hit.title, why: t(e.why), iconUrl: hit.iconUrl, installed: have.has(hit.projectId) || ids.has(norm(hit.slug)) };
    }
    // nothing fits this version, but it may still be there already
    if (e.slugs.some((s) => ids.has(norm(s)))) return { slug: e.slugs[0], title: e.slugs[0], why: t(e.why), installed: true };
    return { slug: e.slugs[0], title: e.slugs[0], why: t(e.why), installed: false };
  }));
});
/** Installs several Modrinth mods (with their dependencies) as one task. */
async function installMany(profileId: string, items: { projectId: string; title: string }[], title: string, role: InstallRole = 'direct') {
  const { profile, gameDir, gameVersion } = await profileTarget(profileId);
  const task = startTask(title);
  const done: string[] = [];
  const failed: string[] = [];
  for (const [i, item] of items.entries()) {
    task.progress(t('{0} ({1}/{2})', item.title, i + 1, items.length), i, items.length);
    try {
      const { installed, missing } = await installProject(gameDir, item.projectId, 'mod', gameVersion, profile.loader, undefined, undefined, role);
      done.push(...installed);
      failed.push(...missing);
    } catch {
      failed.push(item.title);
    }
  }
  const summary = t('Zainstalowano: {0}', [...new Set(done)].join(', ') || '—') + (failed.length ? ` · ${t('Nie udało się: {0}', failed.join(', '))}` : '');
  task.finish(!failed.length || done.length > 0, summary);
  return { done, failed };
}
handle('perf:install', (profileId: string, items: { projectId: string; title: string }[]) => installMany(profileId, items, t('Mody wydajności')));
handle('mods:check', async (profileId: string) => {
  const { profile, gameDir, gameVersion } = await profileTarget(profileId);
  return checkModsFolder(gameDir, profile.loader, gameVersion);
});
/** The Installed list's dependency tree ("Wymaga", "Potrzebny dla") with the same check as above, from one read of the jars. */
handle('mods:graph', async (profileId: string) => {
  const { profile, gameDir, gameVersion } = await profileTarget(profileId);
  const manifest = await readManifest(gameDir);
  const originOf = (file: string): ModOrigin => {
    const entry = manifest.find((m) => m.type === 'mod' && m.filename === file);
    // not in the launcher's notes at all: the player put it there by hand
    if (!entry) return 'direct';
    return entry.dependency === true ? 'dependency' : entry.dependency === false ? 'direct' : 'unknown';
  };
  return inspectModsFolder(gameDir, profile.loader, gameVersion, originOf);
});
/** Looks the missing mod ids up on Modrinth (id = slug for most mods), then CurseForge, and installs those found. */
handle('mods:fixMissing', async (profileId: string, ids: string[]) => {
  const { profile, gameDir, gameVersion } = await profileTarget(profileId);
  const aliases: Record<string, string> = { fabric: 'fabric-api', 'fabric-api-base': 'fabric-api', quilted_fabric_api: 'qsl', cloth_config: 'cloth-config', architectury: 'architectury-api' };
  const found: { projectId: string; title: string }[] = [];
  const notFound: string[] = [];
  for (const id of ids) {
    const candidates = [aliases[id], id.startsWith('fabric-') ? 'fabric-api' : undefined, id, id.replace(/_/g, '-')].filter((x): x is string => !!x);
    let hit;
    for (const c of [...new Set(candidates)]) if ((hit = await findFitting(c, gameVersion, profile.loader))) break;
    if (hit && !found.some((f) => f.projectId === hit!.projectId)) found.push({ projectId: hit.projectId, title: hit.title });
    else if (!hit) notFound.push(id);
  }
  // other mods need them: they count as dependencies (offered for removal once nothing needs them)
  if (found.length) await installMany(profileId, found, t('Brakujące mody'), 'dependency');
  // not on Modrinth: CurseForge, a project whose address name is the mod's id
  const fromCurse: string[] = [];
  for (const id of [...notFound]) {
    try {
      curseforge();
      const slugs = new Set([aliases[id], id, id.replace(/_/g, '-')].filter(Boolean));
      const { hits } = await searchCurseForge({ query: id.replace(/[_-]/g, ' '), type: 'mod', gameVersion, loader: profile.loader });
      const hit = hits.find((h) => slugs.has(h.slug));
      if (!hit) continue;
      const { installed, missing } = await installCurseForgeProject(gameDir, hit.id, 'mod', gameVersion, profile.loader, () => {}, undefined, 'dependency');
      fromCurse.push(...installed);
      notFound.push(...missing);
      notFound.splice(notFound.indexOf(id), 1);
    } catch {
      // no CurseForge (key, network): stays among the not found
    }
  }
  return { installed: [...found.map((f) => f.title), ...fromCurse], notFound };
});

handle('content:install', async (profileId: string, projectId: string, type: ContentType, title?: string, icon?: string, versionId?: string, source: Source = 'modrinth') => {
  const { profile, gameDir, gameVersion } = await profileTarget(profileId);
  if (type === 'mod' && profile.loader === 'vanilla') throw new Error('Ten profil nie ma mod loadera. Ustaw Fabric w ustawieniach profilu.');
  // the same when this replaces the version there is
  return swappingMods(profileId, type === 'mod' && (await installedProjectIds(gameDir)).has(projectId), async () => {
    const before = await readManifest(gameDir);
    const task = startTask(t('Instalowanie: {0}', title ?? ''), icon);
    try {
      const progress = (done: number, total: number, stats: { bytes: number; totalBytes: number; speed: number }) => task.progress(t('Pobieranie'), done, total, stats);
      let titles: string[];
      let missing: string[];
      let manual: ManualFile[] = [];
      if (source === 'curseforge') {
        curseforge();
        ({ installed: titles, manual, missing } = await installCurseForgeProject(gameDir, projectId, type, gameVersion, profile.loader, progress, versionId));
        if (manual.length) await rememberManual(profile, manual);
      } else ({ installed: titles, missing } = await installProject(gameDir, projectId, type, gameVersion, profile.loader, progress, versionId));
      const done = titles.length > 1 ? t('Zainstalowano {0} i zależności: {1}', titles[0], titles.slice(1).join(', ')) : titles.length ? t('Zainstalowano {0}', titles[0]) : '';
      const byHand = manual.length ? t('Do pobrania ręcznie ze strony CurseForge: {0}', manual.map((m) => m.title).join(', ')) : '';
      task.finish(true, [done, byHand, ...lacks(missing)].filter(Boolean).join(' · '));
      return { titles, manual };
    } catch (err) {
      task.finish(false, (err as Error).message);
      throw err;
    } finally {
      await keepSkipped(profile, gameDir, before);
    }
  });
});
/** The profile as it is now: its form saved during a long download put a new object in its place, and changes to the old one are lost. */
function asSaved(profile: Profile): Profile {
  return store.profiles.find((p) => p.id === profile.id) ?? profile;
}
/** What the account copy leaves out ("Co pomijać") goes by file names: an update's new name takes the old one's place. */
async function keepSkipped(started: Profile, gameDir: string, before: ManifestEntry[]) {
  const profile = asSaved(started);
  if (!profile.cloudSkip?.length) return;
  const next = skipAfterUpdate(profile.cloudSkip, before, await readManifest(gameDir));
  if (next.join('\n') === profile.cloudSkip.join('\n')) return;
  profile.cloudSkip = next;
  await persist();
}
/** Adds files to download by hand to the profile's list (shown on the Mods page until they are in place). */
async function rememberManual(started: Profile, files: ManualFile[]) {
  const profile = asSaved(started);
  const known = new Map((profile.manualFiles ?? []).map((f) => [manualKey(f), f]));
  for (const f of files) known.set(manualKey(f), f);
  profile.manualFiles = [...known.values()];
  await persist();
}
/** The files still to be downloaded by hand: those the player has put in place drop off the list. */
async function missingManual(profile: Profile): Promise<ManualFile[]> {
  if (!profile.manualFiles?.length) return [];
  const gameDir = profileGameDir(profile);
  const there = (file: string) => fsp.access(file).then(() => true, () => false);
  const exists = async (f: ManualFile) => {
    const file = inGame(gameDir, path.join(f.folder, path.basename(f.fileName)));
    return (await there(file)) || there(`${file}.disabled`);
  };
  const left = [];
  for (const f of profile.manualFiles) if (!(await exists(f))) left.push(f);
  if (left.length !== profile.manualFiles.length) {
    profile.manualFiles = left.length ? left : undefined;
    await persist();
  }
  // lists from older versions link to the file's page instead of its download
  return left.map((f) => ({ ...f, url: downloadLink(f.url) }));
}
handle('content:manual', (profileId: string) => missingManual(profileById(profileId)));
/** The player says they do not want these files (or got them elsewhere): forget the list. */
handle('content:manualDismiss', async (profileId: string) => {
  const profile = profileById(profileId);
  profile.manualFiles = undefined;
  await persist();
});

// ---------- finding files downloaded by hand (like Prism Launcher's "Blocked mods") ----------

/** Folders checked for downloaded files: the player's own list, else the system's Downloads folder. */
const watchedFolders = () => store.settings.manualWatchFolders ?? [app.getPath('downloads')];
type ManualStatus = { profileId: string; files: (ManualFile & { foundAt?: string })[]; folders: string[] };
let manualSession: { profileId: string; files: ManualFile[]; extra: string[]; found: Map<string, string>; last: string } | undefined;
let manualScanning: Promise<ManualStatus | undefined> | undefined;
let manualRescan = false;
const manualWatch = new FolderWatch(() => void scanManual());

function manualStatus(): ManualStatus | undefined {
  const s = manualSession;
  if (!s) return undefined;
  return { profileId: s.profileId, files: s.files.map((f) => ({ ...f, foundAt: s.found.get(manualKey(f)) })), folders: watchedFolders() };
}
/** Looks for the files again; the page hears about it (`manual:status`) when something was found or lost. */
async function scanManual(): Promise<ManualStatus | undefined> {
  if (manualScanning) {
    manualRescan = true;
    return manualScanning;
  }
  manualScanning = (async () => {
    do {
      manualRescan = false;
      const s = manualSession;
      if (!s) return undefined;
      const found = await findManualFiles(s.files, watchedFolders(), s.extra).catch(() => s.found);
      if (manualSession !== s) return manualStatus();
      s.found = found;
      const status = manualStatus()!;
      const now = JSON.stringify(status);
      if (now !== s.last) {
        s.last = now;
        send('manual:status', status);
      }
    } while (manualRescan);
    return manualStatus();
  })().finally(() => (manualScanning = undefined));
  return manualScanning;
}
function stopManual() {
  manualWatch.stop();
  manualSession = undefined;
}
/** The dialog opens: the profile's missing files, the watched folders watched until it closes. */
handle('manual:open', async (profileId: string) => {
  stopManual();
  const files = await missingManual(profileById(profileId));
  manualSession = { profileId, files, extra: [], found: new Map(), last: '' };
  manualWatch.start(watchedFolders());
  return scanManual();
});
handle('manual:close', () => stopManual());
/** Files dropped on the dialog (their paths, from the preload): checked by hash like the folders' files. */
handle('manual:drop', async (paths: unknown) => {
  const s = manualSession;
  if (!s || !Array.isArray(paths)) return manualStatus();
  for (const p of paths) if (typeof p === 'string' && path.isAbsolute(p) && !s.extra.includes(p)) s.extra.push(p);
  return scanManual();
});
/** OK: the found files are copied into the profile; what is still missing stays on the list. */
handle('manual:accept', async () => {
  const s = manualSession;
  if (!s) return { copied: 0, left: 0 };
  const profile = profileById(s.profileId);
  const copied = await copyManualFiles(profileGameDir(profile), s.files, s.found);
  stopManual();
  const left = await missingManual(profile);
  return { copied: copied.length, left: left.length };
});
/** "Open missing": every download page not found yet, in the browser. */
handle('manual:openMissing', async () => {
  const s = manualSession;
  if (!s) return;
  for (const f of s.files) {
    if (s.found.has(manualKey(f))) continue;
    const url = downloadLink(f.url);
    if (/^https:\/\/(www\.)?curseforge\.com\//.test(url)) await shell.openExternal(url);
  }
});
async function setWatchedFolders(folders: string[]) {
  store.settings.manualWatchFolders = folders;
  await persist();
  if (manualSession) {
    manualWatch.start(folders);
    await scanManual();
  }
  return folders;
}
handle('manual:folders', () => watchedFolders());
handle('manual:addFolder', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, { title: t('Wybierz folder do obserwowania'), properties: ['openDirectory'] });
  if (canceled || !filePaths[0]) return watchedFolders();
  const dir = path.resolve(filePaths[0]);
  const now = watchedFolders();
  const norm = (d: string) => (process.platform === 'linux' ? path.resolve(d) : path.resolve(d).toLowerCase());
  return now.some((d) => norm(d) === norm(dir)) ? now : setWatchedFolders([...now, dir]);
});
handle('manual:removeFolder', (dir: string) => setWatchedFolders(watchedFolders().filter((d) => d !== dir)));
type ContentRef = { type: ContentType; filename: string };
const contentRefs = (items: unknown): ContentRef[] => (Array.isArray(items) ? items : [])
  .filter((i): i is ContentRef => !!i && typeof i.filename === 'string' && ['mod', 'resourcepack', 'shader'].includes(i.type));
/** Several at once (the Installed list's selection); those already in that state are left alone. */
handle('content:toggleMany', async (profileId: string, items: unknown, enabled: boolean) => {
  const { gameDir } = await profileTarget(profileId);
  let changed = 0;
  for (const { type, filename } of contentRefs(items)) {
    const file = contentFile(gameDir, type, filename);
    const on = await fsp.access(file).then(() => true, () => false);
    const off = await fsp.access(`${file}.disabled`).then(() => true, () => false);
    if ((enabled && !off) || (!enabled && !on)) continue;
    await setEnabled(gameDir, type, filename, !!enabled);
    changed++;
  }
  return changed;
});
/** Removal with a way back: the files go aside in the profile ("Cofnij"), then to the system trash. */
handle('content:bin', async (profileId: string, items: unknown) => binContent((await profileTarget(profileId)).gameDir, contentRefs(items)));
handle('content:unbin', async (profileId: string, id: string) => restoreContent((await profileTarget(profileId)).gameDir, String(id)));
handle('content:binDone', async (profileId: string, id: string) => emptyBin((await profileTarget(profileId)).gameDir, trashFile, { id: String(id) }));

/** Creates a new profile from a .mrpack file and returns its id. */
/**
 * Creates a profile from a .mrpack with a visible progress panel, a completion
 * message and (for Modrinth packs) the pack's own icon.
 */
type Pack = { file: string; version?: VersionInfo; source?: Source; iconUrl?: string };

/** Applies a modpack's game version and loader to a profile and remembers which pack/version it is. */
function applyPack(profile: Profile, info: ModpackInfo, version: VersionInfo | undefined, title: string, source?: Source) {
  Object.assign(profile, { versionId: info.gameVersion, loader: info.loader, loaderVersion: info.loaderVersion });
  if (version) profile.modpack = { projectId: version.projectId, versionId: version.id, versionNumber: version.versionNumber, title, ...(source === 'curseforge' ? { source } : {}) };
}

/** Installs (or, with `update`, moves to) a pack file of either kind; CurseForge files kept on their site are remembered. */
async function installPackFile(profile: Profile, file: string, update: boolean, onStage: Parameters<typeof installMrpack>[2]): Promise<{ info: ModpackInfo; manual: ManualFile[] }> {
  const gameDir = profileGameDir(profile);
  if (!isCurseForgePack(file)) return { info: await (update ? updateMrpack : installMrpack)(file, gameDir, onStage), manual: [] };
  curseforge();
  const info = await (update ? updateCurseForgePack : installCurseForgePack)(file, gameDir, onStage);
  // a new version of the pack has its own list
  profile.manualFiles = undefined;
  if (info.manual.length) await rememberManual(profile, info.manual);
  return { info, manual: info.manual };
}

const manualNote = (manual: ManualFile[]) => manual.length
  ? ` ${t('Autorzy {0} plików pozwalają je pobrać tylko ze strony CurseForge: lista jest w zakładce Mody tego profilu.', manual.length)}`
  : '';

async function installModpackTask(title: string, iconUrl: string | undefined, getPack: (task: ReturnType<typeof startTask>) => Promise<Pack>): Promise<string> {
  const task = startTask(t('Instalowanie modpacka: {0}', title), iconUrl);
  let fresh: Profile | undefined;
  making++;
  try {
    const pack = await getPack(task);
    const { file, version, source } = pack;
    const profile = (fresh = newProfile(newMemory()));
    const gameDir = profileGameDir(profile);
    const { info, manual } = await installPackFile(profile, file, false, task.progress);
    profile.name = info.name;
    applyPack(profile, info, version, info.name, source);
    const memoryNote = await fitPackMemory(profile);
    // the page's picture, else the one the site gives for the pack (a CurseForge zip: looked up by its manifest)
    let icon = iconUrl ?? pack.iconUrl;
    if (!icon && isCurseForgePack(file)) icon = await curseForgePackIcon(readCursePack(file).manifest).catch(() => undefined);
    if (icon) {
      task.progress(t('Pobieranie ikony'), 0, 1);
      // a missing icon is not worth failing the install; a CurseForge thumbnail that fails gets the full logo
      const tries = [icon, pack.iconUrl].filter((u, i, all): u is string => !!u && all.indexOf(u) === i);
      for (const url of tries) {
        if (await iconFromUrl(gameDir, url).then(() => true, (err) => (console.error(`icon ${url}: ${(err as Error).message}`), false))) {
          Object.assign(profile, { icon: 'custom', iconVersion: Date.now() });
          break;
        }
      }
    }
    store.profiles.push(profile);
    store.settings.selectedProfileId = profile.id;
    await persist();
    // ready to play only with every file there
    task.finish(true, (manual.length ? t('Zainstalowano modpack {0}.', info.name) : t('Zainstalowano modpack {0}. Profil jest gotowy do gry.', info.name)) + memoryNote + manualNote(manual), profile.id, manual.length);
    return profile.id;
  } catch (err) {
    // the half-filled folder of a profile never added would come back as a broken "Odzyskany profil"
    if (fresh && !store.profiles.includes(fresh)) await fsp.rm(profileGameDir(fresh), { recursive: true, force: true }).catch(() => {});
    task.finish(false, t('Nie udało się zainstalować modpacka: {0}', (err as Error).message));
    throw err;
  } finally {
    doneMaking();
  }
}

/** Downloads a pack from either site. */
function downloadPack(source: Source, projectId: string, task: ReturnType<typeof startTask>, versionId?: string): Promise<Pack> {
  const progress = (d: number, n: number, s: { bytes: number; totalBytes: number; speed: number }) => task.progress(t('Pobieranie modpacka'), d, n, s);
  if (source === 'curseforge') {
    curseforge();
    return downloadCurseForgePack(projectId, progress, versionId).then((p) => ({ ...p, source }));
  }
  return downloadModpack(projectId, progress, versionId);
}

handle('modpack:install', (projectId: string, title: string, iconUrl?: string, versionId?: string, source: Source = 'modrinth') =>
  installModpackTask(title, iconUrl, (task) => downloadPack(source, projectId, task, versionId)));
handle('modpack:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
    title: t('Importuj modpack'), filters: [{ name: t('Modpack Modrinth lub CurseForge'), extensions: ['mrpack', 'zip'] }], properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return undefined;
  const file = filePaths[0];
  // a file downloaded from Modrinth is recognised, so the profile can be updated later (a CurseForge zip cannot be)
  return installModpackTask(path.basename(file).replace(/\.(mrpack|zip)$/i, ''), undefined, async () =>
    ({ file, version: isCurseForgePack(file) ? undefined : await identifyModpack(file) }));
});

/** The modpack a profile came from, and the newest version available. */
handle('modpack:check', async (profileId: string) => {
  const profile = profileById(profileId);
  if (!profile.modpack) return undefined;
  if (profile.modpack.source === 'curseforge') {
    curseforge();
    return { current: profile.modpack, latest: await latestCurseForgePack(profile.modpack.projectId) };
  }
  return { current: profile.modpack, latest: await latestModpackVersion(profile.modpack.projectId) };
});

/** Moves a modpack profile to another version (newest when none is given). */
handle('modpack:update', async (profileId: string, versionId?: string) => {
  const profile = profileById(profileId);
  const pack = profile.modpack;
  if (!pack) throw new Error(t('Ten profil nie pochodzi z modpacka Modrinth ani CurseForge.'));
  if (profileBusy(profile.id)) throw new Error(t('Zamknij grę przed aktualizacją modpacka.'));
  if (snapshotRuns(profile)) throw new Error(t('Poczekaj, aż skończy się zapisywanie lub przywracanie migawki.'));
  const task = startTask(t('Aktualizowanie modpacka: {0}', pack.title), undefined);
  updating.add(profile.id);
  /** The snapshot taken just before the files were replaced, while they are being replaced. */
  let replacing: { id: string } | undefined;
  try {
    const source: Source = pack.source ?? 'modrinth';
    const { file, version } = await downloadPack(source, pack.projectId, task, versionId);
    // mods and config as they are now, so a broken update is one click from undone
    task.progress(t('Zapisywanie migawki profilu'), 0, 1);
    replacing = await withSnapshotLock(profile, () => createSnapshot({
      dir: snapshotsDirOf(profile), gameDir: profileGameDir(profile), profile, reason: 'update', label: `${pack.versionNumber} → ${version?.versionNumber ?? '?'}`,
    }));
    // a launcher closed (or crashed) halfway puts the snapshot back at its next start
    await markReplacing(snapshotsDirOf(profile), replacing.id);
    const { info, manual } = await installPackFile(profile, file, true, task.progress);
    replacing = undefined;
    applyPack(profile, info, version, pack.title, source);
    const memoryNote = await fitPackMemory(profile, true);
    await persist();
    task.finish(true, t('Modpack {0} ma teraz wersję {1}.', pack.title, version!.versionNumber) + memoryNote + manualNote(manual), profile.id, manual.length);
  } catch (err) {
    // the old version's files were already removed when a download failed: the snapshot puts them back
    const restored = !!replacing && await restoreBefore(profile, replacing.id).then(() => true, () => false);
    const message = (err as Error).message + (restored ? ` ${t('Poprzednie mody i konfiguracja wróciły z migawki.')}` : '');
    task.finish(false, t('Nie udało się zaktualizować modpacka: {0}', message));
    throw restored ? new Error(message) : err;
  } finally {
    await stopReplacing(profile.id);
    doneUpdating(profile.id);
  }
});

handle('profile:recommendedMemory', (id: string) => profileRecommendedMemory(profileById(id)));
// ---------- copying and exporting profiles ----------

/** Folders that are never copied with a profile: per-session files and potentially huge archives. */
const NOT_COPIED = new Set(['logs', 'crash-reports', 'screenshots', 'backups', 'debug']);

/** A copy of a profile; the page asks first (with or without its worlds) in its own window. */
handle('profile:duplicate', async (id: string, worlds?: boolean) => {
  const withWorlds = worlds === true;
  const source = profileById(id);
  // a running game writes its worlds all the time: a copy taken now could be a broken world
  if (withWorlds && profileBusy(id)) throw new Error(t('Najpierw zamknij grę tego profilu.'));
  // everything but the identity, folder and play history comes along
  const { id: _id, gameDir: _dir, playTimeMs: _time, lastPlayedAt: _at, lastTarget: _target, ...settings } = source;
  const copy = newProfile({ ...settings, name: t('{0} (kopia)', source.name) });
  const task = startTask(t('Kopiowanie profilu: {0}', source.name));
  making++;
  try {
    const from = profileGameDir(source);
    task.progress(t('Kopiowanie plików'), 0, 1);
    await copyContents(from, profileGameDir(copy), (src) => {
      const top = path.relative(from, src).split(path.sep)[0];
      return !NOT_COPIED.has(top) && (withWorlds || top !== 'saves');
    });
    store.profiles.push(copy);
    await persist();
    task.finish(true, t('Utworzono profil „{0}”', copy.name));
    return copy.id;
  } catch (err) {
    // the half-copied folder of a profile never added would come back as a broken "Odzyskany profil"
    if (!store.profiles.includes(copy)) await fsp.rm(profileGameDir(copy), { recursive: true, force: true }).catch(() => {});
    task.finish(false, (err as Error).message);
    throw err;
  } finally {
    doneMaking();
  }
});

/** What each part of a profile holds, for the export dialog. */
handle('profile:exportPreview', async (id: string) => countParts(profileGameDir(profileById(id))));

/** Links for mods and packs: Modrinth by hash, then CurseForge for what the launcher installed from there. Offline, files are just packed. */
const packLinks = (gameDir: string): LinkResolver => async (files) => {
  const links = await modrinthLinks(files.map((f) => f.sha1)).catch(() => new Map<string, string>());
  const rest = new Set(files.map((f) => f.sha1).filter((sha1) => !links.has(sha1)));
  curseforge();
  const cf = rest.size ? await curseForgeLinks(gameDir, rest).catch(() => undefined) : undefined;
  for (const [sha1, url] of cf?.links ?? []) links.set(sha1, url);
  return { links, manual: cf?.manual ?? new Map() };
};

const validParts = (parts: unknown): PackPart[] =>
  Array.isArray(parts) ? PACK_PARTS.filter((p) => parts.includes(p)) : DEFAULT_PARTS;

/** A running game writes its worlds all the time: packed now, they could be broken ones. */
function worldsAtRest(profile: Profile, parts: PackPart[]) {
  if (parts.includes('worlds') && profileBusy(profile.id)) throw new Error(t('Najpierw zamknij grę tego profilu.'));
}

/** Writes a profile as a .mrpack with the chosen parts (export to a file, and sharing by code). */
async function packProfile(profile: Profile, out: string, parts: PackPart[], onStage: Parameters<typeof installMrpack>[2], skip?: string[], forAccount = false) {
  worldsAtRest(profile, parts);
  const gameVersion = await resolveVersionId(profile.versionId);
  // a pack needs an exact loader version; "newest stable" is resolved now
  let loaderVersion = profile.loaderVersion;
  if (profile.loader !== 'vanilla' && !loaderVersion) {
    const all = await loaderVersions(profile.loader, gameVersion);
    loaderVersion = (all.find((v) => v.stable) ?? all[0])?.version ?? '';
  }
  const gameDir = profileGameDir(profile);
  // the settings say "this game version" exactly, like the pack's index; an empty loader version (newest stable) stays empty
  const settings = { ...settingsOf(profile), versionId: gameVersion, ...(forAccount ? { cloudSkip: profile.cloudSkip ?? [] } : {}) };
  const res = await writeProfilePack({
    gameDir, out, name: profile.name, gameVersion, loader: profile.loader, loaderVersion, parts, settings, resolve: packLinks(gameDir), onStage, skip,
  });
  return { ...res, gameVersion };
}

handle('profile:export', async (id: string, parts?: PackPart[]) => {
  const profile = profileById(id);
  const chosen = validParts(parts);
  worldsAtRest(profile, chosen);
  const { canceled, filePath } = await dialog.showSaveDialog(win!, {
    title: t('Eksportuj profil'),
    defaultPath: `${profile.name.replace(/[\\/:*?"<>|]/g, '_')}.mrpack`,
    filters: [{ name: 'Modpack Modrinth', extensions: ['mrpack'] }],
  });
  if (canceled || !filePath) return undefined;
  const task = startTask(t('Eksport: {0}', profile.name));
  try {
    const res = await packProfile(profile, filePath, chosen, task.progress);
    const manual = res.manual ? ` ${t('Do pobrania ręcznie z CurseForge: {0} (lista jest w paczce).', res.manual)}` : '';
    task.finish(true, t('Zapisano {0}: {1} plików z linkami, {2} w paczce.', path.basename(filePath), res.linked, res.bundled) + manual);
    shell.showItemInFolder(filePath);
    return filePath;
  } catch (err) {
    task.finish(false, (err as Error).message);
    throw err;
  }
});

/** Pack files picked in the import dialog: the page only gets a key, never sends a path back. */
const pickedPacks = new Map<string, string>();

handle('profile:importPick', async (): Promise<{ key: string; summary: PackSummary } | undefined> => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
    title: t('Importuj profil'), filters: [{ name: t('Profil lub modpack (.mrpack, .zip)'), extensions: ['mrpack', 'zip'] }], properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return undefined;
  const file = filePaths[0];
  let summary: PackSummary;
  if (isCurseForgePack(file)) {
    const { manifest } = readCursePack(file);
    summary = {
      kind: 'curseforge', name: manifest.name, gameVersion: manifest.gameVersion, loader: manifest.loader, loaderVersion: manifest.loaderVersion,
      parts: {}, linked: manifest.files.length, bundled: 0, manual: 0,
    };
  } else summary = readPackSummary(file);
  const key = randomUUID();
  pickedPacks.set(key, file);
  return { key, summary };
});

/** Makes a new profile from a picked pack, with the parts the player kept ticked. */
handle('profile:importPack', async (key: string, opts: { name?: string; parts?: PackPart[] }) => {
  const file = pickedPacks.get(key);
  if (!file) throw new Error(t('Wybierz plik jeszcze raz.'));
  pickedPacks.delete(key);
  if (isCurseForgePack(file)) {
    return installModpackTask(path.basename(file).replace(/\.zip$/i, ''), undefined, async () => ({ file }));
  }
  const parts = validParts(opts?.parts);
  const summary = readPackSummary(file);
  const name = uniqueName((opts?.name ?? '').trim().slice(0, 40) || summary.name, store.profiles.map((p) => p.name));
  const task = startTask(t('Importowanie profilu: {0}', name));
  let fresh: Profile | undefined;
  making++;
  try {
    const profile = (fresh = newProfile(newMemory()));
    const gameDir = profileGameDir(profile);
    const info = await installMrpack(file, gameDir, task.progress, includePath(parts));
    // a pack exported by SlashClient is not a Modrinth modpack; one downloaded from Modrinth is, and can be updated later
    const version = summary.settings ? undefined : await identifyModpack(file).catch(() => undefined);
    applyPack(profile, info, version, summary.name);
    if (summary.settings && parts.includes('settings')) {
      applySettings(profile, summary.settings);
      if (profile.icon === 'custom') profile.iconVersion = Date.now();
    }
    const memoryNote = summary.settings && parts.includes('settings') ? '' : await fitPackMemory(profile);
    // a custom icon whose picture was not in the pack falls back to the default one
    if (profile.icon === 'custom' && !iconFile(gameDir)) profile.icon = '';
    // the pack's own game settings would be replaced by the shared ones at launch
    if ((parts.includes('options') && summary.parts.options) || (parts.includes('servers') && summary.parts.servers)) profile.syncOptions = false;
    profile.name = name;
    const manual = parts.includes('mods') || parts.includes('resourcepacks') || parts.includes('shaderpacks') ? manualFilesOf(summary.settings) : [];
    store.profiles.push(profile);
    store.settings.selectedProfileId = profile.id;
    if (manual.length) await rememberManual(profile, manual);
    await persist();
    task.finish(true, t('Zaimportowano profil {0}.', name) + memoryNote + manualNote(manual), profile.id, manual.length);
    return profile.id;
  } catch (err) {
    // the half-filled folder of a profile never added would come back as a broken "Odzyskany profil"
    if (fresh && !store.profiles.includes(fresh)) await fsp.rm(profileGameDir(fresh), { recursive: true, force: true }).catch(() => {});
    task.finish(false, t('Nie udało się zaimportować profilu: {0}', (err as Error).message));
    throw err;
  } finally {
    doneMaking();
  }
});

// ---------- sharing a profile by code ----------

const shareTemp = () => path.join(app.getPath('temp'), 'slashclient-shares');
function shareSession(): { server: string; token: string } {
  const token = socialToken();
  if (!token) throw new Error(shareErrorText('unauthorized', 401));
  return { server: store.settings.socialUrl, token };
}
const validSkip = (skip: unknown): string[] =>
  Array.isArray(skip) ? skip.filter((s): s is string => typeof s === 'string' && s.length < 500 && !s.includes('..')).slice(0, 5000) : [];

/** Files of the chosen parts that look like they hold a password or token, for the share dialog. */
handle('profile:shareScan', async (id: string, parts?: PackPart[]) => {
  const profile = profileById(id);
  return scanSecrets(profileGameDir(profile), validParts(parts), profile.jvmArgs);
});

/** Packs the profile without the files the player unticked (`confirmed`: ticked in spite of a likely secret), uploads it and answers with the code. */
handle('profile:share', async (id: string, parts?: PackPart[], skip?: string[], confirmed?: string[]) => {
  const profile = profileById(id);
  const session = shareSession();
  const task = startTask(t('Udostępnianie: {0}', profile.name));
  const dir = shareTemp();
  await fsp.mkdir(dir, { recursive: true });
  await cleanShareTemp(dir);
  const file = path.join(dir, `${randomUUID()}.mrpack`);
  try {
    await refuseSecrets(profileGameDir(profile), validParts(parts), profile.jvmArgs, validSkip(skip), validSkip(confirmed));
    const res = await packProfile(profile, file, validParts(parts), task.progress, validSkip(skip));
    task.progress(t('Wysyłanie na serwer'), 0, 1);
    const share = await uploadShare({ ...session, file, name: profile.name, gameVersion: res.gameVersion, loader: profile.loader });
    task.finish(true, t('Profil {0} udostępniony kodem {1}.', profile.name, formatCode(share.code)));
    return share;
  } catch (err) {
    task.finish(false, t('Nie udało się udostępnić profilu: {0}', (err as Error).message));
    throw err;
  } finally {
    await fsp.rm(file, { force: true }).catch(() => {});
  }
});
handle('profile:shares', async () => {
  const { server, token } = shareSession();
  return listShares(server, token);
});
handle('profile:shareDelete', async (code: string) => {
  const { server, token } = shareSession();
  const valid = normalizeCode(code);
  if (valid) await deleteShare(server, token, valid);
});

/** Downloads the pack behind a code; then it is imported like a picked file (profile:importPack). */
handle('profile:importCode', async (raw: string): Promise<{ key: string; summary: PackSummary; share: SharedProfile }> => {
  const code = normalizeCode(raw);
  if (!code) throw new Error(t('Kod ma 8 znaków, np. ABCD-EFGH.'));
  const server = store.settings.socialUrl;
  const share = await shareInfo(server, code);
  const dir = shareTemp();
  await cleanShareTemp(dir);
  const file = path.join(dir, `${randomUUID()}.mrpack`);
  await downloadShare(server, code, file);
  try {
    // a shared profile is always a SlashClient .mrpack; a CurseForge zip under a code is refused
    if (isCurseForgePack(file)) throw new Error(t('To nie jest modpack Modrinth (.mrpack).'));
    const summary = readPackSummary(file);
    const key = randomUUID();
    pickedPacks.set(key, file);
    return { key, summary, share };
  } catch (err) {
    await fsp.rm(file, { force: true }).catch(() => {});
    throw err;
  }
});

/** Publishes the log on the SlashClient server (the page has asked the player first, in its own window). */
async function shareLogText(text: string) {
  const shared = await shareLog(text, store.settings.socialUrl);
  clipboard.writeText(shared.url);
  return shared;
}
handle('log:share', async (text: string) => (await shareLogText(text)).url);
/** What a bug report says about the profile's game and this computer (shown to the player first). */
async function bugDetails(profileId?: string): Promise<BugDetails> {
  const specs = await deviceSpecs().catch(() => undefined);
  const { width, height } = screen.getPrimaryDisplay().size;
  const details: BugDetails = {
    launcher: app.getVersion(), os: specs?.os, cpu: specs?.cpu, gpu: specs?.gpu, ram: specs && `${specs.ramGb} GB`, screen: `${width}×${height}`,
  };
  const profile = profileId ? profileById(profileId) : undefined;
  if (!profile) return details;
  const items = await listInstalled(profileGameDir(profile)).catch(() => []);
  return {
    ...details,
    game: await resolveVersionId(profile.versionId).catch(() => profile.versionId),
    loader: `${LOADER_NAMES[profile.loader]} ${profile.loaderVersion}`.trim(),
    java: profile.javaPath ? 'custom' : effectiveJavaVendor(profile.javaVendor, store.settings.javaVendor),
    memory: `${profile.memoryMb} MB`,
    mods: items.filter((i) => i.type === 'mod' && i.enabled).map((i) => `${i.title} ${i.versionNumber ?? ''}`.trim()),
  };
}
handle('bug:details', (profileId?: string) => bugDetails(profileId));
/** A bug report on the site: the log (when there is one) and the details wait there while the player signs in. */
handle('bug:report', async (text?: string, profileId?: string) => {
  const params = new URLSearchParams({ nowe: '1', wersja: app.getVersion() });
  const logId = text?.trim() ? (await shareLogText(text)).id : '';
  if (logId) params.set('log', logId);
  const draft = await sendBugDraft(store.settings.socialUrl, logId, await bugDetails(profileId));
  if (draft) params.set('szkic', draft);
  await shell.openExternal(`${store.settings.socialUrl.replace(/\/$/, '')}/zgloszenia?${params}`);
  return true;
});
handle('servers:list', (force?: boolean) => listServers(force));
// a server that is off is an answer, not an error: no noise in the log for every offline server
handle('servers:ping', (address: string) => pingServer(address).catch((err: Error) => ({ offline: err.message })));
handle('servers:details', (id: string, withHistory?: boolean) => serverDetails(id, withHistory !== false));
handle('servers:history', (id: string) => serverHistory(id));

// voting on the server list in one click: the SlashClient server vouches for the player's Minecraft
// name (verified by Mojang when linked) to the list (server/src/serverVotes.ts)
const SERVER_ID = /^[\w.:-]{1,100}$/;
/** The Minecraft account chosen in the launcher, when it is a Microsoft one: its name is the one to vote as. */
function votingAccount() {
  const account = store.accounts.find((a) => a.id === store.settings.selectedAccountId) ?? store.accounts[0];
  return account?.type === 'msa' ? account : undefined;
}
handle('servers:voted', (ids: string[]) => socialCall(async () => {
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string' && SERVER_ID.test(id))) throw new SocialError('bad_request');
  const signedIn = !!socialToken();
  try {
    return await social.call('POST', '/v1/servers/voted', { ids: ids.slice(0, 100), nick: votingAccount()?.name }, signedIn);
  } catch (err) {
    // a server from before voting (or an expired session): voting on the website
    if (err instanceof SocialError && (err.httpStatus === 404 || err.code === 'offline')) return { enabled: false, nick: null, voted: {} };
    throw err;
  }
}));
handle('servers:vote', (id: string) => socialCall(async () => {
  if (typeof id !== 'string' || !SERVER_ID.test(id)) throw new SocialError('bad_request');
  const account = votingAccount();
  const vote = () => social.call<{ ok: boolean; nick: string; votes: number | null }>('POST', `/v1/servers/${encodeURIComponent(id)}/vote`, { nick: account?.name });
  try {
    return await vote();
  } catch (err) {
    // the chosen Minecraft account is not linked yet: link it (Mojang confirms it) and vote again
    if (account && err instanceof SocialError && (err.code === 'mc_not_linked' || err.code === 'mc_account_not_linked')) {
      await linkMinecraft(account.id);
      return vote();
    }
    throw err;
  }
}));

// ---------- worlds, backups, screenshots ----------

const gameDirOf = (profileId: string) => profileGameDir(profileById(profileId));
handle('worlds:list', (profileId: string) => listWorlds(gameDirOf(profileId)));
handle('worlds:backup', (profileId: string, folder: string) => backupWorld(gameDirOf(profileId), folder));
handle('backups:list', (profileId: string) => listBackups(gameDirOf(profileId)));
handle('backups:restore', (profileId: string, name: string) => restoreBackup(gameDirOf(profileId), name));
handle('backups:delete', (profileId: string, name: string) => deleteFile(gameDirOf(profileId), 'backups', name));
handle('screenshots:list', (profileId: string) => listScreenshots(gameDirOf(profileId)));
handle('clips:list', (profileId: string) => listClips(gameDirOf(profileId)));
handle('clips:delete', (profileId: string, name: string) => deleteFile(gameDirOf(profileId), 'clips', name));
handle('screenshots:delete', (profileId: string, name: string) => deleteFile(gameDirOf(profileId), 'screenshots', name));
// trimming clips and sharing screenshots and clips by link (mediaShare.ts)
// the game's clips (Motion-JPEG AVI, cheap to record) made into WebM, which Discord plays (clipConvert.ts)
const clipConverter = createClipConverter({
  dir: __dirname,
  notify: (state) => send('clips:convert', state),
  // never deleted for good: the AVI can be taken back out of the trash
  trash: (file) => shell.trashItem(file),
  quality: () => (store.settings.clipsWebmQuality === 'high' ? 'high' : 'discord'),
  log: (message) => console.warn(`[clips] ${message}`),
});
/** Clips saved since this launcher started making WebMs are made into WebMs by themselves; older ones on request. */
const clipsSince = () => store.settings.clipsWebmSince ?? Date.now();
const autoWebm = () => store.settings.clipsAutoWebm !== false;
registerMediaSharing({ handle, gameDirOf, session: () => shareSession(), copy: (text) => clipboard.writeText(text), converter: clipConverter });
// ---------- config editor and disk cleanup (maintenance.ts) ----------

registerMaintenance({
  handle, profiles: () => store.profiles, running: profileBusy, anyRunning: () => games.size > 0 || launching.size > 0 || updating.size > 0 || making > 0,
  trash: (file) => shell.trashItem(file), openPath: (dir) => shell.openPath(dir), defaultJavaVendor: () => store.settings.javaVendor,
});
registerLauncherTools({
  handle, profiles: () => store.profiles, running: profileBusy, socialUrl: () => store.settings.socialUrl,
  // the account the profile plays as (its own, else the one picked on the Play tab) may have shared settings of its own
  sharedDir: (profile) => sharedDirFor(store.accounts.some((a) => a.id === profile.accountId) ? profile.accountId : store.settings.selectedAccountId, store.settings.sharedPerAccount),
});

handle('file:open', (file: string) => {
  // only the gallery's screenshots and clips: not a script or a program someone put into a profile's folder
  if (typeof file === 'string' && /\.(png|jpe?g|webp|gif|webm|mp4|avi)$/i.test(file) && isInsideInstances(file)) return shell.openPath(file);
});

// ---------- world export and import (.zip), datapacks in a world ----------

handle('worlds:export', async (profileId: string, folder: string) => {
  const gameDir = gameDirOf(profileId);
  const { canceled, filePath } = await dialog.showSaveDialog(win!, {
    title: t('Eksportuj świat'), defaultPath: `${folder.replace(/[\\/:*?"<>|]/g, '_')}.zip`, filters: [{ name: t('Świat Minecrafta (.zip)'), extensions: ['zip'] }],
  });
  if (canceled || !filePath) return undefined;
  const task = startTask(t('Eksport świata: {0}', folder));
  try {
    task.progress(t('Pakowanie świata'), 0, 1);
    const size = await exportWorld(gameDir, folder, filePath);
    task.finish(true, t('Zapisano {0} ({1} MB).', path.basename(filePath), (size / 1024 / 1024).toFixed(1)));
    shell.showItemInFolder(filePath);
    return filePath;
  } catch (err) {
    task.finish(false, (err as Error).message);
    throw err;
  }
});

/** World zips picked in the import dialog: the page only gets a key, never sends a path back. */
const pickedWorlds = new Map<string, string>();

handle('worlds:importPick', async (): Promise<{ key: string; summary: WorldZipSummary } | undefined> => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
    title: t('Importuj świat'), filters: [{ name: t('Świat Minecrafta (.zip)'), extensions: ['zip'] }], properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return undefined;
  const { summary } = await readWorldZip(filePaths[0]);
  const key = randomUUID();
  pickedWorlds.set(key, filePaths[0]);
  return { key, summary };
});

handle('worlds:import', async (profileId: string, key: string) => {
  const file = pickedWorlds.get(key);
  if (!file) throw new Error(t('Wybierz plik jeszcze raz.'));
  pickedWorlds.delete(key);
  const gameDir = gameDirOf(profileId);
  const task = startTask(t('Import świata: {0}', path.basename(file)));
  try {
    const folder = await importWorldZip(gameDir, file, (done, total) => task.progress(t('Rozpakowywanie'), done, total));
    task.finish(true, t('Zaimportowano świat „{0}”.', folder));
    return folder;
  } catch (err) {
    task.finish(false, t('Nie udało się zaimportować świata: {0}', (err as Error).message));
    throw err;
  }
});

handle('datapacks:list', (profileId: string, world: string) => listDatapacks(gameDirOf(profileId), world));
handle('datapacks:remove', (profileId: string, world: string, filename: string) => removeDatapack(gameDirOf(profileId), world, filename));
/** Datapacks come from Modrinth only and go into one world of the profile. */
handle('datapacks:install', async (profileId: string, world: string, projectId: string, title?: string, icon?: string, versionId?: string) => {
  const { gameDir, gameVersion } = await profileTarget(profileId);
  const task = startTask(t('Instalowanie: {0}', title ?? ''), icon);
  try {
    const file = await datapackFile(projectId, gameVersion, versionId);
    await installDatapack(gameDir, world, file, (done, total, stats) => task.progress(t('Pobieranie'), done, total, stats));
    task.finish(true, t('Zainstalowano {0} w świecie „{1}”.', file.title, world));
    return file.title;
  } catch (err) {
    task.finish(false, (err as Error).message);
    throw err;
  }
});

// ---------- profile snapshots (mods and config before a modpack update) ----------

/** A profile's snapshots live in the launcher's data folder, not in its game folder. */
function snapshotsDirOf(profile: Profile): string {
  if (!/^[\w-]+$/.test(profile.id)) throw new Error(t('Nieprawidłowy profil.'));
  return path.join(paths.root, 'snapshots', profile.id);
}
/** Profiles with a snapshot being taken or restored: the game, an update or another snapshot waits for it. */
const snapshotBusy = new Set<string>();
/** Also while it is another profile's that plays in the same folder: the files are the same ones. */
const snapshotRuns = (profile: Profile) => [profile, ...sharingFolder(profile, store.profiles)].some((p) => snapshotBusy.has(p.id));
async function withSnapshotLock<T>(profile: Profile, work: () => Promise<T>): Promise<T> {
  if (snapshotRuns(profile)) throw new Error(t('Poczekaj, aż skończy się zapisywanie lub przywracanie migawki.'));
  snapshotBusy.add(profile.id);
  try {
    return await work();
  } finally {
    snapshotBusy.delete(profile.id);
  }
}

handle('snapshots:list', (profileId: string) => listSnapshots(snapshotsDirOf(profileById(profileId))));
handle('snapshots:create', async (profileId: string) => {
  const profile = profileById(profileId);
  if (profileBusy(profile.id)) throw new Error(t('Zamknij grę przed zrobieniem migawki.'));
  return withSnapshotLock(profile, () => createSnapshot({ dir: snapshotsDirOf(profile), gameDir: profileGameDir(profile), profile, reason: 'manual' }));
});
handle('snapshots:restore', async (profileId: string, id: string) => {
  const profile = profileById(profileId);
  if (profileBusy(profile.id)) throw new Error(t('Zamknij grę przed przywróceniem migawki.'));
  // a settings save meanwhile would replace this profile object and lose the restored version and loader
  updating.add(profile.id);
  try {
    const info = await withSnapshotLock(profile, async () => {
      // a launcher closed halfway finishes it at its next start
      await markReplacing(snapshotsDirOf(profile), id);
      return restoreSnapshot(snapshotsDirOf(profile), id, profileGameDir(profile));
    });
    applySnapshot(profile, info);
    await persist();
    return info;
  } finally {
    await stopReplacing(profile.id);
    doneUpdating(profile.id);
  }
});
handle('snapshots:delete', (profileId: string, id: string) => deleteSnapshot(snapshotsDirOf(profileById(profileId)), id));

// ---------- profiles on the account (cloudProfiles.ts) and moving to another Minecraft version (versionMove.ts) ----------

const snapshotBefore = (profile: Profile, label: string) =>
  withSnapshotLock(profile, () => createSnapshot({ dir: snapshotsDirOf(profile), gameDir: profileGameDir(profile), profile, reason: 'manual', label }));
/** Puts a snapshot's mods, config and pack fields back (after a replacement that failed halfway). */
async function restoreBefore(profile: Profile, id: string) {
  applySnapshot(profile, await withSnapshotLock(profile, () => restoreSnapshot(snapshotsDirOf(profile), id, profileGameDir(profile))));
}
/** The profile's files are whole again: nothing to put back at the next start. */
async function stopReplacing(id: string) {
  const profile = store.profiles.find((p) => p.id === id);
  if (profile) await clearReplacing(snapshotsDirOf(profile)).catch((err) => console.error('migawka:', (err as Error).message));
}
/** At start: the files of a profile the launcher was replacing when it closed come back; no Play until then. */
async function putBackReplaced() {
  for (const profile of store.profiles) {
    // an id from an old list may not fit a folder name: such a profile has no snapshots
    const dir = await Promise.resolve(profile).then(snapshotsDirOf).catch(() => undefined);
    if (!dir || !(await wasReplacing(dir))) continue;
    updating.add(profile.id);
    putBack.push(finishReplacing(dir, (id) => restoreBefore(profile, id)).then(async (ok) => {
      if (ok) await persist().catch((err) => console.error('zapis:', (err as Error).message));
      return { name: profile.name, ok };
    }).finally(() => doneUpdating(profile.id)));
  }
}
/**
 * For work that replaces a profile's files: from its snapshot until the hold is let go the profile is marked,
 * so when the launcher is closed halfway the old files come back at the next start (putBackReplaced).
 */
const replacing = {
  snapshot: async (profile: Profile, label: string) => {
    const snapshot = await snapshotBefore(profile, label);
    await markReplacing(snapshotsDirOf(profile), snapshot.id);
    return snapshot;
  },
  hold: (profileId: string, on: boolean) => void (on ? updating.add(profileId) : stopReplacing(profileId).finally(() => doneUpdating(profileId))),
};
const cloudProfiles = registerCloudProfiles({
  handle, profiles: () => store.profiles, gameDir: profileGameDir, running: profileBusy, persist,
  startTask: (title) => startTask(title), session: shareSession, signedIn: () => !!socialToken(),
  pack: (profile, out, parts, onStage) => packProfile(profile, out, parts, onStage, profile.cloudSkip, true),
  ...replacing, restore: restoreBefore, defaults: newMemory,
  add: (profile) => {
    store.profiles.push(profile);
    store.settings.selectedProfileId = profile.id;
  },
  making: (on) => void (on ? making++ : doneMaking()),
  linksFile: path.join(paths.root, 'cloud-profiles.json'), tempDir: path.join(app.getPath('temp'), 'slashclient-cloud'),
});
registerVersionMove({
  handle, profiles: () => store.profiles, gameDir: profileGameDir, running: profileBusy, persist,
  ...replacing, startTask: (title) => startTask(title), resolveVersion: resolveVersionId,
  loaderSupports: async (loader, gameVersion) => loader === 'vanilla' || (await loaderVersions(loader, gameVersion).catch(() => [])).length > 0,
  source: { ...modrinthSource, curseforge: (...args) => (curseforge(), curseForgeMoveCheck(...args)) },
  backupWorlds: async (gameDir, onProgress) => {
    const worlds = await listWorlds(gameDir);
    for (const [i, world] of worlds.entries()) {
      onProgress(i, worlds.length);
      await backupWorld(gameDir, world.folder);
    }
    return worlds.length;
  },
  installMod: async (gameDir, projectId, gameVersion, loader) => {
    const cf = projectId.startsWith('cf:');
    if (cf) curseforge();
    const res = cf
      ? await installCurseForgeProject(gameDir, projectId.slice(3), 'mod', gameVersion, loader, undefined, undefined, 'dependency')
      : { ...await installProject(gameDir, projectId, 'mod', gameVersion, loader), manual: [] };
    // one that could not come, or that its author keeps on CurseForge's site: the move lists it as not installed
    const lacking = [...res.missing, ...res.manual.map((m) => m.title)];
    if (lacking.length) throw new Error(lacking.join(', '));
    return res.installed;
  },
});

/** True for files inside one of the profiles' game folders. */
function isInsideInstances(file: string): boolean {
  const full = path.resolve(file);
  // the icon library is shown next to the profiles' own pictures
  if (full.startsWith(path.resolve(LIBRARY) + path.sep)) return true;
  return store.profiles.some((p) => full.startsWith(path.resolve(profileGameDir(p)) + path.sep));
}

// ---------- play time and "back to the game" ----------

/** Adds the session to the profile's play time and remembers where the player ended up. */
async function recordSession(profile: Profile, startedAt: number, server: { address: string; at: number } | undefined) {
  const live = store.profiles.find((p) => p.id === profile.id);
  if (!live) return;
  const now = Date.now();
  live.playTimeMs = (live.playTimeMs ?? 0) + (now - startedAt);
  live.lastPlayedAt = now;
  const gameDir = profileGameDir(live);
  const played = await worldPlayedSince(gameDir, startedAt);
  const world = played && { ...played, name: (await listWorlds(gameDir)).find((w) => w.folder === played.folder)?.name ?? played.folder };
  live.lastTarget = lastTarget(server, world) ?? live.lastTarget;
  await persist();
}

// ---------- skins and news ----------

/**
 * The skin each account was last shown with, for five minutes: opening Accounts again (or switching back
 * to an account) asks Mojang, the skin and the cape (and OptiFine) only once. A change made here (a new
 * skin, a cape, a preset) forgets them all; the default skin (maybe only an error) is never kept.
 */
const skinCache = new Map<string, { at: number; data: Awaited<ReturnType<typeof skinFor>> }>();
const SKIN_CACHE_MS = 5 * 60_000;
/** Mojang's profile answer lags a change by about a minute: what is read in that time is not kept. */
let skinChangedAt = 0;
const forgetSkins = () => {
  skinCache.clear();
  skinChangedAt = Date.now();
};
/** An account's skin; an offline one wears the skin set for SlashClient players, when there is one. */
async function accountSkin(account: Parameters<typeof skinFor>[0]) {
  const uploaded = account.type === 'msa' ? undefined : offlineSkinOf(await offlineSkinList(), account.name);
  return skinFor(account, uploaded && { url: offlineSkinUrl(uploaded.hash), slim: uploaded.slim });
}
async function cachedSkin(account: Parameters<typeof skinFor>[0]) {
  const uploaded = account.type === 'msa' ? undefined : offlineSkinOf(await offlineSkinList(), account.name);
  const key = `${account.id}|${account.type}|${account.uuid}|${account.name}|${uploaded?.hash ?? ''}|${uploaded?.slim ?? ''}`;
  const kept = skinCache.get(key);
  if (kept && Date.now() - kept.at < SKIN_CACHE_MS) return kept.data;
  const data = await skinFor(account, uploaded && { url: offlineSkinUrl(uploaded.hash), slim: uploaded.slim });
  if (!data.isDefault && Date.now() - skinChangedAt > 2 * 60_000) skinCache.set(key, { at: Date.now(), data });
  return data;
}
handle('skin:get', (accountId: string) => {
  const account = store.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error('Nie znaleziono konta.');
  return cachedSkin(account);
});
handle('skin:save', async (accountId: string) => {
  const account = store.accounts.find((a) => a.id === accountId);
  if (!account) return;
  const { dataUrl } = await accountSkin(account);
  const { canceled, filePath } = await dialog.showSaveDialog(win!, { defaultPath: `${account.name}.png`, filters: [{ name: 'PNG', extensions: ['png'] }] });
  if (!canceled && filePath) await fsp.writeFile(filePath, Buffer.from(dataUrl.split(',')[1], 'base64'));
});
/** "Install" pressed while a game runs: the launcher quits to install, so it waits for the last game to close. */
let installAfterGames = false;
// a profile whose files are being replaced (modpack update, cloud download, snapshot) would be left half done
const gamesBusy = () => games.size > 0 || launching.size > 0 || updating.size > 0 || making > 0;
/**
 * The waiting update, a moment after the last game: what follows the game (settings, the session) is
 * written first. A game started again in that moment keeps the update waiting for it instead of the
 * launcher quitting under it.
 */
function installAfterLastGame() {
  if (!installAfterGames || gamesBusy()) return;
  setTimeout(() => {
    if (!installAfterGames || gamesBusy()) return;
    installAfterGames = false;
    try {
      installUpdate();
    } catch (err) {
      console.error('aktualizacja:', (err as Error).message);
    }
  }, 5_000);
}
handle('update:install', () => {
  if (gamesBusy()) {
    installAfterGames = true;
    return 'after-game';
  }
  installUpdate();
  return 'now';
});
handle('update:status', () => updateStatus());
handle('update:check', () => checkForUpdates());
// macOS: the new version from the website (Apple Silicon or Intel, like this build)
handle('update:retry', () => retryMacUpdate());
handle('update:moveToApplications', () => moveToApplications());
// Linux: the AppImage installed into ~/Applications with a menu entry, then started from there (linuxInstall.ts)
handle('linux:installState', () => (process.platform === 'linux' && app.isPackaged ? linuxInstallState(process.env.APPIMAGE, linuxPlaces()) : undefined));
handle('linux:install', async () => {
  const appImage = process.env.APPIMAGE;
  if (process.platform !== 'linux' || !appImage) return false;
  const icons = process.env.APPDIR ? path.join(process.env.APPDIR, 'usr', 'share', 'icons', 'hicolor') : undefined;
  const target = await installLinux(appImage, linuxPlaces(), icons, t('SlashClient – launcher Minecrafta'));
  // the desktop shortcut asked for in the first-run wizard, pointing at the AppImage's new place
  if (store.settings.linuxDesktopShortcut) await desktopShortcut(target).catch((err) => console.error('skrót na pulpicie:', (err as Error).message));
  // started anew from there once this one is gone (its single-instance lock released); Electron's own
  // relaunch runs its helper through the AppImage, which does not come back up
  spawn('/bin/sh', ['-c', 'sleep 1; exec "$0"', target], { detached: true, stdio: 'ignore' }).unref();
  app.exit(0);
  return true;
});
// a shortcut on the desktop (the Raspberry Pi's "Add to Desktop" makes a broken one for a user's own programs)
handle('linux:desktopShortcut', async () => {
  const appImage = process.env.APPIMAGE;
  if (process.platform !== 'linux' || !appImage) return false;
  await desktopShortcut(appImage);
  return true;
});
async function desktopShortcut(appImage: string) {
  const file = await addDesktopShortcut(appImage, await desktopDir(), t('SlashClient – launcher Minecrafta'));
  // GNOME's desktop icons start only shortcuts marked trusted; elsewhere there is no gio, or it does not matter
  spawn('gio', ['set', file, 'metadata::trusted', 'true'], { stdio: 'ignore' }).on('error', () => {});
}
handle('update:download', () => shell.openExternal(`${store.settings.socialUrl}/pobierz/${process.arch === 'arm64' ? 'mac' : 'mac-intel'}`));
handle('app:version', () => app.getVersion());
// run from the code (development, a test launcher) or a beta: the page shows the logo with that tag
handle('app:tag', () => LAUNCHER_TAG);
/** A Microsoft account with a valid Minecraft token, at least `marginMs` left (refreshed and saved if needed). */
async function freshMsa(accountId: string, marginMs = 0): Promise<MicrosoftAccount> {
  const account = store.accounts.find((a) => a.id === accountId);
  if (account?.type !== 'msa') throw new Error(t('Skin i pelerynę można zmienić tylko na koncie Microsoft.'));
  const fresh = await ensureFreshAccount(account, store.settings.msClientId.trim(), marginMs);
  if (fresh !== account) {
    // only over the account it was refreshed from: a sign-in again in the meantime (or another
    // caller of the same renewal, already saved) is not replaced by this result
    let changed = false;
    store.accounts = store.accounts.map((a) => {
      if (a.id !== fresh.id || a.type !== 'msa' || a.refreshToken !== account.refreshToken) return a;
      changed = true;
      return fresh;
    });
    if (changed) await saveStore(store);
    const now = store.accounts.find((a) => a.id === fresh.id);
    if (!changed && now?.type === 'msa') return now;
  }
  return fresh;
}

/**
 * The account for a game that starts (or switches to it): renewed early, but when that fails and its token still
 * has a while left, the game starts with it instead of showing the outage (the game renews it later itself).
 */
async function launchMsa(accountId: string): Promise<MicrosoftAccount> {
  try {
    return await freshMsa(accountId, LAUNCH_RENEW_MS);
  } catch (err) {
    const now = store.accounts.find((a) => a.id === accountId);
    if (now?.type !== 'msa' || needsRefresh(now.expiresAt, Date.now(), LAUNCH_MIN_MS)) throw err;
    console.error('odświeżenie sesji przed grą nie wyszło, gra z dotychczasową:', (err as Error).message);
    return now;
  }
}

/** The skin file the player picked, kept here until they confirm (the page only gets a preview). */
let pendingSkin: Buffer | undefined;
/** The picked file's name, for the library entry the skin gets once it is set. */
let pendingSkinName: string | undefined;

/** Puts a skin that was just set into the library (once); a full library folder never fails the change. */
function rememberSet(png: Buffer, name: string, slim: boolean) {
  rememberSkin(png, { name, variant: slim ? 'slim' : 'classic' }).catch(() => {});
}

handle('skin:capes', async (accountId: string) => ownedCapes((await freshMsa(accountId)).accessToken));
handle('skin:pickFile', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
    title: t('Wybierz skin'), filters: [{ name: 'PNG', extensions: ['png'] }], properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return undefined;
  const png = await fsp.readFile(filePaths[0]);
  const preview = readSkinFile(png);
  pendingSkin = png;
  pendingSkinName = path.basename(filePaths[0], path.extname(filePaths[0]));
  return preview;
});
/** A PNG dropped on the preview: checked like a picked file, with the arm model guessed from it. */
handle('skin:dropFile', async (file: string) => {
  if (typeof file !== 'string' || !/\.png$/i.test(file)) throw new Error(t('Skin musi być plikiem PNG.'));
  if ((await fsp.stat(file)).size > 1024 * 1024) throw new Error(t('Ten plik jest za duży jak na skin.'));
  const png = await fsp.readFile(file);
  const preview = readSkinFile(png);
  const image = nativeImage.createFromBuffer(png);
  const { width, height } = image.getSize();
  pendingSkin = png;
  pendingSkinName = path.basename(file, path.extname(file));
  return { preview, slim: looksSlim(image.toBitmap(), width, height) };
});
/** A skin made in the editor: checked like a picked file, then waits for "Save skin". */
handle('skin:setPending', (dataUrl: string) => {
  const png = Buffer.from(dataUrl.split(',')[1] ?? '', 'base64');
  const preview = readSkinFile(png);
  pendingSkin = png;
  pendingSkinName = undefined;
  return preview;
});
handle('skin:upload', async (accountId: string, variant: 'classic' | 'slim') => {
  if (!pendingSkin) throw new Error(t('Najpierw wybierz plik skina.'));
  forgetSkins();
  const account = await freshMsa(accountId);
  // the page may drop it, or pick another, while this one uploads
  const png = pendingSkin;
  const name = pendingSkinName ?? account.name;
  await uploadSkin(account.accessToken, png, variant).finally(forgetSkins);
  rememberSet(png, name, variant === 'slim');
  if (pendingSkin === png) pendingSkin = undefined;
});
handle('skin:reset', async (accountId: string) => resetSkin((await freshMsa(accountId)).accessToken).finally(forgetSkins));
handle('skin:setCape', async (accountId: string, capeId: string | null) => setCape((await freshMsa(accountId)).accessToken, capeId).finally(forgetSkins));

// ---------- the skin of an offline account for SlashClient players (server's offlineSkins) ----------

/**
 * The skins this SlashClient account set for offline nicks, read once a minute at most and again after
 * a change. Signed out, or an older server without them: none, and offline accounts look as before.
 */
let offlineSkinsKept: { user: string; at: number; list: OfflineSkin[] } | undefined;
async function offlineSkinList(fresh = false): Promise<OfflineSkin[]> {
  const user = social.state().user?.id;
  if (!user) return [];
  if (!fresh && offlineSkinsKept?.user === user && Date.now() - offlineSkinsKept.at < 60_000) return offlineSkinsKept.list;
  try {
    const res = await social.call<{ skins?: OfflineSkin[] }>('GET', '/v1/me/offline-skins');
    const list = Array.isArray(res.skins) ? res.skins.filter((s) => typeof s?.name === 'string' && /^[0-9a-f]{8,64}$/.test(String(s.hash))) : [];
    offlineSkinsKept = { user, at: Date.now(), list };
    return list;
  } catch {
    // an older server (404) or no connection: what was read before, else none
    return offlineSkinsKept?.user === user ? offlineSkinsKept.list : [];
  }
}
const offlineSkinUrl = (hash: string) => `${store.settings.socialUrl.replace(/\/$/, '')}/v1/skin/${hash}.png`;
function offlineAccount(accountId: string) {
  const account = store.accounts.find((a) => a.id === accountId);
  if (account?.type !== 'offline') throw new Error('Nie znaleziono konta.');
  return account;
}
function offlineSkinsChanged() {
  offlineSkinsKept = undefined;
  forgetSkins();
}
/** A change of the offline skin; the server's refusals (bad file, limit, switched off) in plain words. */
async function offlineSkinCall<T>(method: string, apiPath: string, body?: unknown): Promise<T> {
  try {
    return await social.call<T>(method, apiPath, body);
  } catch (err) {
    const plain = err instanceof SocialError ? offlineSkinError(err.code, err.httpStatus) : undefined;
    if (plain) throw new Error(plain);
    if (err instanceof SocialError) throw new Error(`social:${err.code}`);
    throw err;
  } finally {
    offlineSkinsChanged();
  }
}

/** The skin set for this offline account's nick, or null. */
handle('offlineSkin:get', async (accountId: string) => {
  const account = offlineAccount(accountId);
  return offlineSkinOf(await offlineSkinList(true), account.name) ?? null;
});
/** A library preset picked for the offline account: waits for "Save" like a picked file. */
handle('offlineSkin:fromPreset', async (id: string) => {
  const { preset, png } = await readPreset(id);
  const preview = readSkinFile(png);
  pendingSkin = png;
  pendingSkinName = preset.name;
  return { preview, variant: preset.variant };
});
/**
 * Saves the picked skin (or, with none picked, the current one with another arm model) for the
 * offline account's nick; SlashClient players on the same server see it from the next link.
 */
handle('offlineSkin:save', async (accountId: string, slim: boolean) => {
  const account = offlineAccount(accountId);
  const picked = pendingSkin;
  const name = pendingSkinName ?? account.name;
  let png = picked;
  if (!png) {
    const current = offlineSkinOf(await offlineSkinList(true), account.name);
    if (!current) throw new Error(t('Najpierw wybierz plik skina.'));
    const res = await netFetch(offlineSkinUrl(current.hash));
    if (!res.ok) throw new Error(httpMessage(res.status, offlineSkinUrl(current.hash)));
    png = Buffer.from(await res.arrayBuffer());
  }
  const saved = await offlineSkinCall<OfflineSkin>('PUT', `/v1/me/offline-skins/${encodeURIComponent(account.name)}`, offlineSkinUpload(account.name, png, slim));
  if (picked) rememberSet(picked, name, slim);
  if (pendingSkin === picked) pendingSkin = undefined;
  return saved;
});
handle('offlineSkin:remove', async (accountId: string) => {
  const account = offlineAccount(accountId);
  await offlineSkinCall('DELETE', `/v1/me/offline-skins/${encodeURIComponent(account.name)}`);
});
/** "Cancel" after picking: the picked file is forgotten. */
handle('skin:dropPending', () => {
  pendingSkin = undefined;
});

// ---------- skin library ----------

handle('skinlib:list', () => listPresets());
/** Saves the account's current skin (and the cape it wears) as a preset. */
handle('skinlib:saveCurrent', async (accountId: string, name: string, capeId?: string | null) => {
  const account = store.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error('Nie znaleziono konta.');
  const skin = await accountSkin(account);
  const png = Buffer.from(skin.dataUrl.split(',')[1], 'base64');
  return addPreset(png, { name: name || account.name, variant: skin.model === 'slim' ? 'slim' : 'classic', capeId: account.type === 'msa' ? capeId : undefined });
});
handle('skinlib:addData', (dataUrl: string, name: string, variant: 'classic' | 'slim') => {
  const png = Buffer.from(dataUrl.split(',')[1] ?? '', 'base64');
  readSkinFile(png);
  return addPreset(png, { name, variant });
});
handle('skinlib:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
    title: t('Dodaj skiny do biblioteki'), filters: [{ name: 'PNG', extensions: ['png'] }], properties: ['openFile', 'multiSelections'],
  });
  if (canceled) return [];
  const added: SkinPreset[] = [];
  for (const file of filePaths) {
    const png = await fsp.readFile(file);
    const image = nativeImage.createFromBuffer(png);
    const { width, height } = image.getSize();
    const variant = looksSlim(image.toBitmap(), width, height) ? 'slim' : 'classic';
    added.push(await addPreset(png, { name: path.basename(file, path.extname(file)), variant }));
  }
  return added;
});
handle('skinlib:update', (id: string, changes: Partial<Pick<SkinPreset, 'name' | 'variant' | 'capeId'>>) => updatePreset(id, changes));
handle('skinlib:remove', (id: string) => removePreset(id));
/** Puts a preset on the account: the skin, then its cape when the account owns it. */
handle('skinlib:apply', async (accountId: string, id: string) => {
  const { preset, png } = await readPreset(id);
  const { accessToken } = await freshMsa(accountId);
  try {
    await uploadSkin(accessToken, png, preset.variant);
    if (preset.capeId === null) await setCape(accessToken, null);
    else if (preset.capeId && (await ownedCapes(accessToken)).some((c) => c.id === preset.capeId)) await setCape(accessToken, preset.capeId);
  } finally {
    forgetSkins();
  }
});

handle('news:list', (offset: number, limit: number, filter: NewsFilter) => newsPage(offset, limit, filter));
handle('news:article', (id: string) => newsArticle(id));

handle('game:launch', (profileId: string, accountId: string, server?: string, world?: string, benchmark: boolean | 'scene' = false) => launchGame(profileId, accountId, server, world, benchmark));
/** Settings changed in games that closed without the launcher go to the shared set, before anything reads or writes it. */
const pushLeftovers = () => Promise.all(store.profiles.filter((p) => p.syncOptions && !games.has(p.id))
  .map((p) => pushLeftover(profileGameDir(p)).catch((err) => console.error('wspólne ustawienia:', (err as Error).message))));

/** Launch options only the launcher itself uses (the Java comparison in javaCompare.ts). */
interface LaunchExtras { javaVendor?: JavaVendor; quitAfterBenchmark?: boolean; onJava?: (choice: JavaChoice) => void }
async function launchGame(profileId: string, accountId: string, server?: string, world?: string, benchmark: boolean | 'scene' = false, extras: LaunchExtras = {}) {
  // a second click on Play (or the Java comparison) while the first one still installs does not start the profile twice
  if (updating.has(profileId) || sharingFolder(profileById(profileId), store.profiles).some((p) => updating.has(p.id))) throw new Error(t('Poczekaj, aż skończy się aktualizacja profilu.'));
  if (games.has(profileId) || launching.has(profileId)) throw new Error(t('Ten profil już działa.'));
  launching.add(profileId);
  try {
    await startGame(profileId, accountId, server, world, benchmark, extras);
  } finally {
    launching.delete(profileId);
    // a launch that failed while an update waited for the games
    installAfterLastGame();
  }
}
async function startGame(profileId: string, accountId: string, server: string | undefined, world: string | undefined, benchmark: boolean | 'scene', extras: LaunchExtras) {
  const profile = store.profiles.find((p) => p.id === profileId);
  if (profile && snapshotRuns(profile)) throw new Error(t('Poczekaj, aż skończy się zapisywanie lub przywracanie migawki.'));
  // a profile with its own account always plays as it
  let account = store.accounts.find((a) => a.id === (profile?.accountId && store.accounts.some((x) => x.id === profile.accountId) ? profile.accountId : accountId));
  if (!profile) throw new Error('Wybierz profil.');
  if (!account) throw new Error('Dodaj i wybierz konto.');

  store.settings.selectedProfileId = profile.id;
  store.settings.selectedAccountId = account.id;
  if (account.type === 'msa') {
    send('launch:stage', { stage: t('Odświeżanie sesji Microsoft'), done: 0, total: 1 });
    // through the same renewal as the skin panel and the running game: one request to Microsoft
    account = await launchMsa(account.id);
  }
  await persist();

  // shared game settings: the profile gets them before the game starts and gives them back afterwards
  // (the account played as may have a set of its own)
  const sharedDir = sharedDirFor(account.id, store.settings.sharedPerAccount);
  await pushLeftovers();
  // "Tryb dla słabszych komputerów": its game settings written when it was picked or changed (the player's own kept);
  // before the shared ones, which then replace the player's own put back by a preset switched off
  await applyPerfPreset(profileGameDir(profile), profile.perfPreset, profile.perfOff, isOtherArmBoard(process.platform, process.arch, boardModel())).catch((err) => console.error('tryb wydajności:', (err as Error).message));
  if (profile.syncOptions) await pullShared(profileGameDir(profile), sharedDir, writesKeyNumbers(await resolveVersionId(profile.versionId)));
  await piSodiumChecks(profileGameDir(profile), profile.perfPreset, profile.perfOff).catch((err) => console.error('Sodium na Pi:', (err as Error).message));

  // keep the tail of the output for crash analysis
  const recentLog: string[] = [];
  let lastServer: { address: string; at: number } | undefined = server ? { address: server, at: Date.now() } : undefined;
  const joins: { address: string; at: number }[] = lastServer ? [lastServer] : [];
  const startedAt = Date.now();
  const loaderName = profile.loader === 'vanilla' ? '' : ` · ${LOADER_NAMES[profile.loader]}`;
  const presence: Presence = {
    details: `Minecraft ${await resolveVersionId(profile.versionId)}${loaderName}`,
    state: server ? t('Na serwerze {0}', server) : t('W menu'),
    startTimestamp: startedAt,
    largeImageKey: 'logo',
    largeImageText: 'SlashClient',
  };
  gameAccountId = account.id;
  const hud = await prepareProfileHud(profile);
  // only a game with our HUD talks to the bridge
  if (hud.on) {
    await bridge.start();
    hud.jvmArgs.push(...bridge.jvmArgs());
    // which game the HUD is, when it tells the launcher about its window (two games share the bridge)
    hud.jvmArgs.push(`-Dslashclient.game=${profile.id}`);
    // the mod names SlashClient with its version: on F3 and to the servers (the client's brand)
    hud.jvmArgs.push(`-Dslashclient.version=${app.getVersion()}`);
    // the game window's title starts with the profile's name: two games side by side tell apart on the taskbar
    hud.jvmArgs.push(`-Dslashclient.profileName=${encodeURIComponent(profile.name)}`);
    const world = friendWorld(server);
    if (world) hud.jvmArgs.push(`-Dslashclient.lan=${server}/${world.host}/${encodeURIComponent(world.name)}`);
    // the launcher makes each new clip a WebM and trashes the AVI: the game's chat names and opens the WebM
    if (autoWebm()) hud.jvmArgs.push('-Dslashclient.clipsWebm=true');
    // an offline account's skin for SlashClient players: the player sees it on themselves too, in the
    // menu as well, where no server has named it yet (OfflineSkins in the mod)
    if (account.type === 'offline') hud.jvmArgs.push(...offlineSkinArgs(offlineSkinOf(await offlineSkinList(), account.name)));
  }
  // the benchmark runs inside SlashClient HUD: it starts by itself once the world is loaded; on the
  // test scene the mod opens (the first time makes) its own world from the menu
  if (benchmark) {
    if (!hud.on) throw new Error(t('Benchmark działa z modem SlashClient: w profilu z włączonym HUD, z loaderem i wersją gry, które mod obsługuje.'));
    hud.jvmArgs.push('-Dslashclient.benchmark=true');
    if (benchmark === 'scene') {
      hud.jvmArgs.push('-Dslashclient.benchmark.scene=true');
      world = undefined;
    }
    // runs one after another (the Java comparison): the game closes by itself after the run
    if (extras.quitAfterBenchmark) hud.jvmArgs.push('-Dslashclient.benchmark.quit=true');
    // full screen or a borderless window, for this run only (the mod switches the window, options.txt stays)
    const display = store.settings.benchDisplay;
    if (display === 'fullscreen' || display === 'borderless') hud.jvmArgs.push(`-Dslashclient.benchmark.display=${display}`);
  }
  const benchmarksBefore = benchmark ? (await readBenchmarks(profileGameDir(profile)))[0]?.at ?? 0 : 0;
  const activityVersion = `${await resolveVersionId(profile.versionId)}${loaderName}`;
  social.setActivity({ kind: server ? 'server' : 'menu', server: server || undefined, version: activityVersion, since: startedAt });
  // a game just started is the one in use
  const gameDiscord: GameDiscord = { activity: social.currentActivity(), focusedAt: Date.now(), show: true };
  // the servers' Discord looks and tab list rules, ready before the game is on one
  void statusRules.refresh();
  // opened only now: a launch stopped earlier (benchmark without the mod) leaves no empty console session
  const consoleLog = await consoleHistory.start(profile.id, startedAt).catch(() => undefined);
  // a launch that fails (no network, no Java) takes back what was set for it: friends do not see you "in the game"
  const gameLog = createLineBatcher((lines) => {
    send('game:logBatch', { profileId: profile.id, lines });
    consoleWindows.lines(profile.id, lines);
  });
  consoleWindows.started(profile.id);
  // "Otwieraj okno konsoli przy starcie gry": it comes up beside the game, without taking its keyboard
  if (store.settings.consoleWindow) consoleWindows.open(profile.id, false);
  const failed = (err: unknown): never => {
    gameLog.flush();
    consoleWindows.exited(profile.id, null, false);
    void consoleLog?.end(null, false);
    if (!games.size) social.setActivity({ kind: 'launcher' });
    throw err;
  };
  // the preset's memory (less of it leaves more to a small computer) and the Raspberry Pi's graphics driver fix
  const memoryCap = partOn(profile.perfPreset, profile.perfOff, 'memory') ? presetMemoryCap(profile.perfPreset!, systemMemoryMb()) : undefined;
  const gpu = await gpuLaunchOptions(store.settings);
  // GNOME: the game's window (26.x, SDL) on Wayland with libdecor's Cairo title bar (gnomeWindow.ts);
  // without that plugin installed, once a session, the command that adds it
  const sdlGame = !/^1\./.test(profile.versionId);
  const gnome = sdlGame ? await gnomeWindowEnv(process.env, process.platform, path.join(paths.root, 'libdecor')) : { env: {}, missing: false };
  if (gnome.missing && !gnomeHintShown) {
    gnomeHintShown = true;
    const command = await installCommand();
    // the command also on its own, for the notice's copy button
    setTimeout(() => send('launch:notice', { profileId: profile.id, message: t('Okno gry na GNOME nie ma przycisków minimalizacji i zamknięcia, bo w systemie brakuje wtyczki libdecor. Zainstaluj ją w terminalu: {0}', command), command }), 0);
  }
  const perfEnv = { ...gnome.env, ...presetEnv(profile.perfPreset ?? 'off', profile.perfOff, process.platform, !!process.env.WAYLAND_DISPLAY) };
  // and the mod's saving mode (fewer effects and other players' cosmetics)
  if (hud.jvmArgs.length && partOn(profile.perfPreset, profile.perfOff, 'saver')) hud.jvmArgs.push(`-Dslashclient.lowSpec=${profile.perfPreset}`);
  const child = await launch({
    profile: memoryCap && memoryCap < hud.profile.memoryMb ? { ...hud.profile, memoryMb: memoryCap } : hud.profile,
    account,
    onStage: (stage, done, total, stats) => send('launch:stage', { stage, done, total, ...stats }),
    onLog: (line) => {
      recentLog.push(line);
      if (recentLog.length > 3000) recentLog.shift();
      consoleLog?.line(line);
      gameLog.push(line);
      const joined = serverFromLog(line);
      if (joined) {
        lastServer = { address: joined, at: Date.now() };
        // Quick Play logs the same connect we already counted
        if (joins.at(-1)?.address !== joined || Date.now() - joins.at(-1)!.at > 30_000) joins.push(lastServer);
      }
      const now = activityFromLog(line);
      if (now) social.setActivity({ ...now, version: activityVersion, since: startedAt });
      if (now) gameDiscord.activity = { ...now, version: activityVersion, since: startedAt };
      const update = presenceFromLog(line);
      if (update && update.state !== presence.state) {
        presence.state = update.state;
        // another game, the one in use, keeps Discord (not yet listed: shows at once, as before)
        if (!games.has(profile.id) || discordGame()?.presence === presence) showPresence(presence);
      }
    },
    server,
    world,
    extraJvmArgs: hud.jvmArgs,
    extraMods: hud.mods,
    ...gpu,
    ...(Object.keys(perfEnv).length ? { extraEnv: { ...gpu.extraEnv, ...perfEnv } } : {}),
    niceness: presetNiceness(profile.perfPreset, process.platform),
    javaVendor: extras.javaVendor ?? effectiveJavaVendor(profile.javaVendor, store.settings.javaVendor),
    onNotice: (message) => send('launch:notice', { profileId: profile.id, message }),
    onJava: extras.onJava,
  }).catch(failed);
  // capes and emotes: the SlashClient account says which Minecraft player it is, while the game runs
  const linkPlayer = () => {
    // an offline account says its nick too: its skin and cosmetics show to SlashClient players on the same server
    // (an older server reads only the uuid, as before)
    const played = running.account;
    if (social.state().user && played.uuid) social.call('POST', '/v1/mc/link', mcLinkBody(played)).catch(() => {});
  };
  const running: RunningGame = { child, hasHud: hud.jvmArgs.length > 0, killRequested: false, presence, link: linkPlayer, discord: gameDiscord, account, accounts: new Set([account.id]) };
  games.set(profile.id, running);
  // for a launcher closed before the game: where its settings go
  void markPlaying(profileGameDir(profile), profile.syncOptions ? { dir: sharedDir, startedAt, pid: child.pid } : undefined);
  // a clip saved in the game becomes a WebM a few seconds later, at a low priority
  const clipsDir = path.join(profileGameDir(profile), 'clips');
  if (autoWebm()) clipConverter.watch(clipsDir, clipsSince);
  linkPlayer();
  const linkTimer = setInterval(linkPlayer, 4 * 60_000);
  refreshPresence();
  send('store', publicStore());
  if (store.settings.closeOnLaunch) win?.hide();
  child.on('exit', (code, signal) => {
    games.delete(profile.id);
    clipConverter.unwatch(clipsDir, autoWebm() ? clipsSince() : Infinity);
    // the game is gone: its LAN world too, and the ports into friends' worlds
    lan.gameEnded(profile.id);
    // (not under a game still starting: it may be about to join one of them)
    if (!games.size && !launching.size) lan.stop();
    // an update waiting for the game: installed once what follows the game (settings, the session) is written
    installAfterLastGame();
    const killRequested = running.killRequested;
    // the console goes into the history; the Play screen lists it once it is written
    consoleLog?.end(code, code !== 0 && !killRequested).then(() => send('console:saved', { profileId: profile.id })).catch(() => {});
    clearInterval(linkTimer);
    // a finished benchmark run: tell the page, which shows the result
    if (benchmark) readBenchmarks(profileGameDir(profile)).then((runs) => {
      if (runs[0] && runs[0].at > benchmarksBefore) send('benchmark:done', { profileId: profile.id, result: runs[0], before: comparableBefore(runs, 0) });
    }).catch(() => {});
    if (profile.syncOptions) pushShared(profileGameDir(profile), startedAt, sharedDir).catch(() => {});
    // profiles synced with the account go there after the game
    cloudProfiles.afterGame(profile.id).catch((err) => console.error('chmura:', (err as Error).message));
    recordSession(profile, startedAt, lastServer).catch(() => {});
    // the servers of this game count for friends' "Popularne" once the session is written
    setTimeout(() => popular.poke(), 5_000);
    const endedAt = Date.now();
    resolveVersionId(profile.versionId).then(async (versionId) => {
      await appendSession({ start: startedAt, end: endedAt, profileId: profile.id, profileName: profile.name, versionId, loader: profile.loader, servers: joins }).catch(() => {});
      updateJumpList();
      // "Podsumowanie sesji" (sessionSummary.ts): kept for the statistics, shown when the setting allows
      await finishSessionSummary({ profile, versionId, startedAt, endedAt, joins, code, byUser: killRequested, benchmark: !!benchmark });
    }).catch((err) => console.error('podsumowanie sesji:', (err as Error).message));
    // another game still running keeps Discord and friends up to date; the last one closing goes back to idle
    const other = [...games.values()].at(-1);
    refreshPresence();
    if (!other) social.setActivity({ kind: 'launcher' });
    // the last lines before the console says the game closed
    gameLog.flush();
    consoleWindows.exited(profile.id, code, killRequested);
    send('game:exit', { code, signal, byUser: killRequested, profileId: profile.id });
    if (code !== 0 && !killRequested) {
      analyzeCrash({ log: recentLog, gameDir: profileGameDir(profile), startedAt, code, signal })
        .then((analysis) => send('game:crash', { ...analysis, profileId: profile.id }))
        .catch(() => {});
    }
    send('store', publicStore());
    if (store.settings.closeOnLaunch && !games.size) win?.show();
  });
}
handle('file:reveal', (file: string) => {
  // only crash reports inside the launcher's own folders
  if (path.resolve(file).startsWith(paths.root + path.sep) || store.profiles.some((p) => path.resolve(file).startsWith(path.resolve(profileGameDir(p)) + path.sep))) shell.showItemInFolder(file);
});
// a clip dragged out of the gallery, e.g. straight into a Discord chat (only clips of a profile)
ipcMain.on('file:drag', (e, file: unknown) => {
  if (typeof file !== 'string' || !/\.(webm|avi|mp4)$/i.test(file)) return;
  const full = path.resolve(file);
  if (!store.profiles.some((p) => path.dirname(full) === path.join(path.resolve(profileGameDir(p)), 'clips'))) return;
  e.sender.startDrag({ file: full, icon: nativeImage.createFromPath(ICON).resize({ width: 48, height: 48 }) });
});
/** Stops one profile's game, or every game when no profile is given. */
handle('game:kill', (profileId?: string) => {
  for (const [id, g] of games) {
    if (profileId && id !== profileId) continue;
    g.killRequested = true;
    g.child.kill();
  }
});

// ---------- SlashClient HUD ----------

// "Porównaj w benchmarku": the test scene on the profile's Java and on another one
registerJavaCompare({
  handle, send,
  profile: (id) => store.profiles.find((p) => p.id === id),
  defaultVendor: () => store.settings.javaVendor,
  running: profileBusy,
  launch: (profileId, accountId, javaVendor, onJava) => launchGame(profileId, accountId, undefined, undefined, 'scene', { javaVendor, quitAfterBenchmark: true, onJava }),
  child: (id) => games.get(id)?.child,
  kill: (id) => {
    const g = games.get(id);
    if (!g) return;
    g.killRequested = true;
    g.child.kill();
  },
});

handle('benchmark:list', (profileId: string) => {
  const profile = profileById(profileId);
  return profile ? readBenchmarks(profileGameDir(profile)) : [];
});

/** The computer next to a shared result (the GPU only as a fallback for runs from older mods). */
async function deviceSpecs(): Promise<DeviceSpecs> {
  const cpus = os.cpus();
  const distro = process.platform === 'linux' ? distroName(await fsp.readFile('/etc/os-release', 'utf8').catch(() => '')) : undefined;
  const info = (await app.getGPUInfo('complete').catch(() => undefined)) as { auxAttributes?: { glRenderer?: string }; gpuDevice?: { active?: boolean; deviceString?: string }[] } | undefined;
  const active = info?.gpuDevice?.find((d) => d.active) ?? info?.gpuDevice?.[0];
  return {
    os: osName(process.platform, process.getSystemVersion(), distro),
    cpu: cpuName(cpus[0]?.model),
    threads: cpus.length,
    ramGb: Math.round(os.totalmem() / 1024 ** 3),
    gpu: gpuName(active?.deviceString) ?? gpuName(info?.auxAttributes?.glRenderer),
  };
}

/**
 * "Udostępnij" on a run: a link on the SlashClient server (/benchmark/<id>) in the clipboard. A server
 * without such links (older, or with them switched off) gets nothing: the run is copied as text instead.
 */
handle('benchmark:share', async (run: BenchmarkResult): Promise<{ url?: string; text?: string }> => {
  const specs = await deviceSpecs().catch(() => undefined);
  const base = store.settings.socialUrl.replace(/\/$/, '');
  const endpoint = `${base}/v1/benchmarks`;
  const res = await netFetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(benchSharePayload(run, specs)) });
  if (res.status === 404 || res.status === 503) {
    const text = benchShareText(run, specs);
    clipboard.writeText(text);
    return { text };
  }
  if (!res.ok) throw new Error(httpMessage(res.status, endpoint));
  const body = (await res.json()) as { url?: string };
  if (!body.url) throw new Error(httpMessage(res.status, endpoint));
  clipboard.writeText(base + body.url);
  return { url: base + body.url };
});

/** HUD settings of a profile as a share code in the clipboard, and back. */
handle('hud:copyCode', async (profileId: string) => {
  const profile = profileById(profileId);
  if (!profile) throw new Error(t('Nie znaleziono profilu.'));
  clipboard.writeText(await exportHud(profileGameDir(profile)));
  return true;
});
handle('hud:pasteCode', async (profileId: string) => {
  const profile = profileById(profileId);
  if (!profile) throw new Error(t('Nie znaleziono profilu.'));
  // a running game writes its own settings over them
  if (profileBusy(profileId)) throw new Error(t('Najpierw zamknij grę tego profilu.'));
  await importHud(profileGameDir(profile), await clipboard.readText());
  return true;
});

/**
 * How a profile is started with SlashClient HUD, the way Feather does it: Fabric and Quilt profiles get the
 * HUD (and Fabric API, if they lack it) injected, NeoForge and Forge ones their own build (`mods`); vanilla profiles are started through a hidden
 * Fabric Loader that loads only our jars (its mods folder points at an empty one), so the profile
 * stays vanilla for the player and nothing lands in mods/.
 */
async function prepareProfileHud(profile: Profile): Promise<{ profile: Profile; on: boolean; jvmArgs: string[]; mods: string[] }> {
  const gameVersion = await resolveVersionId(profile.versionId);
  const hidden = profile.loader === 'vanilla' && (profile.hud ?? true) && hudSupported.fabric.includes(gameVersion);
  const loader = hidden ? 'fabric' : profile.loader;
  // an old Quilt, NeoForge or Forge refuses the HUD: the version it will really start with (offline, the newest known here may be old)
  const loaderVersion = loader === 'quilt' || loader === 'neoforge' || loader === 'forge' ? await pickLoaderVersion(loader, gameVersion, profile.loaderVersion) : profile.loaderVersion;
  const cacheDir = path.join(paths.root, 'hud');
  const jars = await prepareHud(HUD_DIR, profileGameDir(profile), {
    enabled: profile.hud ?? true, loader, loaderVersion, gameVersion, cacheDir, socialUrl: store.settings.socialUrl, seasonal: seasonAllowed,
    // the hidden Fabric has no mods of its own: Fabric API always comes from us
    ignoreProfileMods: hidden,
  }, () => send('launch:stage', { stage: t('Pobieranie Fabric API dla moda SlashClient'), done: 0, total: 1 }));
  const on = jars.length > 0;
  if (!hidden || !on) return { profile, on, jvmArgs: addModsArgs(jars, loader), mods: loader === 'neoforge' || loader === 'forge' ? jars : [] };
  const noMods = path.join(cacheDir, 'no-mods');
  await fsp.mkdir(noMods, { recursive: true });
  return {
    profile: { ...profile, loader: 'fabric', loaderVersion: '' },
    on,
    mods: [],
    jvmArgs: [...addModsArgs(jars), `-Dfabric.modsFolder=${noMods}`],
  };
}

// ---------- friends, statuses and messages ----------
// The SlashClient account is separate from the game accounts: signing in or out here
// never touches the Minecraft accounts or which one is selected.

/** The SlashClient session; one the system keychain cannot open (locked, or a config restored from another install) shows as signed out, the player signs in again. */
function socialToken(): string | undefined {
  try {
    return store.settings.socialToken ? secrets.decrypt(store.settings.socialToken) : undefined;
  } catch {
    return undefined;
  }
}

const social = new SocialClient({
  url: () => store.settings.socialUrl,
  token: () => socialToken(),
  saveToken: async (token) => {
    store.settings.socialToken = token ? secrets.encrypt(token) : undefined;
    await persist();
  },
  status: () => store.settings.socialStatus,
  emit: (raw) => {
    // a friend's message waits for their devices' keys (fetched once, kept a while) so it can be checked; the events keep their order
    const direct = (raw.type === 'message' || raw.type === 'message-edit' || raw.type === 'message-delete') && raw.message ? (raw.message as ChatMessage) : undefined;
    const grouped = typeof raw.type === 'string' && raw.type.startsWith('group-message') && raw.message ? (raw.message as GroupChatMessage) : undefined;
    socialEvents = socialEvents.then(() => (direct ? knowSenders([direct]) : grouped ? knowGroupSenders(grouped.group, [grouped]) : undefined)).then(() => socialEvent(raw)).catch((err) => console.error('zdarzenie:', (err as Error).message));
  },
  onReady: () => {
    // another account than before: nothing of the old one's keys stays in memory
    if (social.state().user?.id !== chatKeysUser) historyKeys.reset();
    chatKeysUser = social.state().user?.id;
    void registerChatKey();
    popularReady();
    lan.resend();
    // connected again (the server restarted, or the network was away): the running games say who plays, right away
    for (const g of games.values()) g.link();
  },
});

/**
 * "Popularne wśród znajomych" (friendsPopular.ts): the recognised projects of the profiles and the
 * servers of the last 30 days go to the server when they change, at most every few minutes.
 */
const popular = new PopularReporter({
  signedIn: () => !!social.state().user,
  collect: async () => {
    const profiles = await Promise.all(store.profiles.map(async (p) => ({
      loader: p.loader,
      gameVersion: await resolveVersionId(p.versionId).catch(() => p.versionId),
      items: await listInstalled(profileGameDir(p)).catch(() => []),
    })));
    const last = store.profiles.flatMap((p) => (p.lastTarget?.kind === 'server' && p.lastPlayedAt ? [{ address: p.lastTarget.address, at: p.lastPlayedAt }] : []));
    return { content: contentOf(profiles), servers: recentServers(await readSessions().catch(() => []), Date.now(), last) };
  },
  send: (report) => social.call('POST', '/v1/me/popular', report),
});
let popularUser: string | undefined;
/** Signed in (again): a new account sends its own list even when it is the same as the last one. */
function popularReady() {
  const id = social.state().user?.id;
  if (id !== popularUser) popular.reset();
  popularUser = id;
  popular.poke();
}
// installs, removals and new profiles are picked up within minutes; nothing goes when nothing changed
setInterval(() => popular.poke(), 10 * 60_000).unref?.();
/** The projects a friends' section shows, as search hits (titles and icons from the sites). */
handle('content:popularProjects', async (source: Source, ids: string[]) => {
  if (!Array.isArray(ids)) return [];
  const list = ids.filter((id) => typeof id === 'string');
  if (source !== 'curseforge') return projectsByIds(list);
  curseforge();
  return curseForgeProjects(list).catch((err) => {
    if (err instanceof CurseForgeUnavailable) return [];
    throw err;
  });
});

/** GIFs and stickers in the chat: their files through the server or from the CDN, as the server says (gifMedia.ts). */
const gifMedia = createGifMedia({
  config: () => social.call<{ proxy?: boolean }>('GET', '/v1/gifs', undefined, false),
  serverUrl: () => store.settings.socialUrl,
  fetch: (url) => net.fetch(url),
});

/** Friends joining worlds opened to LAN, through the server's relay. */
const lan = new LanTunnels({
  url: () => store.settings.socialUrl,
  token: () => socialToken(),
  send: (message) => social.send(message),
  // the game says why it did not get in (its own screen only says the connection was lost)
  failed: (reason) => bridge.push({ type: 'lan-failed', reason }),
});

/** The account of the last game started (it can change from the game's menu); older games' sessions follow it. */
let gameAccountId: string | undefined;
/** When a game last asked for its session to be renewed at once (a server refused it), by account. */
const lastForcedRenew = new Map<string, number>();
/** The last renewal asked for: the game's timer and its join may ask at the same moment, they go one after another (the second finds the fresh token). */
let renewing: Promise<unknown> | undefined;

/** Accounts the running games play as (bridge `/session` answers only for these). */
const playingAccounts = () => new Set([...games.values()].flatMap((g) => [...g.accounts]));

/**
 * Asks the player in the launcher whether the game may switch to this account: any mod in the game can
 * reach the bridge, so a token of the launcher's other accounts goes only with the player's yes. No answer
 * in 25 seconds counts as no (the game gives up waiting at 30).
 */
/** The game's account questions waiting for the player's answer in the launcher's window, by their id. */
const accountQuestions = new Map<string, (yes: boolean) => void>();
/** How long the question waits: the HUD gives up after 30 s and the session still has to be fetched. */
const ACCOUNT_QUESTION_MS = 25_000;

async function confirmAccountSwitch(name: string, type: string): Promise<boolean> {
  // on macOS the launcher may run with its window closed: it opens again instead of a silent no
  focusWindow();
  const asked = win;
  if (!asked) return false;
  // a full-screen game keeps Windows from giving the launcher focus: it comes on top and blinks in the taskbar
  asked.moveTop();
  asked.flashFrame(true);
  const id = randomBytes(8).toString('hex');
  const started = Date.now();
  const ask = () => send('account:ask', { id, name, type, seconds: Math.max(1, Math.round((ACCOUNT_QUESTION_MS - (Date.now() - started)) / 1000)) });
  const yes = await new Promise<boolean>((resolve) => {
    // closed as "Anuluj" after this, so a late click cannot hand over the account after the game stopped waiting
    const timer = setTimeout(() => answer(false), ACCOUNT_QUESTION_MS);
    // a page that was still loading (a window just opened again) or loads again asks once it is there
    const onLoad = () => ask();
    const onClosed = () => answer(false);
    asked.webContents.on('did-finish-load', onLoad);
    asked.once('closed', onClosed);
    const answer = (value: boolean) => {
      clearTimeout(timer);
      accountQuestions.delete(id);
      if (!asked.isDestroyed()) {
        asked.webContents.off('did-finish-load', onLoad);
        asked.off('closed', onClosed);
        asked.flashFrame(false);
      }
      send('account:askClose', id);
      resolve(value);
    };
    accountQuestions.set(id, answer);
    if (!asked.webContents.isLoading()) ask();
  });
  return yes;
}
handle('account:answer', (id: string, yes: boolean) => { accountQuestions.get(String(id))?.(yes === true); });

/** The running game's session with a token that lasts (bridge `/session`); offline accounts need nothing. */
async function gameSession(force: boolean, uuid?: string) {
  const account = gameSessionAccount(store.accounts, uuid, gameAccountId, playingAccounts());
  if (!account) return undefined;
  if (account.type !== 'msa') return { type: 'offline' as const };
  const now = Date.now();
  // per account: one game's refused session does not hold back another game's on another account
  const margin = gameSessionMargin(force, lastForcedRenew.get(account.id), now);
  if (margin === Infinity) lastForcedRenew.set(account.id, now);
  const run = (renewing ?? Promise.resolve()).catch(() => undefined).then(() => freshMsa(account.id, margin));
  renewing = run;
  const fresh = await run;
  return { type: 'msa' as const, name: fresh.name, uuid: fresh.uuid, accessToken: fresh.accessToken, xuid: fresh.xuid, expiresAt: fresh.expiresAt };
}

/** Social events go out one after another (a message may wait for its sender's keys). */
let socialEvents: Promise<void> = Promise.resolve();
function socialEvent(raw: Record<string, unknown>) {
  let event = raw;
  // the page and the game get messages already decrypted; a launcher's new key drops the cached ones
  // an edited message comes as a new one would; a deleted one has no text left to open (server 0.9.23+)
  if ((event.type === 'message' || event.type === 'message-edit' || event.type === 'message-delete') && event.message) event = { ...event, message: openMessage(event.message as ChatMessage) };
  if (event.type === 'keys' && typeof event.user === 'string') chatKeys.delete(event.user);
  // a new device of the account, a device removed, history handed over to this launcher (chatKeys.ts)
  if (event.type === 'chat-keys' || (event.type === 'chat-wraps' && historyKeys.wants(event.device)) || (event.type === 'keys' && event.user === social.state().user?.id)) refreshChatKeys();
  // group chats: the same, with the group's members' keys (who is in it may have changed)
  if ((event.type === 'group-message' || event.type === 'group-message-edit' || event.type === 'group-message-delete') && event.message) event = { ...event, message: openGroup(event.message as GroupChatMessage) };
  if (event.type === 'groups' || event.type === 'keys') groupKeys.clear();
  send('social:event', event);
  bridge.push(event as { type: string });
  if (event.type === 'bug-reply' && Number.isInteger(event.id)) {
    notifier.show({ title: t('Zgłoszenie #{0}', String(event.id)), body: t('Masz nową odpowiedź: {0}', String(event.title ?? '')), target: { view: 'bug', id: event.id as number } });
  }
  // a friend joins the world this game opened to LAN
  if (event.type === 'lan-connect' && typeof event.id === 'string') lan.accept(event.id);
}

/** Friends and chat for SlashClient HUD in the game, without handing it the account token. */
const bridge = new GameBridge({
  call: (method, apiPath, body) => chatCall(method, apiPath, body),
  state: () => {
    const s = social.state();
    // the status set here: the game keeps its notifications quiet while "Nie przeszkadzać" (HUD 0.9.59+)
    return { signedIn: !!s.user, user: s.user, connected: s.connected, status: store.settings.socialStatus };
  },
  accounts: () => store.accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, current: a.id === gameAccountId })),
  // the game renews its own Minecraft token before it runs out (about a day), with no restart
  session: (force, uuid) => gameSession(force, uuid),
  lanHost: (port, world, game) => lan.setHost(port, world, game),
  lanJoin: (host) => lan.join(host),
  // switching accounts in the game's menu: the game gets this one account's session, nothing else, and only once the player says yes here
  useAccount: async (id, gameId) => {
    const account = store.accounts.find((a) => a.id === id);
    if (!account) throw new Error('no_account');
    // the game that asks (HUD 0.9.74+ says which), or else the last one started
    const game = (gameId && games.get(gameId)) || [...games.values()].at(-1);
    if (!game) throw new Error('no_game_account');
    if (!game.accounts.has(id) && !(await confirmAccountSwitch(account.name, account.type))) throw new Error(t('Nie potwierdzono zmiany konta w launcherze.'));
    game.accounts.add(id);
    const session = account.type === 'msa'
      ? await launchMsa(id).then((a) => ({ name: a.name, uuid: a.uuid, accessToken: a.accessToken, xuid: a.xuid, type: 'msa' }))
      : { name: account.name, uuid: account.uuid, accessToken: randomBytes(16).toString('hex'), xuid: '', type: 'offline' };
    gameAccountId = id;
    store.settings.selectedAccountId = id;
    await persist();
    // the server hears of the new player at once, not at the next launch: its emotes and cosmetics work right away
    game.account = account;
    game.link();
    // a Microsoft account the server does not know yet is refused until this sign-in proves it: said again after it
    void signInWithMinecraft().then(() => { if ([...games.values()].includes(game)) game.link(); });
    return session;
  },
  // F2 in game: only a PNG in the screenshots folder of one of the profiles
  copyImage: async (file) => {
    const png = await fsp.readFile(await screenshotFile(file));
    if (nativeImage.createFromBuffer(png).isEmpty()) throw new Error('not_an_image');
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })]);
  },
  // a screenshot sent to a friend from the game's chat: the same check, then encrypted here and sent
  sendImage: async (friendId, file) => ({ message: await sendChatImage(friendId, await screenshotFile(file)) }),
  sendGroupImage: async (groupId, file) => ({ message: await sendGroupImage(groupId, await screenshotFile(file)) }),
  // to a community's channel (not encrypted: the server keeps it as a JPEG for the members)
  sendCommunityImage: async (communityId, channelId, file) => ({ message: await sendCommunityImage(communityId, channelId, await screenshotFile(file)) }),
  communityImage: async (communityId, id) => {
    const img = nativeImage.createFromBuffer(await communityImageData(communityId, id));
    const { width, height } = img.getSize();
    const size = fitSize(width, height, GAME_SIDE);
    return (size.w < width ? img.resize({ width: size.w, height: size.h, quality: 'best' }) : img).toPNG();
  },
  // a picture from the chat for the game: PNG (the game reads only that), as sharp as it was sent
  // (the game stretches it over its window: a smaller one went blurry there)
  chatImage: async (id) => {
    const img = nativeImage.createFromBuffer(await chatImageData(id));
    const { width, height } = img.getSize();
    const size = fitSize(width, height, GAME_SIDE);
    return (size.w < width ? img.resize({ width: size.w, height: size.h, quality: 'best' }) : img).toPNG();
  },
  gifStill: (url) => gifMedia.bytes(url),
  clanLogo: (id, version) => clanLogos.get(id, version),
  communityLogo: (id, version) => communityLogos.get(id, version),
  gameStatus: (status, game) => onGameStatus(status, game),
  gameWindow: (game, w) => onGameWindow(game, w),
  // the game asks for a desktop notification while it is in the background (Settings → system notifications decide)
  notify: (title, body) => void notifier.show({ title, body }),
  // the game's "Now playing" module (id "spotify"), only while it is on: what plays on this computer and its cover
  spotifyNow: (onlySpotify) => nowPlaying.get(onlySpotify),
  spotifyCover: (id) => nowPlayingCovers.get(id),
  // the game's "Wiki SkyUp" screen: the same wiki and cache as the launcher's Wiki view
  skyupWikiIndex: () => skyupIndex(),
  skyupWikiArticle: (slug) => skyupGameArticle(slug),
  skyupWikiSearch: (query) => skyupSearch(query),
  skyupWikiPicture: (id) => wikiPictures.get(id),
  // the game's "Minecraft Wiki" screen: minecraft.wiki (or the Polish wiki), cached like the Wiki view
  mcWikiSearch: (lang, query) => mcWikiSearch(lang, query),
  mcWikiArticle: (lang, title) => mcWikiArticle(lang, title),
  mcWikiLookup: (lang, id, name) => mcWikiLookup(lang, id, name),
  mcWikiPicture: (id) => wikiPictures.get(id),
});

/** The wikis' pictures for the game as PNG (the game reads only that), at most 400 pixels wide; the last few kept. */
const wikiPictures = {
  kept: new Map<string, Promise<Buffer>>(),
  get(id: string): Promise<Buffer> {
    let png = this.kept.get(id);
    if (!png) {
      png = gamePictureBytes(id).then((data) => {
        const img = nativeImage.createFromBuffer(data);
        if (img.isEmpty()) throw new Error('unreadable');
        const { width, height } = img.getSize();
        const size = fitSize(width, height, 400);
        return (size.w < width ? img.resize({ width: size.w, height: size.h, quality: 'good' }) : img).toPNG();
      });
      png.catch(() => this.kept.delete(id));
      this.kept.set(id, png);
      while (this.kept.size > 64) this.kept.delete(this.kept.keys().next().value!);
    }
    return png;
  },
};

/** Covers for the game as small square PNGs (a browser's video frame cut to its middle square). */
const nowPlayingCovers = new CoverCache((data, size) => {
  const img = nativeImage.createFromBuffer(data);
  if (img.isEmpty()) return Buffer.alloc(0);
  const { width, height } = img.getSize();
  const side = Math.min(width, height);
  const square = width === height ? img : img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side });
  return square.resize({ width: size, height: size, quality: 'good' }).toPNG();
});
/** What plays on this computer (nowPlaying.ts): read from the system only while the game asks. */
const nowPlaying = new NowPlayingReader({ covers: nowPlayingCovers });
app.on('will-quit', () => nowPlaying.stop());

/** A PNG in the screenshots folder of one of the profiles (what the game may send or copy); its real path. */
async function screenshotFile(file: string): Promise<string> {
  const real = await fsp.realpath(file);
  const dirs = await Promise.all(store.profiles.map((p) => fsp.realpath(path.join(profileGameDir(p), 'screenshots')).catch(() => '')));
  if (!real.endsWith('.png') || !dirs.some((d) => d && path.dirname(real) === d)) throw new Error('not_a_screenshot');
  return real;
}

/**
 * The SlashClient account follows the Minecraft account: a Microsoft account signs in (or, when
 * already signed in, is linked to the account) the way Minecraft servers check players. The
 * launcher "joins" a random server id at Mojang with its Minecraft token, and the SlashClient
 * server asks Mojang whether this player did, so the token itself never leaves for our server.
 * Offline accounts can't be proven and are left out (Discord and the rest sign in then).
 */
let minecraftSignIn: Promise<unknown> = Promise.resolve();
function signInWithMinecraft(accountId?: string, quiet = true): Promise<unknown> {
  const run = minecraftSignIn.then(() => linkMinecraft(accountId ?? store.settings.selectedAccountId));
  minecraftSignIn = run.catch((err) => {
    if (quiet) console.error('Konto SlashClient przez Minecraft:', (err as Error).message);
  });
  return quiet ? minecraftSignIn : run;
}

async function linkMinecraft(accountId?: string) {
  const account = store.accounts.find((a) => a.id === accountId);
  if (account?.type !== 'msa') return;
  const mcUuid = account.uuid.replace(/-/g, '').toLowerCase();
  const hasSession = !!socialToken();
  // the page may not have asked who we are yet
  if (hasSession && !social.state().user) social.updateUser(await social.call<SocialUser>('GET', '/v1/me'));
  if (social.state().user?.minecraft?.some((m) => m.uuid === mcUuid)) return;
  const fresh = await freshMsa(account.id);
  const { serverId } = await social.call<{ serverId: string }>('POST', '/v1/auth/minecraft/start', undefined, false);
  const joined = await fetch('https://sessionserver.mojang.com/session/minecraft/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessToken: fresh.accessToken, selectedProfile: mcUuid, serverId }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!joined.ok) throw new SocialError('not_verified', joined.status);
  const res = await social.call<{ linked?: boolean; user: SocialUser; token: string }>('POST', '/v1/auth/minecraft/finish', { serverId, name: fresh.name }, !!socialToken());
  if (res.linked) social.updateUser(res.user);
  else await social.signedIn(res);
}
handle('social:loginMinecraft', () => socialCall(async () => {
  await signInWithMinecraft(undefined, false);
  return social.state();
}));

/** SocialError codes cross IPC as "social:<code>", which the page translates. */
async function socialCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof SocialError) throw new Error(`social:${err.code}`);
    throw err;
  }
}

handle('social:state', () => social.state());
handle('social:health', () => socialCall(() => social.call('GET', '/v1/health', undefined, false)));
// the admin's feature switches and banner (server 0.9.23+); an older server has none: null, everything on
handle('social:features', () => socialCall(() => social.call('GET', '/v1/features', undefined, false).catch((err) => {
  if (err instanceof SocialError && err.httpStatus === 404) return null;
  throw err;
})));
/** The page's requests; only the parts of the API that work on the player's own data. */
// joining a friend's world open to LAN from the launcher: a local port through the relay, as the game's friends list does
const lanNames = new Map<string, string>();
/** Whose world an address of ours leads to, for the game: it joins those as LAN worlds and keeps their map by the friend, not by the port. */
function friendWorld(address: string | undefined): { host: string; name: string } | undefined {
  const host = lan.hostAt(address);
  return host ? { host, name: lanNames.get(host) ?? '' } : undefined;
}
handle('lan:join', (friendId: string, name?: string) => {
  if (typeof friendId !== 'string' || !/^[\w-]{1,64}$/.test(friendId)) throw new Error('social:bad_request');
  lanNames.set(friendId, typeof name === 'string' ? name.slice(0, 64) : '');
  return lan.join(friendId);
});

handle('social:api', (method: string, apiPath: string, body?: unknown) => {
  if (!['GET', 'POST', 'DELETE'].includes(method) || !/^\/v1\/(me|friends|messages|invites|cosmetics|waypoints|parties|achievements|challenges|referrals|groups|clans|communities|wallet|shop|gifs)(\/[\w-]+)*(\?[\w=&%.-]*)?$/.test(apiPath)) throw new Error('social:bad_request');
  return socialCall(() => chatCall(method, apiPath, body));
});
/** The account as last told by the server (asked again when older than `maxAgeMs`, at most a minute by default). */
handle('social:me', (maxAgeMs?: number) => socialCall(() => social.me(typeof maxAgeMs === 'number' && maxAgeMs >= 0 ? maxAgeMs : undefined)));
/** The page saw the network come back: no waiting for the next reconnect try. */
handle('social:reconnect', () => social.reconnectNow());

/** A player's public profile as the server lets this player see it (playerProfile.ts; nicks may have dots, unlike other paths). */
handle('social:profile', (profileHandle: string) => socialCall(async () => {
  if (typeof profileHandle !== 'string' || !/^[\w.]{1,40}$/.test(profileHandle)) throw new SocialError('bad_request');
  return social.call('GET', `/v1/profiles/${encodeURIComponent(profileHandle)}`);
}));
/** A player's public profile on the site (/u/<handle>): its address, opened in the browser when asked. */
handle('social:profileUrl', async (profileHandle: string, open?: boolean) => {
  if (typeof profileHandle !== 'string' || !/^[\w.]{1,40}$/.test(profileHandle)) throw new Error('social:bad_request');
  const url = `${store.settings.socialUrl.replace(/\/$/, '')}/u/${encodeURIComponent(profileHandle)}`;
  if (open && /^https?:\/\//.test(url)) await shell.openExternal(url);
  return url;
});

/**
 * The pictures of a public profile shown in the launcher (playerProfile.ts): the face, the skin and the
 * clan's logo, only from the addresses the profile itself names, as data: addresses for the page.
 */
const PROFILE_ASSET = /^\/v1\/(?:profiles\/[\w.%-]{1,80}\/(?:head|skin)|skin\/[0-9a-f-]{32,36}|clans\/[\w-]{1,64}\/logo\.png(?:\?v=\d{1,20})?)$/;
handle('social:profileAsset', (assetPath: string) => socialCall(async () => {
  if (typeof assetPath !== 'string' || !PROFILE_ASSET.test(assetPath)) throw new SocialError('bad_request');
  return `data:image/png;base64,${(await social.download(assetPath)).toString('base64')}`;
}));

// ---------- end-to-end encrypted chat (chatCrypto.ts) ----------

/** `unverified`: it opened, but not with a key of its sender's devices (it says so in its text, not as the friend's words). */
interface ChatMessage { id?: number; from: string; to: string; text: string; invite?: unknown; encrypted?: boolean; unreadable?: boolean; unverified?: boolean; image?: unknown }

/** This launcher's key, made on first use and kept in the config (the private half encrypted). */
function chatKey(): DeviceKey {
  const saved = store.settings.chatKey;
  if (saved) {
    try {
      return { device: saved.device, publicKey: saved.publicKey, privateKey: secrets.decrypt(saved.privateKey) };
    } catch {
      // the system keychain cannot open it (locked, or a config restored from another install): it waits with the old keys,
      // which read the messages sealed for it again once the keychain opens; chatting goes on with a new key meanwhile
      store.settings.chatKeysRetired = [...(store.settings.chatKeysRetired ?? []), saved];
    }
  }
  const k = newDeviceKey();
  store.settings.chatKey = { device: k.device, publicKey: k.publicKey, privateKey: secrets.encrypt(k.privateKey) };
  void persist();
  return k;
}

/** What "Urządzenia" shows for this launcher on the player's other devices: the system and the computer's name. */
function deviceName(): string {
  const system = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
  return `${system} · ${os.hostname()}`.slice(0, 60);
}

/**
 * Publishes this launcher's public key, so friends (and our other launchers) can encrypt for it.
 * A key removed on another device ("Usuń urządzenie") is refused; the player can make a new one.
 */
async function registerChatKey() {
  const k = chatKey();
  try {
    await social.call('POST', '/v1/keys', { device: k.device, pub: k.publicKey, name: deviceName() });
    historyKeys.revoked = false;
  } catch (err) {
    if (err instanceof SocialError && err.code === 'device_revoked') historyKeys.revoked = true;
    else console.error('Klucz czatu:', (err as Error).message);
  }
  refreshChatKeys();
}

/** The keys this launcher had before (removed elsewhere): kept to read what was sealed for them. */
function retiredChatKeys(): DeviceKey[] {
  // one the system keychain cannot open now stays saved, it is just not tried
  return (store.settings.chatKeysRetired ?? []).flatMap((k) => {
    try {
      return [{ device: k.device, publicKey: k.publicKey, privateKey: secrets.decrypt(k.privateKey) }];
    } catch {
      return [];
    }
  });
}

/** History on a new device: hand-overs from the player's other launchers and the password backup (chatKeys.ts). */
let chatKeysUser: string | undefined;
const historyKeys = new ChatKeys({
  call: (method, apiPath, body) => social.call(method, apiPath, body),
  own: () => chatKey(),
  retired: retiredChatKeys,
  me: () => social.state().user?.id,
  // a player who is no longer a friend has no keys to show: what they sent is not handed over as theirs
  senders: (user) => keysOf(user).then(() => seenKeys.get(user) ?? new Set<string>(), (err) => {
    if ((err as SocialError).httpStatus === 403 || (err as SocialError).httpStatus === 404) return new Set<string>();
    throw err;
  }),
  groupSenders: async (group, from, text) => {
    await knowGroupSenders(group, [{ from, text }]);
    return groupSenderOf(group, from)?.senders;
  },
  shares: () => store.settings.chatShares ?? [],
  saveShares: (list) => {
    store.settings.chatShares = list;
    void persist();
  },
  emit: (event) => send('social:event', event),
});
let chatKeysRefresh: Promise<unknown> | undefined;
/** The devices, the backup and the handed-over wraps asked again (one at a time). */
function refreshChatKeys() {
  if (!social.state().user) return;
  const run = (chatKeysRefresh ?? Promise.resolve()).catch(() => undefined).then(() => historyKeys.refresh())
    .catch((err) => console.error('Klucze czatu:', (err as Error).message));
  chatKeysRefresh = run;
}
const chatKeysCall = <T>(fn: () => Promise<T>) => socialCall(async () => {
  try {
    return await fn();
  } catch (err) {
    // the checks of chatKeys.ts and chatBackup.ts say what is wrong in a word ("wrong_password", "too_short", …)
    if (err instanceof SocialError) throw err;
    const e = err as Error & { wait?: number };
    throw new Error(`chatkeys:${e.message}${e.wait ? `:${Math.ceil(e.wait / 1000)}` : ''}`);
  }
});
handle('chatKeys:state', () => chatKeysCall(async () => (social.state().user ? historyKeys.refresh() : historyKeys.view())));
handle('chatKeys:decide', (device: string, share: boolean, shown: string) => chatKeysCall(async () => {
  if (typeof device !== 'string' || !/^[0-9a-f]{24}$/.test(device) || typeof shown !== 'string') throw new SocialError('bad_request');
  return historyKeys.decide(device, share === true, shown);
}));
handle('chatKeys:revoke', (device: string) => chatKeysCall(async () => {
  if (typeof device !== 'string' || !/^[0-9a-f]{24}$/.test(device)) throw new SocialError('bad_request');
  return historyKeys.revoke(device);
}));
handle('chatKeys:setBackup', (password: string) => chatKeysCall(async () => {
  if (typeof password !== 'string') throw new SocialError('bad_request');
  return historyKeys.setBackup(password);
}));
handle('chatKeys:changeBackup', (current: string, next: string) => chatKeysCall(async () => {
  if (typeof current !== 'string' || typeof next !== 'string') throw new SocialError('bad_request');
  return historyKeys.changeBackupPassword(current, next);
}));
handle('chatKeys:removeBackup', () => chatKeysCall(() => historyKeys.removeBackup()));
handle('chatKeys:unlock', (password: string) => chatKeysCall(async () => {
  if (typeof password !== 'string') throw new SocialError('bad_request');
  return historyKeys.unlockBackup(password);
}));
/** This launcher's key was removed elsewhere: a new one (the old one kept for reading), asking for the history again. */
handle('chatKeys:newKey', () => chatKeysCall(async () => {
  const old = store.settings.chatKey;
  if (old) store.settings.chatKeysRetired = [...(store.settings.chatKeysRetired ?? []), old].slice(-5);
  store.settings.chatKey = undefined;
  chatKey();
  await persist();
  chatKeys.clear();
  groupKeys.clear();
  await registerChatKey();
  return historyKeys.refresh();
}));

const chatKeys = new Map<string, { at: number; keys: PublicDevice[] }>();
async function keysOf(userId: string): Promise<PublicDevice[]> {
  const hit = chatKeys.get(userId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.keys;
  // `past` (servers 0.9.84+): keys of devices removed or replaced since, only for checking who sent older messages
  const { keys, past } = await social.call<{ keys: PublicDevice[]; past?: string[] }>('GET', `/v1/keys/${userId}`);
  chatKeys.set(userId, { at: Date.now(), keys });
  const seen = seenKeys.get(userId) ?? new Set<string>();
  for (const k of [...keys.map((d) => d.pub), ...(past ?? [])]) seen.add(k);
  seenKeys.set(userId, seen);
  return keys;
}
/** Every device key seen for a player in this run: a message is checked against its sender's keys (a device removed meanwhile still counts). */
const seenKeys = new Map<string, Set<string>>();
/** Players whose keys could not be fetched just now: their messages are not marked unverified for that (fetched again with the next one). */
const keysMissed = new Set<string>();
/** Fetches the senders' keys of these messages first (kept a while), so opening them can check who sent them. */
async function knowSenders(messages: { from?: unknown }[]): Promise<void> {
  const users = new Set(messages.map((m) => m.from).filter((f): f is string => typeof f === 'string' && /^[\w-]{1,64}$/.test(f)));
  // tried twice: one dropped request should not cost a friend's messages their sender
  await Promise.all([...users].map((u) => keysOf(u).catch(() => keysOf(u)).then(() => keysMissed.delete(u), () => keysMissed.add(u))));
}
/** Who a message is checked against; undefined while the sender's keys could not be fetched. */
const senderOf = (from: string) => (keysMissed.has(from) ? undefined : { from, senders: seenKeys.get(from) ?? new Set<string>() });

/**
 * The text as it goes to the server: encrypted for the friend's launchers and ours. A friend whose
 * launcher has no key yet (an older version) gets it as it is, or they could not read it.
 */
async function sealText(to: string, text: string): Promise<string> {
  const me = social.state().user?.id;
  if (!me || text.length > 2000) return text;
  const own = chatKey();
  const [theirs, mine] = await Promise.all([keysOf(to), keysOf(me)]);
  if (!theirs.length) return text;
  const devices = [...theirs, ...mine.filter((d) => d.device !== own.device), { device: own.device, pub: own.publicKey }];
  return encrypt(text, own, devices, `${me}|${to}`);
}

/** A message as the page and the game get it; one whose picture was taken down or ran out says so (0.9.36+). */
function openMessage(m: ChatMessage): ChatMessage {
  const opened = openMessageText(m);
  const gone = opened.image ? undefined : removedText((m as { imageRemoved?: RemovedImage }).imageRemoved, t);
  return gone ? { ...opened, text: gone } : opened;
}
function openMessageText(m: ChatMessage): ChatMessage {
  const ref = (field: WrapRef['field']): WrapRef | undefined => (typeof m.id === 'number' ? { kind: 'm', id: m.id, field } : undefined);
  const sender = senderOf(m.from);
  if (m.image) m = { ...m, image: openImageKey(m.image, `${m.from}|${m.to}`, ref('image'), sender) };
  if (!isEncrypted(m.text)) return m;
  const text = sender ? undefined : historyKeys.open(m.text, `${m.from}|${m.to}`, ref('text'));
  const opened = sender ? historyKeys.openVerified(m.text, `${m.from}|${m.to}`, sender.from, sender.senders, ref('text')) : text === undefined ? undefined : { text, verified: true };
  if (!opened) return { ...m, text: t('Wiadomość zaszyfrowana dla innego urządzenia.'), encrypted: true, unreadable: true };
  // opened, but with a key that is none of the sender's devices: not shown as the friend's words
  return opened.verified ? { ...m, text: opened.text, encrypted: true } : { ...m, text: t('[Nie można potwierdzić nadawcy] {0}', opened.text), encrypted: true, unverified: true };
}

/** Group chats: the members' launcher keys, kept a little (dropped when the group or someone's keys change). */
const groupKeys = new Map<string, { at: number; keys: GroupKey[] }>();
/** Groups whose server also says who the messages may come from (0.9.89+), by whether it does. */
const groupChecked = new Map<string, boolean>();
async function groupKeysOf(group: string): Promise<GroupKey[]> {
  const { keys, senders } = await social.call<{ keys: GroupKey[]; senders?: Record<string, string[]> }>('GET', `/v1/groups/${group}/keys`);
  groupKeys.set(group, { at: Date.now(), keys });
  for (const [user, pubs] of Object.entries(senders ?? {})) seenKeys.set(user, new Set([...(seenKeys.get(user) ?? []), ...pubs]));
  groupChecked.set(group, !!senders);
  return keys;
}
async function sealGroup(group: string, text: string): Promise<string> {
  const me = social.state().user?.id;
  if (!me) return text;
  const hit = groupKeys.get(group);
  return sealGroupText(text, chatKey(), hit && Date.now() - hit.at <= 60_000 ? hit.keys : await groupKeysOf(group), group, me);
}
/** Before opening these messages of a group: its senders' keys, asked for again only when one of them has a key not seen yet (a member's new device). */
async function knowGroupSenders(group: string, messages: { from: string; text?: string; image?: unknown }[]): Promise<void> {
  const known = (from: string, env: unknown) => typeof env !== 'string' || !isEncrypted(env) || !!seenKeys.get(from)?.has(senderKey(env) ?? '');
  const hit = groupKeys.get(group);
  // an older server cannot tell: not asked with every message
  if (groupChecked.get(group) === false && hit && Date.now() - hit.at <= 60_000) return;
  if (groupChecked.has(group) && messages.every((m) => known(m.from, m.text) && known(m.from, (m.image as { key?: unknown } | undefined)?.key))) return;
  // tried twice; when it cannot be asked, the messages are not marked unverified for that
  await groupKeysOf(group).catch(() => groupKeysOf(group)).catch(() => groupChecked.delete(group));
}
const groupSenderOf = (group: string, from: string) => (groupChecked.get(group) ? { from, senders: seenKeys.get(from) ?? new Set<string>() } : undefined);
/** A group message as the page and the game get it: its text and its picture's key opened, when this launcher can. */
function openGroup<T extends GroupChatMessage>(m: T): T {
  const id = (m as { id?: unknown }).id;
  const ref = (field: WrapRef['field']): WrapRef | undefined => (typeof id === 'number' ? { kind: 'g', id, field } : undefined);
  const sender = groupSenderOf(m.group, m.from);
  const opened = openGroupMessage(m, (text, aad) => {
    if (sender) return historyKeys.openVerified(text, aad, sender.from, sender.senders, ref('text'));
    const plain = historyKeys.open(text, aad, ref('text'));
    return plain === undefined ? undefined : { text: plain, verified: true };
  }, t('Wiadomość zaszyfrowana dla innego urządzenia.'), (text) => t('[Nie można potwierdzić nadawcy] {0}', text));
  const image = (m as { image?: unknown }).image;
  if (image) return { ...opened, image: openImageKey(image, groupAad(m.group, m.from), ref('image'), sender) };
  const gone = removedText((m as { imageRemoved?: RemovedImage }).imageRemoved, t);
  return gone ? { ...opened, text: gone } : opened;
}
// ---------- pictures in the chat (chatImages.ts): encrypted here, the key inside the message ----------

/** Keys of the pictures in messages this launcher could read; the page and the game get only the id. */
const imageKeys = new Map<string, ImageKey>();
const imageCache = new ImageCache();

/**
 * A message's picture with its key opened (`aad`: what the key's encryption is bound to: the two people, or the group and sender).
 * `sender`: a key that is not surely theirs leaves the picture closed.
 */
function openImageKey(image: unknown, aad: string, ref?: WrapRef, sender?: { from: string; senders: ReadonlySet<string> }): ChatImageView | undefined {
  const i = image as { id?: unknown; key?: unknown; size?: unknown };
  if (!i || typeof i.id !== 'string' || !/^[\w-]{22}$/.test(i.id)) return undefined;
  const opened = typeof i.key === 'string' && isEncrypted(i.key)
    ? (sender ? historyKeys.openVerified(i.key, aad, sender.from, sender.senders, ref) : { text: historyKeys.open(i.key, aad, ref), verified: true })
    : undefined;
  const text = opened?.verified ? opened.text : undefined;
  const key = text === undefined ? undefined : parseKey(text);
  if (!key) return { id: i.id, unreadable: true };
  imageKeys.set(i.id, key);
  return { id: i.id, w: key.w, h: key.h, size: typeof i.size === 'number' ? i.size : undefined };
}

/** A picture from a message, downloaded and decrypted (kept for a while). */
async function chatImageData(id: string): Promise<Buffer> {
  const key = imageKeys.get(id);
  if (!key) throw new SocialError('not_found');
  const kept = imageCache.get(id);
  if (kept) return kept;
  const data = openImage(await social.download(`/v1/images/${id}`), key);
  imageCache.set(id, data);
  return data;
}

/**
 * Sends a picture file to a friend: scaled to at most 1920 px and made a JPEG, encrypted with a new
 * key, uploaded; then a message carrying that key, encrypted for the friend's launchers and ours.
 * A friend whose launcher has no chat key (an older version) cannot get one: it would not be private.
 */
async function sendChatImage(to: string, file: string | Buffer): Promise<ChatMessage> {
  const me = social.state().user?.id;
  if (!me) throw new SocialError('unauthorized');
  const { jpeg, size } = await pictureFile(file);
  const own = chatKey();
  const [theirs, mine] = await Promise.all([keysOf(to), keysOf(me)]);
  if (!theirs.length) throw new SocialError('no_keys');
  const devices = [...theirs, ...mine.filter((d) => d.device !== own.device), { device: own.device, pub: own.publicKey }];
  const sealed = sealImage(jpeg, 'image/jpeg', size.w, size.h);
  const { id } = await social.upload<{ id: string }>(`/v1/images/${to}`, sealed.blob);
  // what an older launcher shows instead of the picture
  const caption = encrypt(t('[Zrzut ekranu]'), own, devices, `${me}|${to}`);
  const res = await social.call<{ message: ChatMessage }>('POST', `/v1/messages/${to}`, { text: caption, image: { id, key: encrypt(keyText(sealed.key), own, devices, `${me}|${to}`) } });
  imageCache.set(id, jpeg);
  return openMessage(res.message);
}

/** The admin's size and quality for pictures (/v1/features, server 0.9.80+), asked again after a few minutes. */
let pictureLookAt = 0;
let pictureLookNow: PictureLook = PICTURE_LOOK;
async function currentPictureLook(): Promise<PictureLook> {
  if (Date.now() - pictureLookAt < 5 * 60_000) return pictureLookNow;
  try {
    pictureLookNow = pictureLook(await social.call('GET', '/v1/features', undefined, false));
  } catch {
    // not reached: what it said last (or the defaults), and ask again with the next picture
    return pictureLookNow;
  }
  pictureLookAt = Date.now();
  return pictureLookNow;
}

/** A picture (a file, or pasted bytes) ready to send: scaled to the admin's size and made a JPEG small enough for the server. */
async function pictureFile(file: string | Buffer): Promise<{ jpeg: Buffer; size: { w: number; h: number } }> {
  let img = typeof file === 'string' ? nativeImage.createFromPath(file) : nativeImage.createFromBuffer(file);
  if (img.isEmpty()) throw new SocialError('not_an_image');
  const look = await currentPictureLook();
  const { width, height } = img.getSize();
  const size = fitSize(width, height, look.maxSide);
  if (size.w < width) img = img.resize({ width: size.w, height: size.h, quality: 'best' });
  for (const q of qualitySteps(look.quality)) {
    const jpeg = img.toJPEG(q);
    if (jpeg.length <= MAX_BYTES) return { jpeg, size };
  }
  throw new SocialError('too_large');
}

/** The same to a group (or clan) chat: the picture's key and the caption encrypted for the members' launchers. */
async function sendGroupImage(group: string, file: string | Buffer): Promise<GroupChatMessage> {
  if (!social.state().user?.id) throw new SocialError('unauthorized');
  const { jpeg, size } = await pictureFile(file);
  const sealed = sealImage(jpeg, 'image/jpeg', size.w, size.h);
  const { id } = await social.upload<{ id: string }>(`/v1/groups/${group}/images`, sealed.blob);
  // what an older launcher shows instead of the picture
  const caption = await sealGroup(group, t('[Zrzut ekranu]'));
  const key = await sealGroup(group, keyText(sealed.key));
  const res = await social.call<{ message: GroupChatMessage }>('POST', `/v1/groups/${group}/messages`, { text: caption, image: { id, key } });
  imageCache.set(id, jpeg);
  return openGroup(res.message);
}

/** "Send a picture" in the page: the player picks a file (the profile's screenshots first). */
async function pickPicture(): Promise<string | undefined> {
  const profile = store.profiles.find((p) => p.id === store.settings.selectedProfileId);
  const shots = profile ? path.join(profileGameDir(profile), 'screenshots') : undefined;
  const picked = await dialog.showOpenDialog(win!, {
    title: t('Wyślij obraz'),
    defaultPath: shots && (await fsp.stat(shots).then(() => true, () => false)) ? shots : undefined,
    filters: [{ name: t('Obrazy'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    properties: ['openFile'],
  });
  return picked.canceled ? undefined : picked.filePaths[0];
}
/** A picture pasted into the chat (its bytes from the page), or else one the player picks. */
async function pictureToSend(pasted: unknown): Promise<string | Buffer | undefined> {
  if (pasted === undefined) return pickPicture();
  if (!(pasted instanceof Uint8Array) || pasted.length > 40 * 1024 * 1024) throw new SocialError('not_an_image');
  return Buffer.from(pasted);
}
handle('social:sendImage', (friendId: string, pasted?: Uint8Array) => socialCall(async () => {
  if (typeof friendId !== 'string' || !/^[\w-]{1,64}$/.test(friendId)) throw new SocialError('bad_request');
  const file = await pictureToSend(pasted);
  return file ? { message: await sendChatImage(friendId, file) } : undefined;
}));
handle('social:sendGroupImage', (groupId: string, pasted?: Uint8Array) => socialCall(async () => {
  if (typeof groupId !== 'string' || !/^[\w-]{1,32}$/.test(groupId)) throw new SocialError('bad_request');
  const file = await pictureToSend(pasted);
  return file ? { message: await sendGroupImage(groupId, file) } : undefined;
}));
// ---------- pictures in a community's chat (server 0.9.30+): not encrypted, a plain JPEG for its members ----------

/** A picture (a file, or pasted bytes) to a community's channel: scaled and made a JPEG here, the server leaves out any metadata left. */
async function sendCommunityImage(community: string, channel: string, file: string | Buffer): Promise<unknown> {
  if (!social.state().user?.id) throw new SocialError('unauthorized');
  const { jpeg } = await pictureFile(file);
  const { id } = await social.upload<{ id: string }>(`/v1/communities/${community}/channels/${channel}/images`, jpeg);
  // the text older launchers show instead, in this player's language
  const res = await social.call<{ message: unknown }>('POST', `/v1/communities/${community}/channels/${channel}/messages`, { image: id, lang: getLang() });
  imageCache.set(`c:${id}`, jpeg);
  return res.message;
}
/** A community's picture, downloaded (kept for a while with the others). */
async function communityImageData(community: string, id: string): Promise<Buffer> {
  const kept = imageCache.get(`c:${id}`);
  if (kept) return kept;
  const data = await social.download(`/v1/communities/${community}/images/${id}`);
  imageCache.set(`c:${id}`, data);
  return data;
}
handle('social:sendCommunityImage', (communityId: string, channelId: string, pasted?: Uint8Array) => socialCall(async () => {
  if (typeof communityId !== 'string' || !/^[\w-]{1,32}$/.test(communityId) || typeof channelId !== 'string' || !/^[\w-]{1,32}$/.test(channelId)) throw new SocialError('bad_request');
  const file = await pictureToSend(pasted);
  return file ? { message: await sendCommunityImage(communityId, channelId, file) } : undefined;
}));
handle('social:communityImage', (communityId: string, id: string) => socialCall(async () => {
  if (typeof communityId !== 'string' || !/^[\w-]{1,32}$/.test(communityId) || typeof id !== 'string' || !/^[\w-]{22}$/.test(id)) throw new SocialError('bad_request');
  return `data:image/jpeg;base64,${(await communityImageData(communityId, id)).toString('base64')}`;
}));

/** Small thumbnails for the Multimedia panel (chatMedia.ts): made here from the decrypted picture, kept a while. */
const thumbs = new ThumbCache();
async function thumbOf(cacheId: string, data: () => Promise<Buffer>): Promise<string> {
  const kept = thumbs.get(cacheId);
  if (kept) return kept;
  const url = thumbnail(await data());
  if (!url) throw new SocialError('not_an_image');
  thumbs.set(cacheId, url);
  return url;
}
handle('social:imageThumb', (id: string) => socialCall(async () => {
  if (typeof id !== 'string' || !/^[\w-]{22}$/.test(id)) throw new SocialError('bad_request');
  return thumbOf(id, () => chatImageData(id));
}));
handle('social:communityImageThumb', (communityId: string, id: string) => socialCall(async () => {
  if (typeof communityId !== 'string' || !/^[\w-]{1,32}$/.test(communityId) || typeof id !== 'string' || !/^[\w-]{22}$/.test(id)) throw new SocialError('bad_request');
  return thumbOf(`c:${id}`, () => communityImageData(communityId, id));
}));

/** A picture from the chat for the page, as a data: address. */
handle('social:image', (id: string) => socialCall(async () => {
  if (typeof id !== 'string' || !/^[\w-]{22}$/.test(id)) throw new SocialError('bad_request');
  const data = await chatImageData(id);
  return `data:${imageKeys.get(id)?.type ?? 'image/jpeg'};base64,${data.toString('base64')}`;
}));

// ---------- a clan's logo (clanLogo.ts): the page makes the 64×64 PNG, this sends it and fetches logos ----------
const clanLogos = new ClanLogoCache((apiPath) => social.download(apiPath));
handle('social:setClanLogo', (png: Uint8Array) => socialCall(async () => {
  if (!(png instanceof Uint8Array) || !isLogoPng(png)) throw new SocialError('not_png');
  return social.upload('/v1/clans/mine/logo', png);
}));
/** A clan's logo for the page, as a data: address. */
handle('social:clanLogo', (id: string, version: number) => socialCall(async () => `data:image/png;base64,${(await clanLogos.get(id, version)).toString('base64')}`));
// a community's logo: the same pipeline (its admins upload it, anyone fetches it by version)
const communityLogos = new ClanLogoCache((apiPath) => social.download(apiPath), 64, '/v1/communities');
handle('social:setCommunityLogo', (id: string, png: Uint8Array) => socialCall(async () => {
  if (typeof id !== 'string' || !/^[\w-]{1,32}$/.test(id)) throw new SocialError('bad_request');
  if (!(png instanceof Uint8Array) || !isLogoPng(png)) throw new SocialError('not_png');
  return social.upload(`/v1/communities/${id}/logo`, png);
}));
handle('social:communityLogo', (id: string, version: number) => socialCall(async () => `data:image/png;base64,${(await communityLogos.get(id, version)).toString('base64')}`));
// a rank's own icon (rankIcons.ts), by its address from the server
const rankIcons = new RankIconCache((apiPath) => social.download(apiPath));
handle('social:rankIcon', (apiPath: string) => socialCall(() => rankIcons.get(apiPath)));

/** A call to the social server with the chat encrypted on the way out and decrypted on the way in. */
async function chatCall(method: string, apiPath: string, body?: unknown) {
  // a community's chat is kept on the server as it is (not end-to-end encrypted: see the server's communityStore.ts)
  if (apiPath.startsWith('/v1/communities')) return social.call(method, apiPath, body);
  // the Multimedia panel (0.9.36+): each picture's key opened as in its conversation
  if (method === 'GET' && /^\/v1\/(messages|groups)\/[\w-]+\/media(\?.*)?$/.test(apiPath)) {
    const res = await social.call<{ media?: MediaItem[] }>(method, apiPath, body);
    const inGroup = (res?.media ?? []).filter((m) => m.group);
    if (inGroup.length) await knowGroupSenders(inGroup[0].group!, inGroup);
    const media = (res?.media ?? []).map((m) => ({ ...m, image: openImageKey(m.image, m.group ? groupAad(m.group, m.from) : `${m.from}|${m.to}`, { kind: m.group ? 'g' : 'm', id: m.id, field: 'image' }, m.group ? groupSenderOf(m.group, m.from) : undefined) }));
    return { ...res, media };
  }
  // a new message, or an edited one (server 0.9.23+): the new text is sealed exactly like a new message
  const send = /^\/v1\/messages\/([\w-]+)(\/\d+\/edit)?$/.exec(apiPath);
  if (method === 'POST' && send && body && typeof (body as { text?: unknown }).text === 'string') {
    body = { ...(body as object), text: await sealText(send[1], (body as { text: string }).text) };
  }
  // the group's messages, one of them edited (sealed for the members of now) or deleted
  const group = /^\/v1\/groups\/([\w-]+)\/messages(\/\d+(\/edit)?)?(\?.*)?$/.exec(apiPath);
  if (group) {
    if (method === 'POST' && body && typeof (body as { text?: unknown }).text === 'string') {
      body = { ...(body as object), text: await sealGroup(group[1], (body as { text: string }).text) };
    }
    const res = await social.call<{ messages?: GroupChatMessage[]; message?: GroupChatMessage }>(method, apiPath, body);
    await knowGroupSenders(group[1], [...(res?.messages ?? []), ...(res?.message ? [res.message] : [])]);
    if (Array.isArray(res?.messages)) return { ...res, messages: res.messages.map(openGroup) };
    if (res?.message) return { ...res, message: openGroup(res.message) };
    return res;
  }
  const res = await social.call<Record<string, unknown>>(method, apiPath, body);
  // /v1/me and its changes (from the page or the game) answer with the whole account: kept, so the next look needs no request
  if (/^\/v1\/me(\/(providers|minecraft)\/[\w-]+)?$/.test(apiPath)) social.noteUser(res);
  // the senders' keys first, so each message can be checked against them
  if (res && Array.isArray(res.messages)) return knowSenders(res.messages as ChatMessage[]).then(() => ({ ...res, messages: (res.messages as ChatMessage[]).map(openMessage) }));
  if (res && res.message && typeof res.message === 'object') return knowSenders([res.message as ChatMessage]).then(() => ({ ...res, message: openMessage(res.message as ChatMessage) }));
  return res;
}
/** A friend's invite while the game runs: the HUD leaves where it is and joins that server. */
handle('game:join', (address: string) => {
  if (![...games.values()].some((g) => g.hasHud) || !/^[\w.-]{1,253}(:\d{1,5})?$/.test(address)) return false;
  bridge.push({ type: 'join', server: address, ...(friendWorld(address) ? { lan: friendWorld(address) } : {}) });
  return true;
});
handle('social:activity', () => social.currentActivity());
handle('social:loginDev', (name: string) => socialCall(async () => social.signedIn(await social.call('POST', '/v1/auth/dev', { name }, false))));
let browserLogin = 0;
/** While waiting for the browser: the network away for a moment, or the server restarting, does not end the sign-in (asked again). */
const stillWaiting = (err: unknown): never => {
  if (err instanceof SocialError && err.httpStatus && err.httpStatus < 500) throw err;
  return { pending: true } as never;
};
/**
 * Opens Discord, Microsoft, Google or GitHub in the browser and waits (up to 10 minutes) until the
 * player is back. `link` adds that provider to the signed-in account instead.
 */
handle('social:loginOAuth', (provider: string, link: boolean) => socialCall(async () => {
  if (!['discord', 'microsoft', 'google', 'github'].includes(provider)) throw new SocialError('provider_disabled');
  const attempt = ++browserLogin;
  type Result = { pending?: boolean; linked?: boolean; signup?: { ticket: string; suggestion: string }; move?: Record<string, unknown>; token: string; user: never };
  // the browser comes back to this launcher, which alone can end the sign-in (oauthLoopback.ts);
  // an older server ignores it and the sign-in is picked up by asking, as before
  let state: string | undefined;
  let ended: { res?: Result; err?: unknown } | undefined;
  const server = store.settings.socialUrl.replace(/\/$/, '');
  const loopback = await openLoopback(() => state, async (key, verifier) => {
    try {
      ended = { res: await social.call<Result>('POST', '/v1/auth/finish', { state, key, verifier }, false) };
      return true;
    } catch (err) {
      ended = { err };
      return false;
    }
  }, (ok, lang) => `${server}/v1/auth/done?ok=${ok ? 1 : 0}&lang=${lang}`).catch(() => undefined);
  try {
    // `askHandle` (servers from 0.9.75): with no account yet, the player picks the new one's nick after signing in
    // `askMove` (the same servers): linking a login another account has offers to move it here
    const startBody = { ...(loopback ? { port: loopback.port, challenge: loopback.challenge } : {}), ...(link ? { askMove: true } : { askHandle: true }) };
    const started = await social.call<{ state: string; url: string; code?: string }>('POST', `/v1/auth/${provider}/start`, startBody, link);
    const { url, code } = started;
    state = started.state;
    // Microsoft signs in with a code typed on its page: copied right away, and shown in Friends
    // the server says where to sign in; only a web page is opened, never another kind of link
    if (!/^https:\/\//.test(url)) throw new SocialError('provider_failed');
    if (code) {
      clipboard.writeText(code);
      send('social:loginCode', { code, url });
    }
    await shell.openExternal(url);
    const until = Date.now() + 10 * 60_000;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, ended ? 0 : 2000));
      if (attempt !== browserLogin) throw new SocialError('cancelled');
      if (ended?.err) throw ended.err;
      const res = ended?.res ?? await social.call<Result>('GET', `/v1/auth/poll?state=${state}`, undefined, false).catch(stillWaiting);
      if (res.pending) continue;
      if (res.linked) {
        social.updateUser(res.user);
        return social.state();
      }
      // no account behind this sign-in: the page asks for a nick, then social:signup makes the account
      if (res.signup) return { signup: { ticket: res.signup.ticket, suggestion: res.signup.suggestion ?? '' } };
      // the login is another account's: the page asks before moving it (POST /v1/me/move-login)
      if (res.move) return { move: res.move };
      return social.signedIn(res);
    }
    throw new SocialError('login_expired');
  } finally {
    loopback?.close();
  }
}));
/**
 * Links the player's Twitch or Kick channel (server 0.9.24+, streams): the platform's page in the
 * browser, then the server asked (up to 10 minutes) until the player is back. Not a sign-in: the
 * answer is only the account's linked channels.
 */
handle('social:linkStream', (platform: string) => socialCall(async () => {
  if (platform !== 'twitch' && platform !== 'kick') throw new SocialError('provider_disabled');
  const attempt = ++browserLogin;
  const { state, url } = await social.call<{ state: string; url: string }>('POST', `/v1/me/streams/${platform}/start`);
  if (!/^https:\/\//.test(url)) throw new SocialError('provider_failed');
  await shell.openExternal(url);
  const until = Date.now() + 10 * 60_000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 2000));
    if (attempt !== browserLogin) throw new SocialError('cancelled');
    const res = await social.call<{ pending?: boolean; streams?: unknown }>('GET', `/v1/me/streams/poll?state=${encodeURIComponent(state)}`).catch(stillWaiting);
    if (!res.pending) return res.streams;
  }
  throw new SocialError('login_expired');
}));
/** The new account from a sign-in that had none (social:loginOAuth's `signup`), with the nick the player picked. */
handle('social:signup', (ticket: string, nick: string) => socialCall(async () => {
  if (typeof ticket !== 'string' || !/^[\w-]{20,64}$/.test(ticket) || typeof nick !== 'string' || nick.length > 30) throw new SocialError('bad_request');
  return social.signedIn(await social.call('POST', '/v1/auth/signup', { ticket, handle: nick }, false));
}));
handle('social:cancelLogin', () => {
  browserLogin++;
});
handle('social:logout', () => social.logout());
handle('social:setStatus', async (status: Status) => {
  if (!['online', 'away', 'busy', 'invisible'].includes(status)) return;
  store.settings.socialStatus = status;
  await persist();
  social.statusChanged();
});
handle('social:typing', (friendId: string) => social.typing(friendId));
/** A friend's message, invite or request while the launcher is in the background. */
handle('notify:show', (title: unknown, body: unknown, target: unknown) => {
  if (win?.isFocused() || typeof title !== 'string' || typeof body !== 'string') return false;
  // "Nie przeszkadzać": no notifications from friends and communities on the desktop either (achievements still come)
  if (store.settings.socialStatus === 'busy' && cleanTarget(target)?.view !== 'achievements') return false;
  return notifier.show({ title: title.slice(0, 100), body, target: cleanTarget(target) });
});

// Windows sends a toast's click back to the app with this id: the installer's shortcut carries the
// same one (build.appId); in development there's no shortcut, so Electron's own executable stands in
// run from the code: an id of its own, so the taskbar shows the window's DEV icon, not Electron's
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? APP_USER_MODEL_ID : `${APP_USER_MODEL_ID}.dev`);

// one launcher at a time (per data folder): starting it again, from a shortcut or the jump list, brings the open one
// to the front and passes on what was clicked
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', (_event, argv) => {
  const target = jumpTarget(argv);
  const link = joinLinkIn(argv);
  // clicked while the launcher is still starting: the page asks for it once it is ready
  if (!windowOpened) {
    if (target) pendingJump = target;
    else if (link) pendingLink = link;
    return;
  }
  if (target) playFromJump(target);
  else if (link) joinFromLink(link);
  else focusWindow();
});
// macOS hands the launcher's links over this way (also the one that started it)
app.on('open-url', (event, url) => {
  event.preventDefault();
  const link = parseJoinLink(url);
  if (!link) return;
  if (windowOpened) joinFromLink(link);
  else pendingLink = link;
});

// Lets the page show screenshots and world icons (only images inside profile folders).
protocol.registerSchemesAsPrivileged([
  { scheme: 'slash-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  // GIFs and stickers in the chat (gifMedia.ts): only the providers' CDN files, through the server when it says so
  { scheme: 'slash-gif', privileges: { standard: true, secure: true } },
]);

app.whenReady().then(async () => {
  protocol.handle('slash-gif', (request) => gifMedia.handle(request));
  protocol.handle('slash-media', (request) => {
    const url = new URL(request.url);
    const file = url.searchParams.get('path') ?? '';
    // a clip's single frame, for the trim window
    if (url.host === 'clip') return isInsideInstances(file) ? clipFrameResponse(file, Number(url.searchParams.get('frame')) || 0) : new Response('Not found', { status: 404 });
    // a WebM clip for the launcher's own player: the range asked for is passed on, so it can seek
    if (/\.webm$/i.test(file) && isInsideInstances(file)) {
      const range = request.headers.get('Range');
      return net.fetch(pathToFileURL(file).toString(), range ? { headers: { Range: range } } : {});
    }
    if (!/\.(png|jpe?g|webp|gif)$/i.test(file) || !isInsideInstances(file)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  if (safeStorage.isEncryptionAvailable()) {
    setSecretCodec({
      encrypt: (s) => `enc:${safeStorage.encryptString(s).toString('base64')}`,
      decrypt: (s) =>
        s.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')) : Buffer.from(s.replace(/^b64:/, ''), 'base64').toString(),
    });
  }
  // In development the Dock would otherwise show Electron's default icon.
  if (process.platform === 'darwin') app.dock?.setIcon(nativeImage.createFromPath(ICON));
  store = await loadStore();
  void clearUnfinishedCopies();
  usePackSharing(
    (dir) => store.profiles.some((p) => p.sharedPacks && path.resolve(profileGameDir(p)) === path.resolve(dir)),
    () => new Set(store.profiles.filter((p) => p.sharedPacks).map((p) => p.versionId)).size > 1,
  );
  // the list of profiles could not be read: the profiles' folders on disk come back as profiles
  if (storeRecovered) {
    const found = await orphanProfiles(store.profiles);
    if (found.length) {
      recoveredAtStart = found.length;
      store.profiles.push(...found);
      await persist();
    }
  }
  // players who already use the launcher never get the first-run wizard
  if (markExistingUser(store)) await saveStore(store);
  hudSupported = await hudVersions(HUD_DIR);
  // first start: follow the system language
  if (!store.settings.language) store.settings.language = app.getLocale().toLowerCase().startsWith('pl') ? 'pl' : 'en';
  setLang(store.settings.language);
  languageSet = true;
  void applyToolSettings(store.settings);
  // clips saved from now on become WebMs by themselves; the ones already there stay as they are
  if (!store.settings.clipsWebmSince) {
    store.settings.clipsWebmSince = Date.now();
    await saveStore(store);
  }
  void pushLeftovers();
  await putBackReplaced();
  // clips saved while the launcher was closed (the game started some other way), a while after starting
  setTimeout(() => {
    if (autoWebm()) for (const p of store.profiles) void clipConverter.scan(path.join(profileGameDir(p), 'clips'), clipsSince());
  }, 30_000).unref?.();
  // the launcher's changelog, "Co nowego" after an update, going back to an older version (changelog.ts)
  initChangelog({
    handle, settings: () => store.settings, persist,
    get: (p) => socialCall(() => social.call('GET', p, undefined, false).catch((err) => {
      if (err instanceof SocialError && err.httpStatus === 404) return undefined;
      throw err;
    })) as never,
  });
  createWindow();
  windowOpened = true;
  updateJumpList();
  // the launcher's own address (slashclient://), for the website's "Dołącz do gry"; only the installed launcher
  // (one run from the code would take it over from the installed one)
  if (app.isPackaged && !app.isDefaultProtocolClient(PROTOCOL)) app.setAsDefaultProtocolClient(PROTOCOL);
  startUpdateChecks({
    serverUrl: () => store.settings.socialUrl, send: (status) => send('update:status', status), onLog: (m) => console.error(m),
    pause: { get: () => store.settings.updatesPausedUntil, set: (v) => { store.settings.updatesPausedUntil = v; return persist(); } },
    beta: () => store.settings.updateChannel === 'beta',
  });
  showPresence(idlePresence());
  // friends not connecting is no reason to skip the rest of the start (the idle status, waking from sleep)
  try {
    social.start();
  } catch (err) {
    console.error('znajomi:', (err as Error).message);
  }
  void signInWithMinecraft();
  // ten idle minutes in the launcher show as "away" to friends
  setInterval(() => social.setAway(powerMonitor.getSystemIdleTime() >= 600), 60_000);
  // after a sleep friends see the player again right away, not after the next reconnect try (up to a minute)
  powerMonitor.on('resume', () => social.reconnectNow());
  powerMonitor.on('unlock-screen', () => social.reconnectNow());
  // the Dock icon: a window hidden while the game runs comes back too (one still loading shows by itself when ready)
  app.on('activate', (_e, visible) => {
    if (!visible && !win?.webContents.isLoading()) focusWindow();
  });
}).catch((err) => {
  // the start failed (an unreadable launcher.json…): in the log with its stack; without a window the player gets a plain message
  console.error('start:', errorDetails(err));
  appendLauncherLog(launcherLogFile(), `[start] ${errorDetails(err)}`);
  if (!windowOpened) startFailed();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { downloadAll, fetchJson, type ProgressFn } from './download';
import { cachedJson } from './jsonCache';
import { paths } from './paths';
import type { VersionJson } from './versions';
import { t } from '../shared/i18n';

const RUNTIMES_URL =
  'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

type RuntimeIndex = Record<string, Record<string, { manifest: { url: string; sha1: string }; version: { name: string } }[]>>;

interface RuntimeManifest {
  files: Record<
    string,
    | { type: 'directory' }
    | { type: 'file'; executable?: boolean; downloads: { raw: { url: string; sha1: string; size: number } } }
    | { type: 'link'; target: string }
  >;
}

/**
 * Apple Silicon: a version whose LWJGL has natives only for Intel Macs (before 1.19) plays on an Intel Java
 * (Rosetta); an ARM one could not load them. Newer versions list natives-macos-arm64, as libraries of their own
 * or as a classifier.
 */
export function needsIntelJava(version: Pick<VersionJson, 'libraries'>, platform: string = process.platform, arch: string = process.arch): boolean {
  return platform === 'darwin' && arch === 'arm64'
    && !version.libraries?.some((l) => l.name.endsWith(':natives-macos-arm64') || l.downloads?.classifiers?.['natives-macos-arm64']);
}

/** Mojang's platform key for this machine. */
function platformKeys(version: VersionJson): string[] {
  const { platform, arch } = process;
  if (platform === 'darwin') return arch === 'arm64' && !needsIntelJava(version) ? ['mac-os-arm64', 'mac-os'] : ['mac-os'];
  if (platform === 'win32') return arch === 'arm64' ? ['windows-arm64', 'windows-x64'] : arch === 'ia32' ? ['windows-x86'] : ['windows-x64'];
  // Mojang has no Java for Linux on ARM (its "linux" is x64): another vendor's is used there (javaVendors.ts)
  return arch === 'ia32' ? ['linux-i386'] : arch === 'arm64' ? ['linux-arm64'] : ['linux'];
}

function javaExecutable(home: string): string {
  if (process.platform === 'darwin') return path.join(home, 'jre.bundle', 'Contents', 'Home', 'bin', 'java');
  if (process.platform === 'win32') return path.join(home, 'bin', 'javaw.exe');
  return path.join(home, 'bin', 'java');
}

/**
 * Makes sure the Java runtime that Mojang recommends for this version is
 * installed (versions without `javaVersion` are old and use Java 8) and
 * returns the path to its java executable.
 */
export async function ensureJava(version: VersionJson, onProgress?: ProgressFn): Promise<string> {
  const component = version.javaVersion?.component ?? 'jre-legacy';
  // the index changes a few times a year: kept on disk for six hours, and used when offline (jsonCache.ts)
  const index = await cachedJson<RuntimeIndex>(RUNTIMES_URL, 'java-runtimes', 6 * 60 * 60_000);

  // Apple Silicon has no native build of some old runtimes; fall back to x64 (Rosetta).
  const platform = platformKeys(version).find((key) => (index[key]?.[component]?.length ?? 0) > 0);
  if (!platform) throw new Error(t('Mojang nie udostępnia Javy „{0}” dla tej platformy', component));
  const release = index[platform][component][0];

  const home = path.join(paths.runtimes, component, platform);
  // two games started at once share one install instead of writing the same files together
  return oneInstallAt(home, async () => {
    const java = javaExecutable(home);
    const marker = path.join(home, '.version');
    const installed = await fs.readFile(marker, 'utf8').catch(() => '');
    if (installed === release.manifest.sha1 && (await javaWorks(java))) return java;

    // Fresh install, update, or repair: downloadAll re-hashes every file that is
    // already on disk and only re-downloads the ones that are missing or corrupted.
    await fs.rm(marker, { force: true });
    await installRuntime(home, release.manifest.url, onProgress);
    if (!(await javaWorks(java))) {
      throw new Error(brokenJava(component, home, platform));
    }
    await fs.writeFile(marker, release.manifest.sha1);
    return java;
  });
}

/** What the player reads when the Java just installed does not start: on Apple Silicon an Intel one needs Rosetta, and deleting it changes nothing. */
export function brokenJava(component: string, home: string, platform: string, arch: string = process.arch): string {
  if (arch === 'arm64' && platform === 'mac-os') {
    return t('Ta wersja gry potrzebuje Javy dla procesorów Intel, a ta działa na tym Macu tylko z Rosettą. Zainstaluj Rosettę poleceniem w Terminalu: {0} – i uruchom grę ponownie.', 'softwareupdate --install-rosetta');
  }
  return t('Pobrana Java ({0}) nie uruchamia się. Usuń folder {1} i spróbuj ponownie.', component, home);
}

/** Installs going on now, by folder: a second launch waits for the first one's instead of starting its own. */
const installs = new Map<string, Promise<unknown>>();
export function oneInstallAt<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const key = path.resolve(dir);
  const going = installs.get(key);
  if (going) return going as Promise<T>;
  const started = run().finally(() => installs.delete(key));
  installs.set(key, started);
  return started;
}

async function installRuntime(home: string, manifestUrl: string, onProgress?: ProgressFn): Promise<void> {
  const manifest = await fetchJson<RuntimeManifest>(manifestUrl);
  const tasks = [];
  const links: [string, string][] = [];
  for (const [rel, entry] of Object.entries(manifest.files)) {
    const dest = path.join(home, rel);
    if (entry.type === 'directory') await fs.mkdir(dest, { recursive: true });
    else if (entry.type === 'link') links.push([dest, entry.target]);
    else tasks.push({ url: entry.downloads.raw.url, dest, sha1: entry.downloads.raw.sha1, size: entry.downloads.raw.size, executable: entry.executable });
  }
  await downloadAll(tasks, onProgress, { verifyHash: true });
  for (const [dest, target] of links) {
    await fs.rm(dest, { force: true });
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.symlink(target, dest);
  }
}

/**
 * Runs `java -version` as a smoke test. A damaged runtime (e.g. a dylib whose
 * code signature no longer matches) gets killed by macOS before printing anything.
 */
export function javaWorks(java: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      execFile(java, ['-version'], { timeout: 20_000 }, (err) => resolve(!err));
    } catch {
      // Windows throws at once for a damaged .exe instead of telling the callback
      resolve(false);
    }
  });
}

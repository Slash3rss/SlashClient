/**
 * Where SlashClient HUD runs, for the launcher's main side and its forms alike. The mod is built
 * separately for Fabric, NeoForge and Forge, and each build counts only for its own loader.
 * Quilt loads the Fabric build, but answers to it as one certain Fabric Loader version.
 */

/** The game versions with a jar of ours, per loader it was built for (read from the jars themselves, src/main/hud.ts). */
export interface HudVersions { fabric: string[]; neoforge: string[]; forge: string[] }
export const NO_HUD: HudVersions = { fabric: [], neoforge: [], forge: [] };

/** The first Quilt Loader that passes for the Fabric Loader the HUD needs; an older one refuses to start the game with it. */
export const QUILT_MIN = '0.30.2';
/** The Fabric Loader it passes for. shortcut: newer Quilts are taken for the same one, raise both when a newer Quilt brings more. */
export const QUILT_AS_FABRIC = '0.19.5';

/** Quilt has no 26.4 yet: its newest stable loader has no profile for it, and Fabric API there needs a newer Fabric Loader than any Quilt passes for (0.31.0-beta.9 too). */
export const quiltLacks = (gameVersion: string) => /^26\.4(\.|$)/.test(gameVersion);

/** The game versions the HUD runs on with this loader. */
export function hudVersionsFor(loader: string, supported: HudVersions): string[] {
  if (loader === 'neoforge' || loader === 'forge') return supported[loader];
  return loader === 'quilt' ? supported.fabric.filter((v) => !quiltLacks(v)) : supported.fabric; // vanilla: through a hidden Fabric
}

/** Whether this Quilt Loader is too old for the HUD ("" is the newest stable one, so never). */
export function quiltTooOld(loaderVersion: string): boolean {
  if (!loaderVersion) return false;
  const [core, pre] = loaderVersion.split('-', 2);
  const a = core.split('.').map(Number), b = QUILT_MIN.split('.').map(Number);
  for (let i = 0; i < b.length; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) < b[i];
  return !!pre; // 0.30.2-beta.1 came before 0.30.2
}

/** Whether a profile with this loader and game version gets the HUD. */
export function hudRuns(loader: string, gameVersion: string, loaderVersion: string, supported: HudVersions): boolean {
  return hudVersionsFor(loader, supported).includes(gameVersion) && !(loader === 'quilt' && quiltTooOld(loaderVersion));
}

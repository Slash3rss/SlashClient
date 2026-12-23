/**
 * Where SlashClient HUD (a Fabric mod) runs, for the launcher's main side and its forms alike.
 * Quilt loads Fabric mods, but answers to them as one certain Fabric Loader version.
 */

/** The first Quilt Loader that passes for the Fabric Loader the HUD needs; an older one refuses to start the game with it. */
export const QUILT_MIN = '0.30.2';
/** The Fabric Loader it passes for. shortcut: newer Quilts are taken for the same one, raise both when a newer Quilt brings more. */
export const QUILT_AS_FABRIC = '0.19.5';

/** Quilt has no 26.4 yet: its newest stable loader has no profile for it, and Fabric API there needs a newer Fabric Loader than any Quilt passes for (0.31.0-beta.9 too). */
export const quiltLacks = (gameVersion: string) => /^26\.4(\.|$)/.test(gameVersion);

/** The game versions out of `supported` (those with a HUD jar) the HUD runs on with this loader. */
export function hudVersionsFor(loader: string, supported: string[]): string[] {
  if (loader === 'fabric' || loader === 'vanilla') return supported; // vanilla: through a hidden Fabric
  return loader === 'quilt' ? supported.filter((v) => !quiltLacks(v)) : [];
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
export function hudRuns(loader: string, gameVersion: string, loaderVersion: string, supported: string[]): boolean {
  return hudVersionsFor(loader, supported).includes(gameVersion) && !(loader === 'quilt' && quiltTooOld(loaderVersion));
}

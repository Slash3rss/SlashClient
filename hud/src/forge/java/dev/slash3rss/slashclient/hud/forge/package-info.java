/**
 * The Forge build's side of the mod, made as the NeoForge one (src/neoforge): the build points the calls to
 * Fabric's API here (build.gradle: loaderRegexes), to classes with the same names that pass on Forge's events,
 * or the game's own moments where Forge has no event or keeps changing it. {@link SlashHudForge} starts it all.
 * The ones NeoForge has the same are in src/forges, in this package too.
 */
package dev.slash3rss.slashclient.hud.forge;

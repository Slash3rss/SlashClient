/**
 * The NeoForge build's side of the mod. The shared code calls Fabric's API; on NeoForge the build points
 * those calls here (build.gradle: loaderRegexes), to classes with the same names and methods that only
 * pass NeoForge's own events on. Only what SlashClient uses is here. {@link SlashHudNeoForge} starts it all.
 * The ones Forge has the same are in src/forges, written in Forge's package (the build renames it).
 */
package dev.slash3rss.slashclient.hud.neoforge;

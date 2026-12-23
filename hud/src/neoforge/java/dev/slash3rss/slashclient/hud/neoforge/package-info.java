/**
 * The NeoForge build's side of the mod. The shared code calls Fabric's API; on NeoForge the build points
 * those calls here (build.gradle: loaderRegexes), to classes with the same names and methods that only
 * pass NeoForge's own events on. Only what SlashClient uses is here. {@link SlashHudNeoForge} starts it all.
 */
package dev.slash3rss.slashclient.hud.neoforge;

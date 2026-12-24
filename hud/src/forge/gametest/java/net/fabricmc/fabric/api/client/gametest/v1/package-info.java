/**
 * The part of Fabric's client gametest API the tests use (src/gametest), under Fabric's names, for Forge, which
 * has no such library. Only in the tests' jar, never in the mod's. The tests run in a thread of their own that
 * takes turns with the game: the game stands at the end of a tick until the test asks for the next one.
 */
package net.fabricmc.fabric.api.client.gametest.v1;

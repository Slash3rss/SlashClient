package net.fabricmc.loader.api;

import net.fabricmc.loader.api.metadata.ModMetadata;

import java.nio.file.Path;
import java.util.Optional;

/** The tests' own mod, the only one the test library asks about. */
public interface ModContainer {
	ModMetadata getMetadata();

	/** A file of the mod (pictures the library compares screenshots with, which SlashClient's tests have none of). */
	Optional<Path> findPath(String file);
}

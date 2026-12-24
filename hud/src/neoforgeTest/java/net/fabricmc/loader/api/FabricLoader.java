package net.fabricmc.loader.api;

import net.fabricmc.loader.api.entrypoint.EntrypointContainer;
import net.fabricmc.loader.api.metadata.ModMetadata;
import net.neoforged.fml.ModList;
import net.neoforged.fml.loading.FMLPaths;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/** What Fabric's client gametest library and the tests ask Fabric's loader for, answered on NeoForge. */
public interface FabricLoader {
	FabricLoader INSTANCE = new FabricLoader() {};
	ModContainer TESTS = new ModContainer() {
		@Override
		public ModMetadata getMetadata() {
			return () -> "slashclient-hud-test";
		}

		@Override
		public Optional<Path> findPath(String file) {
			return Optional.empty();
		}
	};

	static FabricLoader getInstance() {
		return INSTANCE;
	}

	default Path getGameDir() {
		return FMLPaths.GAMEDIR.get().toAbsolutePath().normalize();
	}

	default boolean isModLoaded(String id) {
		return ModList.get().isLoaded(id.replace('-', '_'));
	}

	List<Object> READ = new ArrayList<>();

	/** The tests of fabric.mod.json, which the build writes out one a line (neoforge.gradle). */
	@SuppressWarnings("unchecked")
	default <T> List<EntrypointContainer<T>> getEntrypointContainers(String key, Class<T> type) {
		if (!key.equals("fabric-client-gametest")) return List.of();
		if (READ.isEmpty()) READ.addAll(read(type));
		return (List<EntrypointContainer<T>>) (List<?>) READ;
	}

	private static <T> List<EntrypointContainer<T>> read(Class<T> type) {
		try (var in = FabricLoader.class.getResourceAsStream("/slashclient-tests.txt")) {
			return new String(in.readAllBytes(), StandardCharsets.UTF_8).lines().map(name -> make(name, type)).toList();
		} catch (IOException e) {
			throw new UncheckedIOException(e);
		}
	}

	private static <T> EntrypointContainer<T> make(String name, Class<T> type) {
		try {
			T test = type.cast(Class.forName(name).getDeclaredConstructor().newInstance());
			return new EntrypointContainer<>() {
				@Override
				public T getEntrypoint() {
					return test;
				}

				@Override
				public ModContainer getProvider() {
					return TESTS;
				}

				@Override
				public String getDefinition() {
					return name;
				}
			};
		} catch (ReflectiveOperationException e) {
			throw new IllegalStateException(name, e);
		}
	}
}

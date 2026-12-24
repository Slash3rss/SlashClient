package net.fabricmc.loader.api;

import com.google.gson.JsonParser;

import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** Fabric's list of tests (src/gametest's fabric.mod.json) and the folders the tests ask for. */
public final class FabricLoader {
	private static final FabricLoader INSTANCE = new FabricLoader();
	private List<Object> tests;

	private FabricLoader() {}

	public static FabricLoader getInstance() {
		return INSTANCE;
	}

	public Path getGameDir() {
		return dev.slash3rss.slashclient.hud.forge.FabricLoader.getInstance().getGameDir();
	}

	public Path getConfigDir() {
		return dev.slash3rss.slashclient.hud.forge.FabricLoader.getInstance().getConfigDir();
	}

	public boolean isModLoaded(String id) {
		//#if MC >= 26.1
		return net.minecraftforge.fml.ModList.isLoaded(id);
		//#else
		//$ return net.minecraftforge.fml.ModList.get().isLoaded(id);
		//#endif
	}

	public <T> List<EntrypointContainer<T>> getEntrypointContainers(String key, Class<T> type) {
		if (tests == null) {
			tests = new ArrayList<>();
			try (Reader list = new InputStreamReader(FabricLoader.class.getResourceAsStream("/fabric.mod.json"), StandardCharsets.UTF_8)) {
				for (var name : JsonParser.parseReader(list).getAsJsonObject().getAsJsonObject("entrypoints").getAsJsonArray(key))
					tests.add(Class.forName(name.getAsString()).getDeclaredConstructor().newInstance());
			} catch (Exception e) {
				throw new IllegalStateException("No list of tests", e);
			}
		}
		return tests.stream().map(t -> new EntrypointContainer<>(type.cast(t), new Provider(new Metadata("slashclient-hud-test")))).toList();
	}

	public record EntrypointContainer<T>(T getEntrypoint, Provider getProvider) {}

	public record Provider(Metadata getMetadata) {}

	public record Metadata(String getId) {}
}

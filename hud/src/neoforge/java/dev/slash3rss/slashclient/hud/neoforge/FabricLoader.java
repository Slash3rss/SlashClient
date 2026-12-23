package dev.slash3rss.slashclient.hud.neoforge;

import net.neoforged.fml.ModList;
import net.neoforged.fml.loading.FMLEnvironment;
import net.neoforged.fml.loading.FMLLoader;
import net.neoforged.fml.loading.FMLPaths;

import java.nio.file.Path;
import java.util.List;
import java.util.Optional;

/** The game's folders, its arguments and the mods, from NeoForge's loader. */
public final class FabricLoader {
	private static final FabricLoader INSTANCE = new FabricLoader();

	private FabricLoader() {}

	public static FabricLoader getInstance() {
		return INSTANCE;
	}

	public Path getGameDir() {
		return FMLPaths.GAMEDIR.get().toAbsolutePath().normalize();
	}

	public Path getConfigDir() {
		return FMLPaths.CONFIGDIR.get();
	}

	public boolean isDevelopmentEnvironment() {
		return !FMLEnvironment.isProduction();
	}

	public String[] getLaunchArguments(boolean sanitize) {
		return FMLLoader.getCurrent().getProgramArgs().getArguments();
	}

	/** The mods, without NeoForge itself. */
	public List<ModContainer> getAllMods() {
		return ModList.get().getMods().stream().filter(m -> !m.getModId().equals("neoforge"))
			.map(m -> new ModContainer(new ModMetadata(m.getModId()), Optional.ofNullable(m.getOwningFile().getFile().getDiscoveryAttributes().parent()))).toList();
	}

	public record ModMetadata(String getId) {}

	/** A mod, and the jar it came inside of (for a mod bundled in another). */
	public record ModContainer(ModMetadata getMetadata, Optional<?> getContainingMod) {}
}

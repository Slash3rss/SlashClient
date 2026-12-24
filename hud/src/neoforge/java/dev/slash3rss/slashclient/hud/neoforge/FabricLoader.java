package dev.slash3rss.slashclient.hud.neoforge;

//#if MC < 1.21.9
//$ import net.minecraft.client.Minecraft;
//#endif
import net.neoforged.fml.ModList;
import net.neoforged.fml.loading.FMLEnvironment;
//#if MC >= 1.21.9
import net.neoforged.fml.loading.FMLLoader;
//#endif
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
		//#if MC >= 1.21.9
		return !FMLEnvironment.isProduction();
		//#else
		//$ return !FMLEnvironment.production;
		//#endif
	}

	public String[] getLaunchArguments(boolean sanitize) {
		//#if MC >= 1.21.9
		return FMLLoader.getCurrent().getProgramArgs().getArguments();
		//#else
		//$ // the loader keeps no arguments there; the only one the shared code looks for is known to the game,
		//$ // which is already being set up when the mods are started
		//$ return new String[] {"--resourcePackDir", Minecraft.getInstance().getResourcePackDirectory().toString()};
		//#endif
	}

	/** The mods, without NeoForge itself. */
	public List<ModContainer> getAllMods() {
		return ModList.get().getMods().stream().filter(m -> !m.getModId().equals("neoforge"))
			//#if MC >= 1.20.5
			.map(m -> new ModContainer(new ModMetadata(m.getModId()), Optional.ofNullable(m.getOwningFile().getFile().getDiscoveryAttributes().parent()))).toList();
			//#else
			//$ // the loader does not say there which mods came inside of others
			//$ .map(m -> new ModContainer(new ModMetadata(m.getModId()), Optional.empty())).toList();
			//#endif
	}

	public record ModMetadata(String getId) {}

	/** A mod, and the jar it came inside of (for a mod bundled in another). */
	public record ModContainer(ModMetadata getMetadata, Optional<?> getContainingMod) {}
}

package dev.slash3rss.slashclient.hud.forge;

import net.minecraft.client.Minecraft;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.fml.loading.FMLEnvironment;
import net.minecraftforge.fml.loading.FMLPaths;

import java.nio.file.Path;
import java.util.List;
import java.util.Optional;

/** The game's folders, its arguments and the mods, from Forge's loader. */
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
		return !FMLEnvironment.production;
	}

	/** Forge does not tell the game's arguments; the only one SlashClient asks for (KeptPacks) is known to the game by now. */
	public String[] getLaunchArguments(boolean sanitize) {
		Minecraft mc = Minecraft.getInstance();
		Path packs = mc == null ? null : mc.getResourcePackDirectory();
		return packs == null ? new String[0] : new String[] {"--resourcePackDir", packs.toString()};
	}

	/** The mods, without Forge itself. */
	public List<ModContainer> getAllMods() {
		//#if MC >= 26.1
		return ModList.getMods().stream().filter(m -> !m.getModId().equals("forge")).map(m -> new ModContainer(new ModMetadata(m.getModId()))).toList();
		//#else
		//$ return ModList.get().getMods().stream().filter(m -> !m.getModId().equals("forge")).map(m -> new ModContainer(new ModMetadata(m.getModId()))).toList();
		//#endif
	}

	public record ModMetadata(String getId) {}

	public record ModContainer(ModMetadata getMetadata) {
		/** Forge does not say which jar a bundled mod came in: always nothing. */
		public Optional<?> getContainingMod() {
			return Optional.empty();
		}
	}
}

package dev.slash3rss.slashclient.hud.ui;

import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;

import java.lang.reflect.Constructor;
import java.lang.reflect.Executable;
import java.lang.reflect.Method;

/**
 * The way to the list of mods from our menus: Forge's or NeoForge's own, on Fabric and Quilt Mod Menu's.
 * They put their "Mods" button on the game's own menus, which ours replace, so without this a player
 * could not get to the list. Called by name: each is there only with its loader, or when the player has it.
 */
public final class ModList {
	private ModList() {}

	/** How a list opens over a menu, and the translation its own button is named with. */
	private record Way(Executable open, String label) {
		Screen over(Screen parent) throws ReflectiveOperationException {
			return (Screen) (open instanceof Constructor<?> c ? c.newInstance(parent) : ((Method) open).invoke(null, parent));
		}
	}

	private static Way way = find();

	private static Way find() {
		// the loader's list first: Sinytra Connector brings Mod Menu's API to Forge, but not its translations
		Way own = find("net.neoforged.neoforge.client.gui.modlist.ModListScreen", "create", "fml.menu.mods"); // NeoForge from 26.1.2
		if (own == null) own = find("net.neoforged.neoforge.client.gui.ModListScreen", null, "fml.menu.mods");
		if (own == null) own = find("net.minecraftforge.client.gui.ModListScreen", null, "fml.menu.mods");
		return own != null ? own : modMenu("com.terraformersmc.modmenu.api.ModMenuApi");
	}

	private static Way modMenu(String api) {
		return find(api, "createModsScreen", "modmenu.title");
	}

	/** `method`: the static method that makes the screen; null: its constructor. */
	private static Way find(String name, String method, String label) {
		try {
			Class<?> c = Class.forName(name);
			return new Way(method == null ? c.getConstructor(Screen.class) : c.getMethod(method, Screen.class), label);
		} catch (ReflectiveOperationException | LinkageError none) {
			return null;
		}
	}

	/** For the test: another class in Mod Menu's place; null: the real list again. */
	public static void useForTest(String api) {
		way = api == null ? find() : modMenu(api);
	}

	/** The button with "Mods" sharing its row when there is a list of mods to open. */
	static MenuScreen.Nav beside(MenuScreen.Nav nav, Screen parent) {
		if (way == null) return nav;
		return nav.with(new MenuScreen.Nav(Ui.tr(way.label()), "plug", () -> {
			try {
				Minecraft.getInstance().setScreenAndShow(way.over(parent));
			} catch (ReflectiveOperationException | LinkageError e) {
				SlashHud.LOG.warn("SlashClient: the list of mods did not open", e);
			}
		}));
	}
}

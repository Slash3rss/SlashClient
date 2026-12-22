package dev.slash3rss.slashclient.hud.ui;

import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;

/**
 * The way to Mod Menu's list of mods from our menus. Mod Menu puts its "Mods" button on the game's own
 * menus, which ours replace, so without this a player with it could not get to the list. Called by
 * name through its public API: it is another mod, there only when the player has it.
 */
public final class ModList {
	private ModList() {}

	private static final String MOD_MENU = "com.terraformersmc.modmenu.api.ModMenuApi";
	private static Method open = find(MOD_MENU);

	private static Method find(String api) {
		try {
			return Class.forName(api).getMethod("createModsScreen", Screen.class);
		} catch (ReflectiveOperationException | LinkageError none) {
			return null;
		}
	}

	/** For the test: another class in Mod Menu's place; null: Mod Menu itself again. */
	public static void useForTest(String api) {
		open = find(api == null ? MOD_MENU : api);
	}

	/** The icons of a menu with "Mods" at `at` when the player has Mod Menu; it names the button in its own translations. */
	static List<MenuScreen.Nav> with(List<MenuScreen.Nav> tools, int at, Screen parent) {
		if (open == null) return tools;
		List<MenuScreen.Nav> out = new ArrayList<>(tools);
		out.add(at, new MenuScreen.Nav(Ui.tr("modmenu.title"), "plug", () -> {
			try {
				Minecraft.getInstance().setScreenAndShow((Screen) open.invoke(null, parent));
			} catch (ReflectiveOperationException | LinkageError e) {
				SlashHud.LOG.warn("SlashClient: Mod Menu's list did not open", e);
			}
		}));
		return out;
	}
}

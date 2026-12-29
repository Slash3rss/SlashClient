package dev.slash3rss.slashclient.hud.ui;

import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.screens.Screen;

import java.util.Map;
import java.util.WeakHashMap;

/**
 * Our buttons and fields on the game's own screens, one of each owner. A resized window sets a screen up again, and many
 * screens keep their widgets through it: the one added before goes first, or the player would see two.
 */
public final class OwnWidgets {
	private OwnWidgets() {}

	/** Each of our widgets and the class that added it. */
	private static final Map<AbstractWidget, Class<?>> owners = new WeakHashMap<>();

	/** Adds the owner's widget in place of the one it added to this screen before. */
	public static void put(Screen screen, Class<?> owner, AbstractWidget widget) {
		remove(screen, owner);
		owners.put(widget, owner);
		Screens.getWidgets(screen).add(widget);
	}

	public static void remove(Screen screen, Class<?> owner) {
		Screens.getWidgets(screen).removeIf(w -> owners.get(w) == owner);
	}
}

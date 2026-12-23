package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;

public final class ScreenKeyboardEvents {
	private ScreenKeyboardEvents() {}

	public static Event<AllowKeyPress> allowKeyPress(Screen screen) {
		return ScreenEvents.of(screen).allowKeyPress;
	}

	public interface AllowKeyPress {
		boolean allowKeyPress(Screen screen, KeyEvent e);
	}
}

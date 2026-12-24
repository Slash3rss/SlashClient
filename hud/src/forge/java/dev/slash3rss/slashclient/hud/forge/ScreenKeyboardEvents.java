package dev.slash3rss.slashclient.hud.forge;

import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;

public final class ScreenKeyboardEvents {
	private ScreenKeyboardEvents() {}

	public static Event<AllowKeyPress> allowKeyPress(Screen screen) {
		return ScreenEvents.of(screen).allowKeyPress;
	}

	public interface AllowKeyPress {
		//#if MC >= 1.21.9
		boolean allowKeyPress(Screen screen, KeyEvent e);
		//#else
		//$ boolean allowKeyPress(Screen screen, int key, int scancode, int modifiers);
		//#endif
	}
}

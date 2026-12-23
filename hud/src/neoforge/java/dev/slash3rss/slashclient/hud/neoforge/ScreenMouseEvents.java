package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;

public final class ScreenMouseEvents {
	private ScreenMouseEvents() {}

	public static Event<Allow> allowMouseClick(Screen screen) {
		return ScreenEvents.of(screen).allowClick;
	}

	public static Event<Before> beforeMouseClick(Screen screen) {
		return ScreenEvents.of(screen).beforeClick;
	}

	public static Event<Allow> allowMouseRelease(Screen screen) {
		return ScreenEvents.of(screen).allowRelease;
	}

	public static Event<Before> beforeMouseRelease(Screen screen) {
		return ScreenEvents.of(screen).beforeRelease;
	}

	public static Event<AllowScroll> allowMouseScroll(Screen screen) {
		return ScreenEvents.of(screen).allowScroll;
	}

	public interface Allow {
		boolean allow(Screen screen, MouseButtonEvent e);
	}

	public interface Before {
		void before(Screen screen, MouseButtonEvent e);
	}

	public interface AllowScroll {
		boolean allowScroll(Screen screen, double x, double y, double horizontal, double vertical);
	}
}

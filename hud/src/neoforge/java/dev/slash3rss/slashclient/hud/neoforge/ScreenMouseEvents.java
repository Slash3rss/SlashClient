package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.gui.screens.Screen;
//#if MC >= 1.21.9
import net.minecraft.client.input.MouseButtonEvent;
//#endif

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
		//#if MC >= 1.21.9
		boolean allow(Screen screen, MouseButtonEvent e);
		//#else
		//$ boolean allow(Screen screen, double x, double y, int button);
		//#endif
	}

	public interface Before {
		//#if MC >= 1.21.9
		void before(Screen screen, MouseButtonEvent e);
		//#else
		//$ void before(Screen screen, double x, double y, int button);
		//#endif
	}

	public interface AllowScroll {
		boolean allowScroll(Screen screen, double x, double y, double horizontal, double vertical);
	}
}

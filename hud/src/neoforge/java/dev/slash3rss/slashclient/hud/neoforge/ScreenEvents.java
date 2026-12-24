package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;

/** The windows' events. Each window has its own set, a new one every time it is set up again (its size changed). */
public final class ScreenEvents {
	private ScreenEvents() {}

	public static final Event<Init> BEFORE_INIT = new Event<>(all -> (mc, screen, w, h) -> all.forEach(l -> l.onInit(mc, screen, w, h)));
	public static final Event<Init> AFTER_INIT = new Event<>(all -> (mc, screen, w, h) -> all.forEach(l -> l.onInit(mc, screen, w, h)));

	/** Kept on the window itself (mixin.ScreenMixin), so they go away with it. */
	public interface Holder {
		Of slashclient$events();

		void slashclient$events(Of events);
	}

	/** One window's events. */
	public static final class Of {
		//#if MC >= 26.4
		final Event<Extract> beforeExtract = new Event<>(all -> (s, g) -> all.forEach(l -> l.onExtract(s, g)));
		final Event<Extract> afterExtract = new Event<>(all -> (s, g) -> all.forEach(l -> l.onExtract(s, g)));
		//#else
		//$ final Event<Extract> beforeExtract = new Event<>(all -> (s, g, mx, my, delta) -> all.forEach(l -> l.onExtract(s, g, mx, my, delta)));
		//$ final Event<Extract> afterExtract = new Event<>(all -> (s, g, mx, my, delta) -> all.forEach(l -> l.onExtract(s, g, mx, my, delta)));
		//#endif
		final Event<Remove> remove = new Event<>(all -> s -> all.forEach(l -> l.onRemove(s)));
		//#if MC >= 1.21.9
		final Event<ScreenKeyboardEvents.AllowKeyPress> allowKeyPress = new Event<>(all -> (s, e) -> all.stream().allMatch(l -> l.allowKeyPress(s, e)));
		final Event<ScreenMouseEvents.Allow> allowClick = new Event<>(all -> (s, e) -> all.stream().allMatch(l -> l.allow(s, e)));
		final Event<ScreenMouseEvents.Allow> allowRelease = new Event<>(all -> (s, e) -> all.stream().allMatch(l -> l.allow(s, e)));
		final Event<ScreenMouseEvents.Before> beforeClick = new Event<>(all -> (s, e) -> all.forEach(l -> l.before(s, e)));
		final Event<ScreenMouseEvents.Before> beforeRelease = new Event<>(all -> (s, e) -> all.forEach(l -> l.before(s, e)));
		//#else
		//$ final Event<ScreenKeyboardEvents.AllowKeyPress> allowKeyPress = new Event<>(all -> (s, key, scancode, mods) -> all.stream().allMatch(l -> l.allowKeyPress(s, key, scancode, mods)));
		//$ final Event<ScreenMouseEvents.Allow> allowClick = new Event<>(all -> (s, x, y, button) -> all.stream().allMatch(l -> l.allow(s, x, y, button)));
		//$ final Event<ScreenMouseEvents.Allow> allowRelease = new Event<>(all -> (s, x, y, button) -> all.stream().allMatch(l -> l.allow(s, x, y, button)));
		//$ final Event<ScreenMouseEvents.Before> beforeClick = new Event<>(all -> (s, x, y, button) -> all.forEach(l -> l.before(s, x, y, button)));
		//$ final Event<ScreenMouseEvents.Before> beforeRelease = new Event<>(all -> (s, x, y, button) -> all.forEach(l -> l.before(s, x, y, button)));
		//#endif
		final Event<ScreenMouseEvents.AllowScroll> allowScroll = new Event<>(all -> (s, x, y, h, v) -> all.stream().allMatch(l -> l.allowScroll(s, x, y, h, v)));
	}

	static Of of(Screen screen) {
		var holder = (Holder) screen;
		if (holder.slashclient$events() == null) reset(screen);
		return holder.slashclient$events();
	}

	/** The window is being set up (again): what was registered on it before is gone. */
	static void reset(Screen screen) {
		((Holder) screen).slashclient$events(new Of());
	}

	public static Event<Extract> beforeExtract(Screen screen) {
		return of(screen).beforeExtract;
	}

	public static Event<Extract> afterExtract(Screen screen) {
		return of(screen).afterExtract;
	}

	public static Event<Remove> remove(Screen screen) {
		return of(screen).remove;
	}

	public interface Init {
		void onInit(Minecraft mc, Screen screen, int width, int height);
	}

	public interface Extract {
		//#if MC >= 26.4
		void onExtract(Screen screen, GuiGraphicsExtractor g);
		//#else
		//$ void onExtract(Screen screen, GuiGraphicsExtractor g, int mouseX, int mouseY, float delta);
		//#endif
	}

	public interface Remove {
		void onRemove(Screen screen);
	}
}

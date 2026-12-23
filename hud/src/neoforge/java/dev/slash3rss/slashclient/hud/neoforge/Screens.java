package dev.slash3rss.slashclient.hud.neoforge;

import dev.slash3rss.slashclient.hud.neoforge.mixin.ScreenListsAccessor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.screens.Screen;

import java.util.AbstractList;
import java.util.Collections;
import java.util.List;

public final class Screens {
	private Screens() {}

	/** The window's buttons and fields: adding to the list or removing from it changes the window. */
	public static List<AbstractWidget> getWidgets(Screen screen) {
		return new Widgets((ScreenListsAccessor) screen);
	}

	/** The widgets among what the window draws; the keyboard's and the narrator's lists follow the changes. */
	private static final class Widgets extends AbstractList<AbstractWidget> {
		private final ScreenListsAccessor screen;

		private Widgets(ScreenListsAccessor screen) {
			this.screen = screen;
		}

		private List<AbstractWidget> now() {
			return screen.slashclient$renderables().stream().filter(AbstractWidget.class::isInstance).map(AbstractWidget.class::cast).toList();
		}

		@Override
		public AbstractWidget get(int index) {
			return now().get(index);
		}

		@Override
		public int size() {
			return now().size();
		}

		@Override
		public AbstractWidget set(int index, AbstractWidget widget) {
			AbstractWidget old = get(index);
			Collections.replaceAll(screen.slashclient$renderables(), old, widget);
			Collections.replaceAll(screen.slashclient$narratables(), old, widget);
			Collections.replaceAll(screen.slashclient$children(), old, widget);
			return old;
		}

		@Override
		public void add(int index, AbstractWidget widget) {
			var all = now();
			// put before the widget that has this place now, or at the end; one already there moves
			AbstractWidget next = index < all.size() ? all.get(index) : null;
			if (widget == next) return;
			insert(screen.slashclient$renderables(), widget, next);
			insert(screen.slashclient$narratables(), widget, next);
			insert(screen.slashclient$children(), widget, next);
			modCount++;
		}

		private static <T> void insert(List<T> list, T widget, Object next) {
			list.remove(widget);
			int at = next == null ? -1 : list.indexOf(next);
			if (at < 0) list.add(widget);
			else list.add(at, widget);
		}

		@Override
		public AbstractWidget remove(int index) {
			AbstractWidget widget = get(index);
			screen.slashclient$renderables().remove(widget);
			screen.slashclient$narratables().remove(widget);
			screen.slashclient$children().remove(widget);
			modCount++;
			return widget;
		}
	}
}

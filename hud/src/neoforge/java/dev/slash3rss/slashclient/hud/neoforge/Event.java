package dev.slash3rss.slashclient.hud.neoforge;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;

/** Listeners called together through one of their own kind (as Fabric's events). */
public final class Event<T> {
	private final List<T> listeners = new CopyOnWriteArrayList<>();
	private final T invoker;

	Event(Function<List<T>, T> together) {
		invoker = together.apply(listeners);
	}

	public void register(T listener) {
		listeners.add(listener);
	}

	public T invoker() {
		return invoker;
	}
}

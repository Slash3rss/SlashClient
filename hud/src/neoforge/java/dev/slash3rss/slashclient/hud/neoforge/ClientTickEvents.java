package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.Minecraft;

public final class ClientTickEvents {
	private ClientTickEvents() {}

	public static final Event<Tick> START_CLIENT_TICK = new Event<>(all -> mc -> all.forEach(l -> l.onTick(mc)));
	public static final Event<Tick> END_CLIENT_TICK = new Event<>(all -> mc -> all.forEach(l -> l.onTick(mc)));

	public interface Tick {
		void onTick(Minecraft mc);
	}
}

package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientPacketListener;

public final class ClientPlayConnectionEvents {
	private ClientPlayConnectionEvents() {}

	public static final Event<Join> JOIN = new Event<>(all -> (handler, sender, mc) -> all.forEach(l -> l.onPlayReady(handler, sender, mc)));
	public static final Event<Disconnect> DISCONNECT = new Event<>(all -> (handler, mc) -> all.forEach(l -> l.onPlayDisconnect(handler, mc)));

	public interface Join {
		/** @param sender Fabric's packet sender, which SlashClient does not use: always null here */
		void onPlayReady(ClientPacketListener handler, Object sender, Minecraft mc);
	}

	public interface Disconnect {
		void onPlayDisconnect(ClientPacketListener handler, Minecraft mc);
	}
}

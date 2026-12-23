package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.Minecraft;

public final class ClientLifecycleEvents {
	private ClientLifecycleEvents() {}

	public static final Event<ClientStarted> CLIENT_STARTED = new Event<>(all -> mc -> all.forEach(l -> l.onClientStarted(mc)));
	public static final Event<ClientStopping> CLIENT_STOPPING = new Event<>(all -> mc -> all.forEach(l -> l.onClientStopping(mc)));

	public interface ClientStarted {
		void onClientStarted(Minecraft mc);
	}

	public interface ClientStopping {
		void onClientStopping(Minecraft mc);
	}
}

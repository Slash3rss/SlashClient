package dev.slash3rss.slashclient.hud.neoforge;

/** What the player sends in the chat (called from mixin.SendMessageMixin). */
public final class ClientSendMessageEvents {
	private ClientSendMessageEvents() {}

	public static final Event<Allow> ALLOW_CHAT = new Event<>(all -> text -> all.stream().allMatch(l -> l.allow(text)));
	public static final Event<Allow> ALLOW_COMMAND = new Event<>(all -> text -> all.stream().allMatch(l -> l.allow(text)));
	public static final Event<Sent> CHAT = new Event<>(all -> text -> all.forEach(l -> l.sent(text)));
	public static final Event<Sent> COMMAND = new Event<>(all -> text -> all.forEach(l -> l.sent(text)));

	public interface Allow {
		boolean allow(String text);
	}

	public interface Sent {
		void sent(String text);
	}
}

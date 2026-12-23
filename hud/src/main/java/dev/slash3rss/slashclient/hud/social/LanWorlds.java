package dev.slash3rss.slashclient.hud.social;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import dev.slash3rss.slashclient.hud.Compat;
import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.map.WaypointKeys;
import dev.slash3rss.slashclient.hud.ui.Ui;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.network.chat.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Worlds opened to LAN that can be joined through SlashClient: friends' (their presence says so) and the
 * player's own, opened in another game on the same SlashClient account. Also who may join the player's world
 * (kept and checked by SlashClient's server) and the friends asking to join it now.
 */
public final class LanWorlds {
	private LanWorlds() {}

	/** An open world: whose it is (the account's id and name), its name, players and game version ("" when an older launcher does not say), whether its owner is asked first. */
	public record World(String id, String owner, String name, int players, int max, String version, boolean ask, boolean own) {
		/** Worlds are joined only with the same game version. */
		public boolean joinable() {
			return version.isEmpty() || version.equals(gameVersion());
		}

		/** The world's name, or whose it is when the launcher there does not say. */
		public Component title() {
			return name.isEmpty() ? Ui.trBold("slashclient-hud.lan.friend") : Ui.bold(name);
		}
	}

	/** Who may join: `mode` "all", "some" (those in `friends`) or "off"; at most `max` friends at once (0: no limit). */
	public record Rules(String mode, List<String> friends, boolean ask, int max) {}

	/** A friend waiting for an answer until `until`. */
	public record Ask(String id, String name, long until, long from) {}

	private static final Map<String, World> worlds = new ConcurrentHashMap<>();
	private static volatile World own;
	/** What the server says; null before it did, or when it has no such rules (older). */
	private static volatile Rules rules;
	private static final Map<String, Ask> asks = java.util.Collections.synchronizedMap(new LinkedHashMap<>());

	/** This computer's address into a friend's world (the launcher's port, another one each day) → whose world it is and its name. */
	private static final Map<String, String> ways = new ConcurrentHashMap<>();
	static {
		// the game was started right into a friend's world: "127.0.0.1:51234/<account>/<name>"
		String[] way = System.getProperty("slashclient.lan", "").split("/", 3);
		if (way.length == 3) way(way[0], way[1], java.net.URLDecoder.decode(way[2], java.nio.charset.StandardCharsets.UTF_8));
	}

	/** The launcher opened a way into `host`'s world at `address`. */
	public static void way(String address, String host, String name) {
		ways.put(address, host + "/" + name.replace(WaypointKeys.MODE, ' ').trim());
	}

	/** "<account>/<world's name>" when the address leads into a friend's world (null: an ordinary server). */
	public static String at(String address) {
		return address == null ? null : ways.get(address);
	}

	/** Every way into a server passes here: a friend's world is a LAN world for the game, which lets players without a Microsoft account into those. */
	public static ServerData asLan(ServerData data) {
		if (data == null || data.isLan() || at(data.ip) == null) return data;
		//#if MC >= 1.20.2
		return new ServerData(data.name, data.ip, ServerData.Type.LAN);
		//#else
		//$ return new ServerData(data.name, data.ip, true);
		//#endif
	}

	/** The name of the friend's open world, "" when not known. */
	static String nameOf(String id) {
		World w = own != null && own.id().equals(id) ? own : worlds.get(id);
		return w == null ? "" : w.name();
	}

	static String gameVersion() {
		return net.minecraft.SharedConstants.getCurrentVersion().name();
	}

	private static World world(String id, String owner, JsonObject w, String version, boolean own) {
		String v = w.has("version") && !Social.str(w, "version").isEmpty() ? Social.str(w, "version") : version;
		// the launcher writes "26.3 · Fabric"
		return new World(id, owner, Social.str(w, "name"), (int) Social.longOf(w, "players"), (int) Social.longOf(w, "max"), v.split(" · ")[0], Social.bool(w, "ask"), own);
	}

	/** From a friend's presence. */
	static void from(String id, JsonObject presence) {
		if (presence == null || !presence.has("lan") || !Social.bool(presence, "lan")) {
			worlds.remove(id);
			return;
		}
		JsonObject a = presence.has("activity") && presence.get("activity").isJsonObject() ? presence.getAsJsonObject("activity") : new JsonObject();
		JsonObject w = presence.has("world") && presence.get("world").isJsonObject() ? presence.getAsJsonObject("world") : new JsonObject();
		worlds.put(id, world(id, "", w, Social.str(a, "version"), false));
	}

	static void clear() {
		worlds.clear();
		asks.clear();
		own = null;
		rules = null;
	}

	public static boolean open(String friendId) {
		return worlds.containsKey(friendId);
	}

	/** The worlds that can be joined: the player's own from another game first, then friends' in the friends list's order. */
	public static List<World> list() {
		List<World> out = new ArrayList<>();
		World mine = own;
		// the game that opened it does not offer it to itself
		if (mine != null && !Social.hosting()) out.add(mine);
		for (Social.Friend f : Social.friends()) {
			World w = worlds.get(f.id());
			if (w != null && !"offline".equals(f.status())) out.add(w);
		}
		return out;
	}

	/** The world's owner: a friend's name, or "Twój świat". */
	public static Component owner(World w) {
		if (w.own()) return Ui.tr("slashclient-hud.lan.yours");
		Social.Friend f = Social.friend(w.id());
		return Ui.text(f == null ? "" : f.name());
	}

	public static void join(World w) {
		if (w.joinable()) Social.joinLan(w.id());
	}

	// ---------- who may join ----------

	public static Rules rules() {
		return rules;
	}

	/** Asks the server for the rules and the player's own world; false when it has none (an older server or launcher, no account). */
	static boolean fetchNow() {
		try {
			take(Social.api("GET", "/v1/me/lan-rules", null));
			return rules != null;
		} catch (Exception e) {
			SlashHud.LOG.debug("SlashClient: who may join: {}", e.toString());
			return false;
		}
	}

	public static void fetch() {
		if (Social.bridged()) Thread.ofVirtual().start(LanWorlds::fetchNow);
	}

	private static void take(JsonObject res) {
		if (!res.has("rules") || !res.get("rules").isJsonObject()) return;
		JsonObject r = res.getAsJsonObject("rules");
		List<String> friends = new ArrayList<>();
		if (r.has("friends") && r.get("friends").isJsonArray()) for (JsonElement e : r.getAsJsonArray("friends")) friends.add(e.getAsString());
		rules = new Rules(Social.str(r, "mode"), List.copyOf(friends), Social.bool(r, "ask"), (int) Social.longOf(r, "max"));
		own(res);
	}

	private static void own(JsonObject o) {
		own = o.has("world") && o.get("world").isJsonObject() ? world(Social.myId(), "", o.getAsJsonObject("world"), "", true) : null;
	}

	public static void save(Rules next) {
		rules = next;
		if (!Social.bridged()) return;
		JsonObject body = new JsonObject();
		body.addProperty("mode", next.mode());
		JsonArray friends = new JsonArray();
		for (String id : next.friends()) friends.add(id);
		body.add("friends", friends);
		body.addProperty("ask", next.ask());
		body.addProperty("max", next.max());
		Thread.ofVirtual().start(() -> {
			try {
				take(Social.api("POST", "/v1/me/lan-rules", body));
			} catch (Exception e) {
				Social.toast(Component.translatable("slashclient-hud.lan.notSaved").getString(), Social.errorText(e), "info");
				// not kept: what the server has is what counts
				fetchNow();
			}
		});
	}

	// ---------- friends asking to join ----------

	static void onEvent(JsonObject e) {
		switch (Social.str(e, "type")) {
			case "lan-own" -> own(e);
			case "lan-ask" -> {
				// the launcher may have another game open: only the one with the world asks
				if (!Social.hosting()) return;
				long now = System.currentTimeMillis();
				asks.put(Social.str(e, "from"), new Ask(Social.str(e, "from"), Social.str(e, "name"), now + Math.max(5, Social.longOf(e, "seconds")) * 1000, now));
				if (!Social.doNotDisturb()) Social.ring(Minecraft.getInstance());
			}
			case "lan-failed" -> {
				String reason = Social.str(e, "reason");
				if (!java.util.Set.of("refused", "full", "not_open", "no_answer").contains(reason)) reason = "limit";
				Social.toast(Component.translatable("slashclient-hud.lan.failed").getString(), Component.translatable("slashclient-hud.lan.failed." + reason).getString(), "info");
			}
			default -> { }
		}
	}

	/** The friends waiting for an answer now, the first to ask first. */
	public static List<Ask> asking() {
		long now = System.currentTimeMillis();
		synchronized (asks) {
			asks.values().removeIf(a -> a.until() <= now);
			return List.copyOf(asks.values());
		}
	}

	/** The world was left: nobody waits for an answer any more. */
	static void closed() {
		asks.clear();
	}

	public static void answer(String friendId, boolean ok) {
		asks.remove(friendId);
		if (!Social.bridged()) return;
		JsonObject body = new JsonObject();
		body.addProperty("from", friendId);
		body.addProperty("ok", ok);
		Thread.ofVirtual().start(() -> {
			try {
				Social.api("POST", "/v1/me/lan-answer", body);
			} catch (Exception e) {
				Social.toast(Component.translatable("slashclient-hud.lan.lateAnswer").getString(), Social.errorText(e), "info");
			}
		});
	}

	/** Over the game while someone asks: who, the key that opens the answer, and how long is left. */
	public static void draw(GuiGraphicsExtractor g, Minecraft mc) {
		if (asks.isEmpty() || Compat.screen(mc) instanceof LanScreen) return;
		List<Ask> now = asking();
		if (now.isEmpty()) return;
		Ask a = now.get(0);
		Component head = Ui.trBold("slashclient-hud.lan.asks", a.name());
		boolean key = SlashHud.friendsKey != null && !SlashHud.friendsKey.isUnbound();
		Component line = key ? Ui.tr("slashclient-hud.lan.askKey", SlashHud.friendsKey.getTranslatedKeyMessage().getString()) : Ui.tr("slashclient-hud.lan.askMenu");
		int sw = mc.getWindow().getGuiScaledWidth(), sh = mc.getWindow().getGuiScaledHeight();
		int w = Math.min(sw - 16, Math.min(300, Math.max(180, 44 + Math.max(Ui.width(head), Ui.width(line))))), h = 36;
		int x = (sw - w) / 2, y = Math.max(30, sh / 9);
		Ui.round(g, x, y, w, h, 7, Ui.PANEL);
		Ui.roundOutline(g, x, y, w, h, 7, Ui.withAlpha(Ui.ACCENT, 0x99));
		Ui.icon(g, "world", x + 10, y + 10, 16, Ui.ACCENT_LIGHT);
		Ui.draw(g, Ui.fit(head, w - 44), x + 36, y + 7, Ui.TEXT);
		Ui.draw(g, Ui.fit(line, w - 44), x + 36, y + 19, Ui.TEXT_2);
		float left = Math.max(0f, Math.min(1f, (a.until() - System.currentTimeMillis()) / (float) (a.until() - a.from())));
		g.fill(x + 8, y + h - 3, x + 8 + Math.round((w - 16) * left), y + h - 2, Ui.ACCENT_LIGHT);
	}

	// ---------- for the test ----------

	/** A friend's presence, as it comes from the launcher. */
	public static void presenceForTest(String id, String json) {
		from(id, com.google.gson.JsonParser.parseString(json).getAsJsonObject());
	}

	/** Made-up worlds, rules and a friend asking (null or empty: none). */
	public static void sampleForTest(List<World> list, Rules r, String askId, String askName) {
		clear();
		for (World w : list) {
			if (w.own()) own = w;
			else worlds.put(w.id(), w);
		}
		rules = r;
		long now = System.currentTimeMillis();
		if (askId != null) asks.put(askId, new Ask(askId, askName, now + 60_000, now));
	}
}

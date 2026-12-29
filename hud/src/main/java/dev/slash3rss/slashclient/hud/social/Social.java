package dev.slash3rss.slashclient.hud.social;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Friends and messages in the game. The launcher passes the address of its local bridge and a
 * key for this run (-Dslashclient.bridge, -Dslashclient.bridgeKey); the SlashClient account token
 * never reaches the game. Events arrive by long polling on a background thread; the screens only
 * read the lists kept here.
 */
public final class Social {
	private Social() {}

	/** `muted`: kept on the account; their messages come, but no toast (servers before 0.9.21 do not say). */
	public record Friend(String id, String name, String handle, String status, String activity, String server, int unread, long lastMessageAt, boolean muted) {
		public Friend(String id, String name, String handle, String status, String activity, String server, int unread, long lastMessageAt) {
			this(id, name, handle, status, activity, server, unread, lastMessageAt, false);
		}

		Friend with(String status, String activity, String server, int unread, long lastMessageAt) {
			return new Friend(id, name, handle, status, activity, server, unread, lastMessageAt, muted);
		}
	}
	/** A picture in the chat (the launcher decrypts it); `unreadable`: its key was for another launcher. */
	public record Image(String id, int w, int h, boolean unreadable) {}
	/**
	 * `invite` is a server address when the message is a "join me" invite, else empty; `party` the
	 * party it belongs to (several friends invited at once), else empty. `waypoint`: a shared point, or null.
	 * `image`: a picture (a screenshot), or null.
	 */
	/** `editedAt`: when the author changed the text (0: never); `deleted`: taken back, nothing left of it (servers 0.9.23+). */
	public record Message(long id, String from, String to, String text, long at, boolean read, String invite, String inviteVersion, String party, SharedWaypoints.Shared waypoint, Image image, long editedAt, boolean deleted) {
		public Message(long id, String from, String to, String text, long at, boolean read, String invite, String inviteVersion, String party, SharedWaypoints.Shared waypoint, Image image) {
			this(id, from, to, text, at, read, invite, inviteVersion, party, waypoint, image, 0, false);
		}

		public Message(long id, String from, String to, String text, long at, boolean read, String invite, String inviteVersion, String party, SharedWaypoints.Shared waypoint) {
			this(id, from, to, text, at, read, invite, inviteVersion, party, waypoint, null);
		}

		/** Plain text (not a picture, invite or waypoint) that is still there: what may be edited or copied. */
		public boolean plainText() {
			return !deleted && image == null && invite.isEmpty() && waypoint == null && !ChatGifs.isGif(text);
		}

		public Message(long id, String from, String to, String text, long at, boolean read, String invite, String inviteVersion) {
			this(id, from, to, text, at, read, invite, inviteVersion, "", null, null);
		}
	}

	private static final String URL = System.getProperty("slashclient.bridge", "");
	private static final String KEY = System.getProperty("slashclient.bridgeKey", "");
	/** The profile this game plays (launchers 0.9.74+): two games share the bridge, so each says which one it is. */
	private static final String GAME = System.getProperty("slashclient.game", "");
	// HTTP/1.1: on plain http Java would otherwise try an "h2c" upgrade first
	private static final HttpClient HTTP = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(3)).build();
	private static final Gson GSON = new Gson();

	private static volatile boolean signedIn;
	/** The launcher passes on the server's 'cosmetics' events and is connected to the server. */
	private static volatile boolean cosmeticsEvents;
	private static volatile boolean reachable;
	/** The launcher lost the server since the kept chats were read: what was written meanwhile is not in them. */
	private static boolean missed, connected;
	private static volatile String myId = "";
	private static volatile String myName = "";
	/** The status set in the launcher ("online", "away", "busy", "invisible"; "" from a launcher that does not say). */
	private static volatile String myStatus = "";
	private static volatile List<Friend> friends = List.of();
	private static final Map<String, List<Message>> chats = new ConcurrentHashMap<>();
	private static final Map<String, Long> typingUntil = new ConcurrentHashMap<>();
	/** The conversation open on screen: its new messages are read at once and make no toast. */
	public static volatile String viewing;
	private static long seq;

	/** Whether the game was started by the launcher with friends available. */
	public static boolean available() {
		return !URL.isEmpty() && !KEY.isEmpty() || sample;
	}

	/** A real launcher bridge (not the screenshot test's made-up friends). */
	public static boolean bridged() {
		return !URL.isEmpty() && !KEY.isEmpty();
	}

	/** Made-up friends and a chat for the screenshot test (no launcher there). */
	private static volatile boolean sample;

	public static void sampleForTest(Friend friend, List<Message> chat, String me) {
		sample = signedIn = reachable = true;
		myId = me;
		friends = List.of(friend);
		chats.put(friend.id(), new CopyOnWriteArrayList<>(chat));
	}

	/** For the in-game test: several made-up friends (the first with `chat`), in the list's order. */
	public static void sampleForTest(List<Friend> list, List<Message> chat, String me) {
		sampleForTest(list.get(0), chat, me);
		List<Friend> sorted = new ArrayList<>(list);
		sort(sorted);
		friends = List.copyOf(sorted);
	}

	/** For the in-game test: the friends list replaced (empty: none left over for the next test). */
	public static void friendsForTest(List<Friend> list) {
		friends = List.copyOf(list);
	}

	public static boolean signedIn() {
		return signedIn;
	}

	/**
	 * Whether changes of what other players wear come live (through the launcher): then the HUD asks the
	 * server about players in sight only now and then; otherwise more often.
	 */
	public static boolean liveCosmetics() {
		return bridged() && reachable && signedIn && cosmeticsEvents;
	}

	public static boolean reachable() {
		return reachable;
	}

	public static String myId() {
		return myId;
	}

	public static String myName() {
		return myName;
	}

	public static List<Friend> friends() {
		return friends;
	}

	/** A player asking to be the player's friend: their id (what accepting names), name and handle. */
	public record Request(String id, String name, String handle) {}

	private static volatile List<Request> incoming = List.of();
	/** Requests with an answer on the way. */
	private static final java.util.Set<String> answering = java.util.concurrent.ConcurrentHashMap.newKeySet();

	/** The friend requests to the player, the oldest first. */
	public static List<Request> incoming() {
		return incoming;
	}

	public static boolean answering(String id) {
		return answering.contains(id);
	}

	/**
	 * ✔ or ×: the request taken (they are a friend now) or turned down. An older launcher does not let
	 * the game do it: then it says so, and the launcher's friends list is the place for it.
	 */
	public static void answer(Request r, boolean accept) {
		if (!bridged() || !answering.add(r.id())) return;
		Thread.ofVirtual().start(() -> {
			try {
				if (accept) api("POST", "/v1/friends/requests/" + r.id() + "/accept", null);
				else api("DELETE", "/v1/friends/requests/" + r.id(), null);
				incoming = incoming.stream().filter(x -> !x.id().equals(r.id())).toList();
				if (accept) toast(r.name(), Component.translatable("slashclient-hud.friends.accepted").getString(), null);
				refreshFriends();
			} catch (Exception e) {
				boolean old = String.valueOf(e.getMessage()).contains("403");
				toast(Component.translatable("slashclient-hud.friends.answerFailed").getString(),
					old ? Component.translatable("slashclient-hud.friends.answerOld").getString() : errorText(e), "info");
			} finally {
				answering.remove(r.id());
			}
		});
	}

	/** For the test: requests as the server lists them. */
	public static void incomingForTest(List<Request> list) {
		incoming = List.copyOf(list);
	}

	public static int onlineCount() {
		return (int) friends.stream().filter(f -> !"offline".equals(f.status())).count();
	}

	public static int unreadTotal() {
		return friends.stream().mapToInt(Friend::unread).sum();
	}

	public static List<Message> chat(String friendId) {
		return chats.getOrDefault(friendId, List.of());
	}

	/** A chat left open all evening keeps its newest messages only (opening one shows the last ones anyway). */
	private static final int KEPT = 500;

	/** A new message at the end of a chat, the oldest ones dropped past KEPT. */
	private static void add(List<Message> chat, Message m) {
		if (chat.stream().noneMatch(x -> x.id() == m.id())) chat.add(m);
		while (chat.size() > KEPT) chat.remove(0);
	}

	public static boolean typing(String friendId) {
		return typingUntil.getOrDefault(friendId, 0L) > System.currentTimeMillis();
	}

	public static Friend friend(String id) {
		for (Friend f : friends) if (f.id().equals(id)) return f;
		return null;
	}

	// ---------- talking to the launcher ----------

	private static JsonObject request(String method, String path, JsonObject body, int timeoutSec) throws Exception {
		return request(method, path, body, timeoutSec, null);
	}

	/** Stands in for the launcher in the game test of its accounts (gets the path); null asks the real one. */
	public static volatile java.util.function.Function<String, JsonObject> fakeLauncher;

	private static JsonObject request(String method, String path, JsonObject body, int timeoutSec, String account) throws Exception {
		if (fakeLauncher != null) return fakeLauncher.apply(path);
		HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(URL + path))
			.timeout(Duration.ofSeconds(timeoutSec))
			.header("Authorization", "Bearer " + KEY)
			.header("Content-Type", "application/json");
		if (account != null) b.header("X-SlashClient-Account", account);
		if (!GAME.isEmpty()) b.header("X-SlashClient-Game", GAME);
		b.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(GSON.toJson(body)));
		HttpResponse<String> res = HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
		if (res.statusCode() != 200) throw new IllegalStateException("HTTP " + res.statusCode() + " " + res.body());
		return GSON.fromJson(res.body(), JsonObject.class);
	}

	/** A call to the SlashClient server through the launcher (the cosmetics menu); blocks, so not on the game's thread. */
	public static JsonObject api(String method, String path, JsonObject body) throws Exception {
		if (!available()) throw new IllegalStateException("no launcher");
		return request(method, path, body, 8);
	}

	/** Starts the background thread; does nothing when the launcher gave no bridge. */
	public static void start() {
		if (!available()) return;
		Thread t = new Thread(Social::run, "SlashClient friends");
		t.setDaemon(true);
		t.start();
	}

	private static void run() {
		int failures = 0;
		while (true) {
			try {
				if (!reachable) {
					// the game just started: the launcher still keeps its last events (friends coming online, playing,
					// messages) from before, which the lists below already show; replayed, they came back as old toasts
					if (seq == 0) seq = skipToNow();
					refreshState();
					if (signedIn) refreshFriends();
					// group chats and the clan (an older launcher has neither: nothing happens)
					if (signedIn) Groups.refresh();
					// communities (an older launcher or server has none: nothing happens)
					if (signedIn) Communities.refresh();
					// whether we share our position with friends (an older launcher or server: nothing happens)
					if (signedIn) FriendPositions.refresh();
					// messages the launcher took while it was away are not in the chats kept here: fetched again when shown
					forgetChats();
					Groups.forgetChats();
					Communities.forgetChats();
					missed = !connected;
					reachable = true;
					// the launcher may have restarted: it learns again which game is in use and what it shows
					sentFocused = null;
					sentShow = null;
					// only the first failure is logged, so say it works again (a server restart is a few failed tries)
					if (failures > 0) SlashHud.LOG.info("SlashClient: launcher bridge reachable again");
				}
				JsonObject res = request("GET", "/events?after=" + seq, null, 35);
				long newSeq = res.get("seq").getAsLong();
				// the launcher was restarted: its numbering starts again, so catch up from scratch
				if (newSeq < seq) reachable = false;
				seq = newSeq;
				for (JsonElement e : res.getAsJsonArray("events")) {
					// one event that cannot be handled (a refresh the server refused) does not lose the rest: they are not asked again
					try {
						handle(e.getAsJsonObject());
					} catch (Exception ex) {
						SlashHud.LOG.debug("SlashClient: launcher event: {}", ex.toString());
					}
				}
				failures = 0;
			} catch (Exception e) {
				reachable = false;
				if (failures++ == 0) SlashHud.LOG.info("SlashClient: launcher bridge not reachable: {}", e.toString());
				sleep(Math.min(30_000, 2_000L * failures));
			}
		}
	}

	// ---------- which game is in use (Discord shows one of them) ----------

	private static volatile Boolean sentFocused, sentShow;
	private static volatile boolean windowSending, windowUnsupported;

	/**
	 * Every tick: tells the launcher when this game's window comes into use and whether its status may show on
	 * Discord (the "Discord status" switch), so with two games Discord shows the one being played. An older
	 * launcher has no /window: asked once.
	 */
	private static volatile boolean notifyUnsupported;

	/**
	 * A notification on the desktop through the launcher (0.9.74+); an older launcher, or a game started without
	 * it, says nothing and is not asked again.
	 */
	public static void desktopNotify(String title, String text) {
		if (!reachable || notifyUnsupported) return;
		JsonObject body = new JsonObject();
		body.addProperty("title", title.length() > 100 ? title.substring(0, 100) : title);
		body.addProperty("body", text.length() > 200 ? text.substring(0, 200) : text);
		Thread.ofVirtual().start(() -> {
			try {
				request("POST", "/notify", body, 5);
			} catch (Exception e) {
				if (String.valueOf(e.getMessage()).startsWith("HTTP 404")) notifyUnsupported = true;
				SlashHud.LOG.debug("SlashClient: notify: {}", e.toString());
			}
		});
	}

	public static void windowTick(Minecraft mc) {
		if (GAME.isEmpty() || !reachable || windowSending || windowUnsupported) return;
		boolean focused = mc.isWindowActive();
		boolean show = SlashHud.config == null || SlashHud.config.discordStatus;
		if (!focused) sentFocused = false;
		boolean focusNews = focused && !Boolean.TRUE.equals(sentFocused);
		if (!focusNews && Boolean.valueOf(show).equals(sentShow)) return;
		JsonObject body = new JsonObject();
		if (focusNews) body.addProperty("focused", true);
		body.addProperty("show", show);
		windowSending = true;
		Thread.ofVirtual().start(() -> {
			try {
				request("POST", "/window", body, 5);
				if (focusNews) sentFocused = true;
				sentShow = show;
			} catch (Exception e) {
				if (String.valueOf(e.getMessage()).startsWith("HTTP 403") || String.valueOf(e.getMessage()).startsWith("HTTP 404")) windowUnsupported = true;
				SlashHud.LOG.debug("SlashClient: window: {}", e.toString());
			} finally {
				windowSending = false;
			}
		});
	}

	/** The launcher's newest event number, without its events (asking for events after any number it has answers at once). */
	private static long skipToNow() throws Exception {
		return request("GET", "/events?after=" + Long.MAX_VALUE, null, 5).get("seq").getAsLong();
	}

	private static void sleep(long ms) {
		try {
			Thread.sleep(ms);
		} catch (InterruptedException ignored) {
			Thread.currentThread().interrupt();
		}
	}

	/** The launcher sends screenshots to communities and shows their pictures (0.9.30+). */
	private static volatile boolean communityMedia;

	static boolean communityMedia() {
		return communityMedia;
	}

	private static void refreshState() throws Exception {
		JsonObject s = request("GET", "/state", null, 5);
		signedIn = s.has("signedIn") && s.get("signedIn").getAsBoolean();
		// older launchers do not say which events they pass on, and do not pass these on
		connected = !s.has("connected") || s.get("connected").isJsonNull() || s.get("connected").getAsBoolean();
		boolean passes = false;
		boolean media = false;
		if (s.has("events") && s.get("events").isJsonArray()) for (JsonElement e : s.getAsJsonArray("events")) {
			passes |= "cosmetics".equals(e.getAsString());
			// a launcher that passes on poll results also sends screenshots to communities (0.9.30+)
			media |= "community-poll".equals(e.getAsString());
		}
		communityMedia = media;
		if (!connected) missed = true;
		boolean was = cosmeticsEvents && reachable;
		// changes while the launcher was away did not come: the cosmetics menu asks for the catalog anew
		dev.slash3rss.slashclient.hud.cosmetics.CosmeticsScreen.catalogChanged();
		cosmeticsEvents = connected && passes;
		// connected again (launcher or server): changes made meanwhile did not come, so everyone in sight is asked about anew
		if (cosmeticsEvents && !was) dev.slash3rss.slashclient.hud.cosmetics.Cosmetics.missedChanges();
		JsonObject user = s.has("user") && s.get("user").isJsonObject() ? s.getAsJsonObject("user") : null;
		String before = myId;
		myId = user != null ? str(user, "id") : "";
		myName = user != null ? str(user, "name") : "";
		// launchers 0.9.59+ say the status set in them
		myStatus = str(s, "status");
		// signed out, or another account: nothing of the last one's stays on screen
		if (!signedIn || !before.isEmpty() && !myId.equals(before)) {
			friends = List.of();
			incoming = List.of();
			chats.clear();
			Groups.clear();
			Communities.clear();
			Party.clear();
			playing.clear();
			FriendStreams.clear();
			LanWorlds.clear();
			FriendSuggestions.clear();
			missed = true;
		}
	}

	static void refreshFriends() throws Exception {
		JsonObject res = request("GET", "/v1/friends", null, 8);
		List<Friend> list = new ArrayList<>();
		for (JsonElement el : res.getAsJsonArray("friends")) list.add(friendFrom(el.getAsJsonObject()));
		sort(list);
		friends = List.copyOf(list);
		// who asks to be a friend (the game's window answers them too)
		List<Request> asking = new ArrayList<>();
		if (res.has("incoming") && res.get("incoming").isJsonArray()) for (JsonElement el : res.getAsJsonArray("incoming")) {
			if (!el.isJsonObject()) continue;
			JsonObject o = el.getAsJsonObject();
			if (!str(o, "id").isEmpty()) asking.add(new Request(str(o, "id"), str(o, "name"), str(o, "handle")));
		}
		incoming = List.copyOf(asking);
		// who may join the player's world, and their own world open in another game
		if (bridged()) LanWorlds.fetch();
		// whoever is online or playing now is not news
		long now = System.currentTimeMillis();
		for (Friend f : list) playing.know(f.id(), f.status(), f.activity(), now);
	}

	/** Online first, then whoever wrote last, then by name. */
	private static void sort(List<Friend> list) {
		list.sort(Comparator.comparing((Friend f) -> "offline".equals(f.status()))
			.thenComparing(Comparator.comparingLong(Friend::lastMessageAt).reversed())
			.thenComparing(f -> f.name().toLowerCase()));
	}

	private static Friend friendFrom(JsonObject o) {
		JsonObject p = o.has("presence") && o.get("presence").isJsonObject() ? o.getAsJsonObject("presence") : new JsonObject();
		LanWorlds.from(str(o, "id"), p);
		// live on Twitch or Kick (servers 0.9.24+): the LIVE badge
		FriendStreams.fromFriend(str(o, "id"), o);
		// their face next to the server they play on, in the server list
		dev.slash3rss.slashclient.hud.servers.ServerFriends.avatarFrom(str(o, "id"), str(o, "avatar"));
		JsonObject a = p.has("activity") && p.get("activity").isJsonObject() ? p.getAsJsonObject("activity") : null;
		detailFrom(str(o, "id"), a);
		return new Friend(str(o, "id"), str(o, "name"), str(o, "handle"), p.has("status") ? str(p, "status") : "offline",
			a != null ? str(a, "kind") : "", a != null ? str(a, "server") : "",
			o.has("unread") ? o.get("unread").getAsInt() : 0, o.has("lastMessageAt") ? o.get("lastMessageAt").getAsLong() : 0,
			o.has("muted") && o.get("muted").isJsonPrimitive() && o.get("muted").getAsBoolean());
	}

	/** When each invite (by its message's id) runs out; none: it does not (a server before 0.9.25). */
	private static final Map<Long, Long> inviteExpiry = new ConcurrentHashMap<>();

	/** An invite whose time is up: no Join any more. */
	public static boolean inviteExpired(Message m) {
		Long at = inviteExpiry.get(m.id());
		return at != null && System.currentTimeMillis() >= at;
	}

	public static void inviteExpiresForTest(long id, long at) {
		inviteExpiry.put(id, at);
	}

	private static Message messageFrom(JsonObject o) {
		JsonObject inv = o.has("invite") && o.get("invite").isJsonObject() ? o.getAsJsonObject("invite") : null;
		if (inv != null && longOf(inv, "expiresAt") > 0) inviteExpiry.put(o.get("id").getAsLong(), longOf(inv, "expiresAt"));
		JsonObject wp = o.has("waypoint") && o.get("waypoint").isJsonObject() ? o.getAsJsonObject("waypoint") : null;
		Image image = imageFrom(o);
		return new Message(o.get("id").getAsLong(), str(o, "from"), str(o, "to"), str(o, "text"), o.get("at").getAsLong(),
			o.has("readAt") && !o.get("readAt").isJsonNull(), inv == null ? "" : str(inv, "server"), inv == null ? "" : str(inv, "version"),
			inv == null ? "" : str(inv, "party"), wp == null ? null : SharedWaypoints.Shared.from(wp), image, longOf(o, "editedAt"), bool(o, "deleted"));
	}

	static long longOf(JsonObject o, String key) {
		return o.has(key) && o.get(key).isJsonPrimitive() ? o.get(key).getAsLong() : 0;
	}

	static boolean bool(JsonObject o, String key) {
		return o.has(key) && o.get(key).isJsonPrimitive() && o.get(key).getAsBoolean();
	}

	/** A message's picture (direct or group), as the launcher opened it; null when it has none. */
	static Image imageFrom(JsonObject o) {
		JsonObject img = o.has("image") && o.get("image").isJsonObject() ? o.getAsJsonObject("image") : null;
		return img == null || str(img, "id").isEmpty() ? null : new Image(str(img, "id"), num(img, "w"), num(img, "h"), img.has("unreadable") && img.get("unreadable").getAsBoolean());
	}

	private static int num(JsonObject o, String key) {
		return o.has(key) && o.get(key).isJsonPrimitive() ? o.get(key).getAsInt() : 0;
	}

	static String str(JsonObject o, String key) {
		return o.has(key) && !o.get(key).isJsonNull() ? o.get(key).getAsString() : "";
	}

	private static void handle(JsonObject e) throws Exception {
		switch (str(e, "type")) {
			case "message" -> {
				Message m = messageFrom(e.getAsJsonObject("message"));
				// who we are not known yet (the game just started): ask first, or our own message would look like someone else's
				if (myId.isEmpty()) {
					try {
						refreshState();
					} catch (Exception ex) {
						SlashHud.LOG.debug("SlashClient: friends: {}", ex.toString());
					}
				}
				// still not known who we are: our own message (sent from the launcher or the phone) must not look like
				// someone else's – no unread count, no toast; the chat shows it once it is opened
				if (myId.isEmpty()) return;
				String other = m.from().equals(myId) ? m.to() : m.from();
				List<Message> chat = chats.get(other);
				if (chat != null) add(chat, m);
				if (m.from().equals(myId)) return;
				typingUntil.remove(other);
				// a shared waypoint goes into the waypoints (or waits) even with the chat open
				if (m.waypoint() != null && other.equals(viewing)) {
					Friend f = friend(other);
					SharedWaypoints.received(m, f != null ? f.name() : "?");
				}
				if (other.equals(viewing)) markRead(other);
				else {
					// a friend this game does not know yet (the list is from before they were added, or not loaded): the list anew
					if (friend(other) == null) {
						try {
							refreshFriends();
						} catch (Exception ex) {
							SlashHud.LOG.debug("SlashClient: friends: {}", ex.toString());
						}
					}
					bump(other, 1, m.at());
					Friend f = friend(other);
					// muted: the message waits on the list (a waypoint among the received ones), without a toast
					if (m.waypoint() != null) SharedWaypoints.received(m, f != null ? f.name() : "?", f != null && f.muted());
					else if (f == null || f.muted()) return;
					else if (m.image() != null) toastFrom(f, Component.translatable("slashclient-hud.picture.toast").getString());
					else if (!m.party().isEmpty()) toastFrom(f, Component.translatable("slashclient-hud.party.toast", m.invite()).getString(), FriendToast.Kind.INVITE);
					else if (!m.invite().isEmpty()) toastFrom(f, Component.translatable("slashclient-hud.invite.toast", m.invite()).getString(), FriendToast.Kind.INVITE);
					else toastFrom(f, ChatGifs.shown(m.text()));
				}
			}
			case "presence" -> {
				String id = str(e, "id");
				JsonObject p = e.getAsJsonObject("presence");
				LanWorlds.from(id, p);
				JsonObject a = p.has("activity") && p.get("activity").isJsonObject() ? p.getAsJsonObject("activity") : null;
				String status = str(p, "status"), kind = a != null ? str(a, "kind") : "", server = a != null ? str(a, "server") : "";
				detailFrom(id, "offline".equals(status) ? null : a);
				List<Friend> list = new ArrayList<>();
				for (Friend f : friends) list.add(f.id().equals(id) ? f.with(status, kind, server, f.unread(), f.lastMessageAt()) : f);
				sort(list);
				friends = List.copyOf(list);
				Friend f = friend(id);
				FriendActivity.News news = playing.update(id, status, kind, server, System.currentTimeMillis());
				if (news != null && f != null && !f.muted()) playingToast(f, news);
			}
			// a friend's position on the same server (the minimap), or that they stopped sharing it
			case "friend-position" -> FriendPositions.onEvent(e);
			case "lan-own", "lan-ask", "lan-failed" -> LanWorlds.onEvent(e);
			case "party" -> {
				if (e.has("party") && e.get("party").isJsonObject()) Party.onEvent(e.getAsJsonObject("party"));
			}
			// a friend went live on Twitch or Kick (a toast when the server says it is news), changed the title, or ended
			case "stream" -> FriendStreams.onEvent(e);
			// edited or deleted (here, in the launcher or another game): only the new version, no toast
			case "message-edit", "message-delete" -> {
				if (e.has("message") && e.get("message").isJsonObject()) replaced(messageFrom(e.getAsJsonObject("message")));
			}
			// group chats and the clan
			case "groups", "group-message", "clan", "group-message-edit", "group-message-delete" -> Groups.onEvent(e);
			// communities: the list, their chat, and news (invited, accepted, kicked…)
			case "communities", "community-message", "community-message-edit", "community-message-delete", "community", "community-reaction", "community-pin", "community-poll" -> Communities.onEvent(e);
			case "typing" -> typingUntil.put(str(e, "from"), System.currentTimeMillis() + 6_000);
			// read on another device of ours (the launcher, the phone): no longer unread in the game
			case "read" -> {
				if (myId.isEmpty() || !myId.equals(str(e, "by"))) break;
				if (e.has("group")) Groups.bump(str(e, "group"), 0, 0);
				else if (e.has("channel")) Communities.read(str(e, "community"), str(e, "channel"));
				else if (e.has("with")) bump(str(e, "with"), 0, 0);
			}
			// "Join" on a friend's invite in the launcher while this game runs
			case "join" -> {
				if (e.has("lan") && e.get("lan").isJsonObject()) joinLan(str(e, "server"), str(e.getAsJsonObject("lan"), "host"), str(e.getAsJsonObject("lan"), "name"));
				else join(str(e, "server"));
			}
			// someone in sight changed what they wear (in the launcher, on the website or in their game's menu)
			case "cosmetics" -> dev.slash3rss.slashclient.hud.cosmetics.Cosmetics.live(e);
			case "emote" -> {
				try {
					dev.slash3rss.slashclient.hud.cosmetics.Cosmetics.show(java.util.UUID.fromString(str(e, "uuid")), str(e, "emote"));
				} catch (IllegalArgumentException ignored) {
					// not a uuid: nothing to show it on
				}
			}
			// someone with SlashClient sprayed on a block where we may see it
			case "spray" -> dev.slash3rss.slashclient.hud.cosmetics.Sprays.received(e);
			// a SlashClient achievement unlocked (play streak, hours…): "Achievement unlocked" and its name, with the reward
			case "achievement" -> {
				// it may have given an item: the cosmetics menu asks for the catalog anew
				dev.slash3rss.slashclient.hud.cosmetics.CosmeticsScreen.catalogChanged();
				// "quiet": one of several unlocked at once; the 'achievements-summary' after them makes the toast
				if (e.has("achievement") && e.get("achievement").isJsonObject() && !quiet(e) && !quiet(e.getAsJsonObject("achievement")))
					achievement(e.getAsJsonObject("achievement"));
			}
			// several at once (e.g. earned before the server counted them): one toast for all, with the Sparks they paid
			case "achievements-summary" -> achievementsSummary(num(e, "count"), num(e, "sparks"));
			// a daily or weekly challenge completed (server 0.9.36+): its name and the Sparks it paid
			case "challenge" -> {
				if (e.has("challenge") && e.get("challenge").isJsonObject()) challenge(e.getAsJsonObject("challenge"));
			}
			// all of a day's or a week's challenges done: the bonus
			case "challenges-bonus" -> challengesBonus("weekly".equals(str(e, "period")), num(e, "sparks"));
			// the Sparks balance changed (an achievement, a purchase, an admin): the cosmetics menu shows it
			case "wallet" -> dev.slash3rss.slashclient.hud.cosmetics.CosmeticsScreen.walletChanged(num(e, "balance"));
			case "friends" -> {
				refreshFriends();
				// a new friend or request: no longer a suggestion
				if (!FriendSuggestions.list().isEmpty()) FriendSuggestions.refresh(true);
				if (e.has("request") && e.get("request").isJsonObject()) toastAs(FriendToast.Kind.INVITE, str(e.getAsJsonObject("request"), "name"), Component.translatable("slashclient-hud.friends.invite").getString());
			}
			case "state" -> {
				// lost and back again before this was read: the launcher's own word for it, not only how it is now
				if (e.has("state") && e.get("state").isJsonObject() && e.getAsJsonObject("state").has("connected") && !bool(e.getAsJsonObject("state"), "connected")) missed = true;
				refreshState();
				if (signedIn) refreshFriends();
				if (signedIn) Groups.refresh();
				if (signedIn) Communities.refresh();
				if (signedIn && missed && connected) {
					missed = false;
					forgetChats();
					Groups.forgetChats();
					Communities.forgetChats();
					FriendPositions.refresh();
					Party.refresh();
				}
			}
			default -> {}
		}
	}

	/** For the in-game test: an event as if it came from the launcher. */
	public static void eventForTest(JsonObject e) throws Exception {
		handle(e);
	}

	private static void bump(String friendId, int unread, long at) {
		List<Friend> list = new ArrayList<>();
		for (Friend f : friends) {
			list.add(f.id().equals(friendId) ? f.with(f.status(), f.activity(), f.server(), unread == 0 ? 0 : f.unread() + unread, Math.max(f.lastMessageAt(), at)) : f);
		}
		sort(list);
		friends = List.copyOf(list);
	}

	/** "Achievement unlocked" with its name in the game's language, and the cosmetic it gives (the server's 'achievement' event). */
	public static void achievement(JsonObject a) {
		boolean polish = Minecraft.getInstance().options.languageCode.startsWith("pl");
		String name = str(a, polish ? "name" : "nameEn");
		JsonObject reward = a.has("reward") && a.get("reward").isJsonObject() ? a.getAsJsonObject("reward") : null;
		// a cape says so; another item (the admin may pick any) is "a new cosmetic"
		String text = reward == null ? name : Component.translatable("cape".equals(str(reward, "slot")) || str(reward, "slot").isEmpty()
			? "slashclient-hud.achievement.reward" : "slashclient-hud.achievement.rewardItem", name).getString();
		// the Sparks it paid on a line of their own (servers before 0.9.22 pay none)
		int sparks = num(a, "sparks");
		toast(Component.translatable("slashclient-hud.achievement.unlocked").getString(), text, "m-advancements",
			sparks > 0 ? "+" + dev.slash3rss.slashclient.hud.cosmetics.Sparks.format(sparks) : null);
	}

	/** "Daily challenge completed", its name in the game's language and the Sparks it paid (the server's 'challenge' event). */
	public static void challenge(JsonObject c) {
		boolean polish = Minecraft.getInstance().options.languageCode.startsWith("pl");
		String name = str(c, polish ? "name" : "nameEn");
		if (name.isEmpty()) name = str(c, "name");
		int sparks = num(c, "sparks");
		toast(Component.translatable("weekly".equals(str(c, "period")) ? "slashclient-hud.challenge.doneWeekly" : "slashclient-hud.challenge.done").getString(), name, "m-advancements",
			sparks > 0 ? "+" + dev.slash3rss.slashclient.hud.cosmetics.Sparks.format(sparks) : null);
	}

	/** "All of today's challenges done!" and the bonus (the server's 'challenges-bonus' event). */
	public static void challengesBonus(boolean weekly, int sparks) {
		toast(Component.translatable(weekly ? "slashclient-hud.challenge.bonusWeekly" : "slashclient-hud.challenge.bonus").getString(),
			Component.translatable("slashclient-hud.challenge.bonusHint").getString(), "m-advancements",
			sparks > 0 ? "+" + dev.slash3rss.slashclient.hud.cosmetics.Sparks.format(sparks) : null);
	}

	/** Marked "quiet": shown by the summary that follows (on the event or on the achievement in it). */
	private static boolean quiet(JsonObject o) {
		return o.has("quiet") && o.get("quiet").isJsonPrimitive() && o.get("quiet").getAsBoolean();
	}

	/** "5 achievements unlocked", where to spend them, and "+320 Sparks" (the server's 'achievements-summary' event). */
	public static void achievementsSummary(int count, int sparks) {
		toast(Component.translatable("slashclient-hud.achievement.summary", count).getString(),
			Component.translatable("slashclient-hud.achievement.summaryHint", dev.slash3rss.slashclient.hud.cosmetics.Sparks.name()).getString(), "m-advancements",
			sparks > 0 ? "+" + dev.slash3rss.slashclient.hud.cosmetics.Sparks.format(sparks) : null);
	}

	// ---------- friends starting to play, muted friends ----------

	/** Who started playing: toasts only for news, not for reconnects. */
	private static final FriendActivity playing = new FriendActivity();

	/** "Ala is playing on skyup.pl" / "Ala is online now". */
	private static void playingToast(Friend f, FriendActivity.News news) {
		String text = !news.playing() ? Component.translatable("slashclient-hud.playing.online").getString()
			: news.server().isEmpty() ? Component.translatable("slashclient-hud.playing.world").getString()
			: Component.translatable("slashclient-hud.playing.server", news.server()).getString();
		toastFrom(f, text, news.playing() ? FriendToast.Kind.PLAYING : FriendToast.Kind.ONLINE);
	}

	/** For the in-game test: a status as if it came from the launcher, with the toast it makes. */
	public static FriendActivity.News presenceForTest(String id, String status, String kind, String server, long now) {
		List<Friend> list = new ArrayList<>();
		for (Friend f : friends) list.add(f.id().equals(id) ? f.with(status, kind, server, f.unread(), f.lastMessageAt()) : f);
		friends = List.copyOf(list);
		Friend f = friend(id);
		FriendActivity.News news = playing.update(id, status, kind, server, now);
		if (news != null && f != null && !f.muted()) playingToast(f, news);
		return news;
	}

	/** For the in-game test: the friends list as just loaded. */
	public static void knowForTest(long now) {
		for (Friend f : friends) playing.know(f.id(), f.status(), f.activity(), now);
	}

	/** Mutes (or unmutes) a friend, on the account: the launcher and other games follow. */
	public static void mute(String friendId, boolean muted) {
		// at once on screen; the server's answer (and its 'friends' event) confirms it
		setMuted(friendId, muted);
		if (!bridged()) return;
		JsonObject body = new JsonObject();
		body.addProperty("muted", muted);
		Thread.ofVirtual().start(() -> {
			try {
				request("POST", "/v1/friends/" + friendId + "/mute", body, 8);
				refreshFriends();
			} catch (Exception e) {
				setMuted(friendId, !muted);
				toast(Component.translatable("slashclient-hud.mute.failed").getString(), errorText(e), "info");
			}
		});
	}

	private static void setMuted(String friendId, boolean muted) {
		List<Friend> list = new ArrayList<>();
		for (Friend f : friends) list.add(f.id().equals(friendId) ? new Friend(f.id(), f.name(), f.handle(), f.status(), f.activity(), f.server(), f.unread(), f.lastMessageAt(), muted) : f);
		friends = List.copyOf(list);
	}

	// ---------- pictures in the chat ----------

	/**
	 * Sends a screenshot to a friend. The launcher checks it is one of a profile's screenshots,
	 * encrypts it and sends it; the message shows when the server confirms it.
	 */
	public static void sendImage(String friendId, java.io.File png, Runnable sent) {
		sendImage(friendId, null, png, sent);
	}

	/** The same to a group (or the clan's) chat: the launcher encrypts it for the members. */
	public static void sendGroupImage(String groupId, java.io.File png) {
		sendImage(null, groupId, png, null);
	}

	private static void sendImage(String friendId, String groupId, java.io.File png, Runnable sent) {
		JsonObject body = new JsonObject();
		if (groupId != null) body.addProperty("group", groupId);
		else body.addProperty("friend", friendId);
		body.addProperty("path", png.getAbsolutePath());
		Thread.ofVirtual().start(() -> {
			try {
				if (!bridged()) throw new IllegalStateException("no launcher");
				JsonObject res = request("POST", "/chat/image", body, 60);
				if (groupId != null) {
					Groups.added(Groups.messageFrom(res.getAsJsonObject("message")));
					return;
				}
				Message m = messageFrom(res.getAsJsonObject("message"));
				add(chats.computeIfAbsent(friendId, k -> new CopyOnWriteArrayList<>()), m);
				bump(friendId, 0, m.at());
				if (sent != null) Minecraft.getInstance().execute(sent);
			} catch (Exception e) {
				String msg = e.getMessage() == null ? "" : e.getMessage();
				String key = msg.contains("no_keys") ? "slashclient-hud.picture.noKeys" : msg.contains("image_quota") ? "slashclient-hud.picture.quota"
					: msg.contains("chat_media_full") ? "slashclient-hud.picture.chatFull" : msg.contains("chat_media_daily") ? "slashclient-hud.picture.chatDaily"
					: msg.contains("too_large") ? "slashclient-hud.picture.tooLarge" : "slashclient-hud.picture.failed";
				// too many in a row: how long to wait
				toast(Component.translatable("slashclient-hud.picture.notSent").getString(), msg.contains("slow_down") ? errorText(e) : Component.translatable(key).getString(), "info");
			}
		});
	}

	/** A picture from the chat as PNG bytes (the launcher downloads and decrypts it); blocks. */
	static byte[] imageBytes(String imageId) {
		if (!bridged()) throw new IllegalStateException("no launcher");
		try {
			HttpRequest req = HttpRequest.newBuilder(URI.create(URL + "/chat/image/" + imageId))
				.timeout(Duration.ofSeconds(30)).header("Authorization", "Bearer " + KEY).GET().build();
			HttpResponse<byte[]> res = HTTP.send(req, HttpResponse.BodyHandlers.ofByteArray());
			if (res.statusCode() != 200) throw new IllegalStateException("HTTP " + res.statusCode());
			return res.body();
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw new IllegalStateException(e);
		} catch (java.io.IOException e) {
			throw new IllegalStateException(e);
		}
	}

	/** A GIF's still frame from the chat, through the launcher (which asks the server or the CDN, as the server says); blocks. */
	static byte[] gifStillBytes(String url) {
		if (!bridged() || !ChatGifs.cdn(url)) throw new IllegalStateException("no launcher");
		try {
			HttpRequest req = HttpRequest.newBuilder(URI.create(URL + "/gif/still?u=" + java.net.URLEncoder.encode(url, java.nio.charset.StandardCharsets.UTF_8)))
				.timeout(Duration.ofSeconds(30)).header("Authorization", "Bearer " + KEY).GET().build();
			HttpResponse<byte[]> res = HTTP.send(req, HttpResponse.BodyHandlers.ofByteArray());
			if (res.statusCode() != 200) throw new IllegalStateException("HTTP " + res.statusCode());
			return res.body();
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw new IllegalStateException(e);
		} catch (java.io.IOException e) {
			throw new IllegalStateException(e);
		}
	}

	/** A call to the launcher's own bridge (not the server's API), for the other social classes; blocks. */
	static JsonObject call(String method, String path, JsonObject body, int timeoutSec) throws Exception {
		return request(method, path, body, timeoutSec);
	}

	/** A picture from a community's chat as PNG bytes (the launcher fetches it; not encrypted); blocks. */
	static byte[] communityImageBytes(String communityId, String imageId) {
		if (!bridged() || !communityId.matches("[\\w-]{1,32}") || !imageId.matches("[\\w-]{22}")) throw new IllegalStateException("no launcher");
		try {
			HttpRequest req = HttpRequest.newBuilder(URI.create(URL + "/community/image/" + communityId + "/" + imageId))
				.timeout(Duration.ofSeconds(30)).header("Authorization", "Bearer " + KEY).GET().build();
			HttpResponse<byte[]> res = HTTP.send(req, HttpResponse.BodyHandlers.ofByteArray());
			if (res.statusCode() != 200) throw new IllegalStateException("HTTP " + res.statusCode());
			return res.body();
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw new IllegalStateException(e);
		} catch (java.io.IOException e) {
			throw new IllegalStateException(e);
		}
	}

	/** A clan's ("clan") or a community's ("community") logo as PNG bytes; blocks. */
	static byte[] logoBytes(String kind, String id, long version) {
		if (!bridged() || !id.matches("[\\w-]{1,32}")) throw new IllegalStateException("no launcher");
		try {
			HttpRequest req = HttpRequest.newBuilder(URI.create(URL + "/" + kind + "/logo/" + id + "?v=" + version))
				.timeout(Duration.ofSeconds(15)).header("Authorization", "Bearer " + KEY).GET().build();
			HttpResponse<byte[]> res = HTTP.send(req, HttpResponse.BodyHandlers.ofByteArray());
			if (res.statusCode() != 200) throw new IllegalStateException("HTTP " + res.statusCode());
			return res.body();
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw new IllegalStateException(e);
		} catch (java.io.IOException e) {
			throw new IllegalStateException(e);
		}
	}

	/** How many toasts were shown (for the in-game test). */
	private static volatile int toasts;

	public static int toastsForTest() {
		return toasts;
	}

	/** "Nie przeszkadzać" set in the launcher: toasts from friends and communities keep quiet, as set (the game's own do not). */
	public static boolean doNotDisturb() {
		return "busy".equals(myStatus);
	}

	/** For the test: the status as the launcher would say it. */
	public static void statusForTest(String status) {
		myStatus = status;
	}

	/** The notifications' sound, when one is set (none by default), at their volume. */
	static void ring(Minecraft mc) {
		var c = dev.slash3rss.slashclient.hud.SlashHud.config;
		if (c == null || "none".equals(c.toastSound)) return;
		mc.execute(() -> dev.slash3rss.slashclient.hud.chat.ChatTabs.playSound(mc, c.toastSound, c.toastVolume));
	}

	/** In SlashClient's own look; `icon` instead of the initial when it is not from a person. */
	public static void toast(String title, String text, String icon) {
		toast(title, text, icon, null);
	}

	/** From a friend: with their face. */
	static void toastFrom(Friend f, String text) {
		toastFrom(f, text, FriendToast.Kind.MESSAGE);
	}

	/** From a friend, in the colour of what it is about (online, playing, live, an invite). */
	static void toastFrom(Friend f, String text, FriendToast.Kind kind) {
		if (!kind.wanted()) return;
		toasts++;
		Minecraft mc = Minecraft.getInstance();
		mc.execute(() -> dev.slash3rss.slashclient.hud.Compat.toasts(mc).addToast(new FriendToast(f.name(), text, null, null, f.id(), kind)));
		ring(mc);
	}

	/** Not from a friend's face, in a kind's colour (a request from someone not a friend yet). */
	static void toastAs(FriendToast.Kind kind, String title, String text) {
		if (!kind.wanted()) return;
		toasts++;
		Minecraft mc = Minecraft.getInstance();
		mc.execute(() -> dev.slash3rss.slashclient.hud.Compat.toasts(mc).addToast(new FriendToast(title, text, null, null, null, kind)));
		ring(mc);
	}

	/** With a third line in gold for Sparks paid (null: none). */
	static void toast(String title, String text, String icon, String sparks) {
		if (!FriendToast.Kind.of(icon).wanted()) return;
		toasts++;
		Minecraft mc = Minecraft.getInstance();
		mc.execute(() -> dev.slash3rss.slashclient.hud.Compat.toasts(mc).addToast(new FriendToast(title, text, icon, sparks)));
		ring(mc);
	}

	// ---------- actions from the screens (off the render thread) ----------

	/** Loads the newest messages with a friend once; later ones come as events. */
	public static void open(String friendId) {
		viewing = friendId;
		// the chat is there (empty) before its history comes, so a message arriving meanwhile is kept, not lost
		List<Message> chat = new CopyOnWriteArrayList<>();
		boolean first = chats.putIfAbsent(friendId, chat) == null;
		Thread.ofVirtual().start(() -> {
			try {
				if (first) {
					JsonObject res = request("GET", "/v1/messages/" + friendId + "?limit=50", null, 8);
					List<Message> older = new ArrayList<>();
					for (JsonElement el : res.getAsJsonArray("messages")) {
						Message m = messageFrom(el.getAsJsonObject());
						if (chat.stream().noneMatch(x -> x.id() == m.id())) older.add(m);
					}
					// how long our messages may be edited (servers before 0.9.23 say nothing: no editing or deleting)
					editWindowMs = longOf(res, "editWindowMs");
					chat.addAll(0, older);
				}
				markRead(friendId);
			} catch (Exception e) {
				// asked again the next time it opens
				if (first) chats.remove(friendId, chat);
				SlashHud.LOG.warn("SlashClient: messages: {}", e.toString());
			}
		});
	}

	/** The kept chats dropped (the launcher came back); the one on screen is fetched again. */
	private static void forgetChats() {
		chats.clear();
		String v = viewing;
		if (v != null) open(v);
	}

	private static void markRead(String friendId) {
		Thread.ofVirtual().start(() -> {
			try {
				request("POST", "/v1/messages/" + friendId + "/read", null, 5);
				bump(friendId, 0, 0);
			} catch (Exception ignored) {
				// shows as unread a little longer; harmless
			}
		});
	}

	/** Chats read a moment ago whose request is still to go (its path). */
	private static final java.util.Set<String> reading = java.util.concurrent.ConcurrentHashMap.newKeySet();

	/** Tells the server a group or channel was read, so the launcher and phone drop their badge; messages coming in a row go in one request. */
	static void sendRead(String path) {
		if (!reading.add(path)) return;
		Thread.ofVirtual().start(() -> {
			try {
				Thread.sleep(300);
				// what comes from now on needs a request of its own
				reading.remove(path);
				api("POST", path, null);
			} catch (Exception ignored) {
				// shows as unread a little longer; harmless
			}
		});
	}

	/** Sends a message; it shows up when the server confirms it (the "message" event). */
	public static void send(String friendId, String text) {
		String t = text.strip();
		if (t.isEmpty()) return;
		JsonObject body = new JsonObject();
		body.addProperty("text", t.length() > 2000 ? t.substring(0, 2000) : t);
		Thread.ofVirtual().start(() -> {
			try {
				JsonObject res = request("POST", "/v1/messages/" + friendId, body, 8);
				Message m = messageFrom(res.getAsJsonObject("message"));
				add(chats.computeIfAbsent(friendId, k -> new CopyOnWriteArrayList<>()), m);
				bump(friendId, 0, m.at());
			} catch (Exception e) {
				toast(Component.translatable("slashclient-hud.friends.notSent").getString(), errorText(e), "info");
			}
		});
	}

	// ---------- editing and deleting messages (servers 0.9.23+) ----------

	/** How long our messages may be edited, from the server with the history (0: an older server, no editing or deleting). */
	private static volatile long editWindowMs;

	public static long editWindowMs() {
		return editWindowMs;
	}

	/** Our own plain text, within the window. */
	public static boolean canEdit(Message m) {
		return editWindowMs > 0 && m.from().equals(myId) && m.plainText() && System.currentTimeMillis() - m.at() < editWindowMs;
	}

	/** Our own, any time (in direct messages nobody else's). */
	public static boolean canDelete(Message m) {
		return editWindowMs > 0 && m.from().equals(myId) && !m.deleted();
	}

	/** A message's new version (edited or deleted) in its conversation. */
	static void replaced(Message m) {
		String other = m.from().equals(myId) ? m.to() : m.from();
		List<Message> chat = chats.get(other);
		if (chat == null) return;
		for (int i = 0; i < chat.size(); i++) {
			Message old = chat.get(i);
			// the server's edit does not repeat the picture; a deleted message has none any more
			if (old.id() == m.id()) chat.set(i, !m.deleted() && m.image() == null && old.image() != null
				? new Message(m.id(), m.from(), m.to(), m.text(), m.at(), m.read(), m.invite(), m.inviteVersion(), m.party(), m.waypoint(), old.image(), m.editedAt(), false) : m);
		}
	}

	/** The new text of our message; the launcher encrypts it like a new one. */
	public static void edit(String friendId, long id, String text) {
		String t = text.strip();
		if (t.isEmpty()) return;
		JsonObject body = new JsonObject();
		body.addProperty("text", t.length() > 2000 ? t.substring(0, 2000) : t);
		Thread.ofVirtual().start(() -> {
			try {
				replaced(messageFrom(request("POST", "/v1/messages/" + friendId + "/" + id + "/edit", body, 8).getAsJsonObject("message")));
			} catch (Exception e) {
				toast(Component.translatable("slashclient-hud.message.notEdited").getString(), errorText(e), "info");
			}
		});
	}

	/** Takes our message back, for both of us. */
	public static void delete(String friendId, long id) {
		Thread.ofVirtual().start(() -> {
			try {
				replaced(messageFrom(request("DELETE", "/v1/messages/" + friendId + "/" + id, null, 8).getAsJsonObject("message")));
			} catch (Exception e) {
				toast(Component.translatable("slashclient-hud.message.notDeleted").getString(), errorText(e), "info");
			}
		});
	}

	/** For the in-game test: how long messages may be edited, as a server would say. */
	public static void editWindowForTest(long ms) {
		editWindowMs = ms;
	}

	/**
	 * What went wrong, in the game's language where we know the server's code: too many messages in a
	 * row ("slow_down:5", the seconds to wait), an edit too late or not ours; else ErrorText's words (never the raw answer).
	 */
	public static String errorText(Exception e) {
		String msg = e.getMessage() == null ? "" : e.getMessage();
		java.util.regex.Matcher slow = java.util.regex.Pattern.compile("slow_down(?::(\\d+))?").matcher(msg);
		if (slow.find()) return Component.translatable("slashclient-hud.message.slowDown", slow.group(1) == null ? "5" : slow.group(1)).getString();
		// a community channel's slow mode (server 0.9.27+): "slow_mode:30"
		java.util.regex.Matcher slowMode = java.util.regex.Pattern.compile("slow_mode(?::(\\d+))?").matcher(msg);
		if (slowMode.find()) return Component.translatable("slashclient-hud.communities.slowMode", slowMode.group(1) == null ? "?" : slowMode.group(1)).getString();
		if (msg.contains("community_muted")) return Component.translatable("slashclient-hud.communities.mutedShort").getString();

		for (String code : List.of("edit_expired", "not_editable", "not_author", "not_allowed")) {
			if (msg.contains(code)) return Component.translatable("slashclient-hud.message." + code).getString();
		}
		return dev.slash3rss.slashclient.hud.ErrorText.of(e);
	}

	// ---------- worlds opened to LAN, for friends anywhere ----------

	/** The LAN port this game told the launcher, or -1; with what it said about the world, and when it last looked. */
	private static volatile int lanPort = -1;
	private static String lanSaid = "";
	private static long lanLooked;

	/** The friend's world is open: they can be joined from the friends list. */
	public static boolean lanOpen(String friendId) {
		return LanWorlds.open(friendId);
	}

	/** This game's own world is open to friends. */
	public static boolean hosting() {
		return lanPort > 0;
	}

	/**
	 * Each second: is this game's world open to LAN ("Open to LAN" in the pause menu)? The
	 * launcher is told the port, the world's name and its players, and friends can join through SlashClient
	 * from anywhere. Also in the menus, so a world just left is closed for them at once.
	 */
	public static void watchLan(Minecraft mc) {
		long now = System.currentTimeMillis();
		if (!bridged() || now - lanLooked < 1000) return;
		lanLooked = now;
		var server = mc.getSingleplayerServer();
		int port = server != null && server.isPublished() ? server.getPort() : -1;
		JsonObject body = new JsonObject();
		if (port > 0) {
			body.addProperty("port", port);
			body.addProperty("name", server.getWorldData().getLevelName());
			body.addProperty("players", server.getPlayerCount());
			body.addProperty("max", server.getMaxPlayers());
			body.addProperty("version", LanWorlds.gameVersion());
		} else body.add("port", com.google.gson.JsonNull.INSTANCE);
		if (port == lanPort && (port <= 0 || body.toString().equals(lanSaid))) return;
		boolean opened = port > 0 && lanPort <= 0;
		lanPort = port;
		lanSaid = body.toString();
		if (port <= 0) LanWorlds.closed();
		Thread.ofVirtual().start(() -> {
			try {
				request("POST", "/lan/host", body, 5);
				if (!opened || !signedIn) return;
				// nobody may join: nothing to say
				if (LanWorlds.fetchNow() && "off".equals(LanWorlds.rules().mode())) return;
				toast(Component.translatable("slashclient-hud.lan.open").getString(), Component.translatable("slashclient-hud.lan.openHint").getString(), "world");
			} catch (Exception e) {
				SlashHud.LOG.info("SlashClient: LAN for friends: {}", e.toString());
			}
		});
	}

	/** Joins a friend's LAN world: the launcher opens a way there on this computer. */
	public static void joinLan(String friendId) {
		String name = LanWorlds.nameOf(friendId);
		JsonObject body = new JsonObject();
		body.addProperty("host", friendId);
		Thread.ofVirtual().start(() -> {
			try {
				JsonObject res = request("POST", "/lan/join", body, 10);
				joinLan("127.0.0.1:" + res.get("port").getAsInt(), friendId, name);
			} catch (Exception e) {
				toast(Component.translatable("slashclient-hud.lan.failed").getString(), errorText(e), "info");
			}
		});
	}

	// ---------- "join me" invites ----------

	/** The multiplayer server this game is on, or null (singleplayer, menu, LAN). */
	public static String currentServer() {
		Minecraft mc = Minecraft.getInstance();
		var server = mc.getCurrentServer();
		return server == null || mc.isLocalServer() || server.isLan() ? null : server.ip;
	}

	/** Invites a friend to the server this game is on. */
	public static void invite(String friendId) {
		String server = currentServer();
		if (server == null) return;
		JsonObject body = new JsonObject();
		body.addProperty("server", server.toLowerCase(java.util.Locale.ROOT));
		body.addProperty("version", net.minecraft.SharedConstants.getCurrentVersion().name());
		Thread.ofVirtual().start(() -> {
			try {
				JsonObject res = request("POST", "/v1/invites/" + friendId, body, 8);
				Message m = messageFrom(res.getAsJsonObject("message"));
				add(chats.computeIfAbsent(friendId, k -> new CopyOnWriteArrayList<>()), m);
				bump(friendId, 0, m.at());
			} catch (Exception e) {
				toast(Component.translatable("slashclient-hud.friends.notSent").getString(), errorText(e), "info");
			}
		});
	}

	/** An emote to launcher players around (through the launcher, which knows the account). */
	public static void emote(java.util.UUID player, String emote) {
		JsonObject body = new JsonObject();
		body.addProperty("uuid", player.toString());
		body.addProperty("emote", emote);
		Thread.ofVirtual().start(() -> {
			try {
				request("POST", "/v1/mc/emote", body, 5);
			} catch (Exception e) {
				SlashHud.LOG.debug("SlashClient: emote: {}", e.toString());
			}
		});
	}

	/** A spray on a block, to launcher players around (through the launcher, which knows the account). */
	public static void spray(java.util.UUID player, String spray, String server, String dimension, int x, int y, int z, String face, int rot) {
		JsonObject body = new JsonObject();
		body.addProperty("uuid", player.toString());
		body.addProperty("spray", spray);
		body.addProperty("server", server);
		body.addProperty("dimension", dimension);
		body.addProperty("x", x);
		body.addProperty("y", y);
		body.addProperty("z", z);
		body.addProperty("face", face);
		body.addProperty("rot", rot);
		Thread.ofVirtual().start(() -> {
			try {
				request("POST", "/v1/mc/spray", body, 5);
			} catch (Exception e) {
				SlashHud.LOG.debug("SlashClient: spray: {}", e.toString());
			}
		});
	}

	/** Leaves the world or server this game is in and joins `address`, as the server list would. */
	public static void join(String address) {
		join(address, "");
	}

	/** A friend's world, where the launcher has just opened a way into it. */
	public static void joinLan(String address, String host, String name) {
		LanWorlds.way(address, host, name);
		join(address, name);
	}

	private static void join(String address, String name) {
		if (address == null || !address.matches("[\\w.-]{1,253}(:\\d{1,5})?")) return;
		Minecraft mc = Minecraft.getInstance();
		mc.execute(() -> {
			// already there (a friend's world too, which currentServer() leaves out)
			var now = mc.getCurrentServer();
			if (now != null && !mc.isLocalServer() && address.equalsIgnoreCase(now.ip)) return;
			if (mc.level != null) dev.slash3rss.slashclient.hud.Compat.leaveWorld(mc, Component.translatable("slashclient-hud.invite.leaving"));
			var parent = new net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen(new net.minecraft.client.gui.screens.TitleScreen());
			String shown = name.isEmpty() ? address : name;
			//#if MC >= 1.20.2
			var data = new net.minecraft.client.multiplayer.ServerData(shown, address, net.minecraft.client.multiplayer.ServerData.Type.OTHER);
			//#else
			//$ var data = new net.minecraft.client.multiplayer.ServerData(shown, address, false);
			//#endif
			//#if MC >= 1.20.5
			net.minecraft.client.gui.screens.ConnectScreen.startConnecting(parent, mc, net.minecraft.client.multiplayer.resolver.ServerAddress.parseString(address), data, false, null);
			//#else
			//$ net.minecraft.client.gui.screens.ConnectScreen.startConnecting(parent, mc, net.minecraft.client.multiplayer.resolver.ServerAddress.parseString(address), data, false);
			//#endif
		});
	}

	/** An account in the launcher (no tokens: those come only for the one picked). */
	public record Account(String id, String name, String type, boolean current) {}

	public static List<Account> accounts() throws Exception {
		JsonObject res = request("GET", "/accounts", null, 5);
		List<Account> out = new ArrayList<>();
		String playing = Minecraft.getInstance().getUser().getName();
		for (JsonElement el : res.getAsJsonArray("accounts")) {
			JsonObject o = el.getAsJsonObject();
			out.add(new Account(str(o, "id"), str(o, "name"), str(o, "type"), o.has("current") && o.get("current").getAsBoolean()
				// the launcher takes one it gave for the current one, also when the game could not switch to it
				&& str(o, "name").equalsIgnoreCase(playing)));
		}
		return out;
	}

	/** The picked account's session from the launcher (a fresh Microsoft token), applied to the game. */
	public static void useAccount(String id) throws Exception {
		JsonObject body = new JsonObject();
		body.addProperty("id", id);
		JsonObject s = request("POST", "/accounts/use", body, 30);
		Minecraft mc = Minecraft.getInstance();
		java.util.UUID uuid = java.util.UUID.fromString(str(s, "uuid"));
		mc.execute(() -> {
			try {
				dev.slash3rss.slashclient.hud.account.AccountSwitch.apply(mc, str(s, "name"), uuid, str(s, "accessToken"), str(s, "xuid"), "offline".equals(str(s, "type")));
			} catch (Exception e) {
				toast(Component.translatable("slashclient-hud.accounts.failed").getString(), dev.slash3rss.slashclient.hud.ErrorText.of(e), "info");
			}
		});
	}

	/**
	 * The game's own session from the launcher (`force`: renewed now, a server refused it), for SessionRenew;
	 * null from a launcher that has none for this game (an older one, or the game started elsewhere). The game
	 * says which player it is: with two games on two accounts, the launcher's last started one is not this one
	 * (an older launcher ignores it and answers for its last started game).
	 */
	public static JsonObject session(boolean force, java.util.UUID player) throws Exception {
		if (!bridged()) return null;
		try {
			return request("GET", force ? "/session?force=1" : "/session", null, 30, player.toString());
		} catch (IllegalStateException e) {
			if (String.valueOf(e.getMessage()).startsWith("HTTP 404")) return null;
			throw e;
		}
	}

	/** Asks the launcher to put a picture file on the clipboard; false without a launcher. */
	public static boolean copyImage(String path) {
		// only a real launcher can (the screenshot tests' made-up friends have no address to ask)
		if (!bridged()) return false;
		try {
			JsonObject body = new JsonObject();
			body.addProperty("path", path);
			request("POST", "/clipboard/image", body, 5);
			return true;
		} catch (Exception e) {
			SlashHud.LOG.info("SlashClient: clipboard: {}", e.toString());
			return false;
		}
	}

	// ---------- statuses from servers' tab lists (TabStatus) ----------

	/** Friend id → {server's name or address, status} ("SkyUp.pl", "S3 (Wyspy)"), from servers 0.9.25+. */
	private static final Map<String, String[]> details = new ConcurrentHashMap<>();

	private static void detailFrom(String id, JsonObject activity) {
		String detail = activity == null ? "" : str(activity, "detail"), server = activity == null ? "" : str(activity, "server");
		if (detail.isEmpty() || server.isEmpty() || !"server".equals(str(activity, "kind"))) details.remove(id);
		else {
			String name = str(activity, "serverName");
			details.put(id, new String[] {name.isEmpty() ? server : name, detail});
		}
	}

	/** The tab list's status on this server, to the launcher (for friends and Discord); blocks. */
	public static void sendStatus(JsonObject body) throws Exception {
		if (!bridged()) return;
		request("POST", "/status", body, 5);
	}

	/** For the in-game test: a friend on a server with a status from its tab list. */
	public static void detailForTest(String friendId, String serverName, String detail) {
		details.put(friendId, new String[] {serverName, detail});
	}

	/** The friend's activity in a few words: "on mc.example.com", "in singleplayer"… */
	public static Component activity(Friend f) {
		if ("offline".equals(f.status())) return Component.translatable("slashclient-hud.friends.offline");
		if (lanOpen(f.id())) return Component.translatable("slashclient-hud.lan.friend");
		String[] detail = "server".equals(f.activity()) ? details.get(f.id()) : null;
		if (detail != null) return Component.translatable("slashclient-hud.friends.onServerDetail", detail[0], detail[1]);
		return switch (f.activity()) {
			case "server" -> f.server().isEmpty() ? Component.translatable("slashclient-hud.friends.onServer") : Component.translatable("slashclient-hud.friends.onServerName", f.server());
			case "singleplayer" -> Component.translatable("slashclient-hud.friends.singleplayer");
			case "menu" -> Component.translatable("slashclient-hud.friends.menu");
			default -> Component.translatable("slashclient-hud.friends.launcher");
		};
	}
}

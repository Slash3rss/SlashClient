package dev.slash3rss.slashclient.hud.servers;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.network.chat.Component;

import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import dev.slash3rss.slashclient.hud.SlashHud;

/**
 * A server's resource pack kept in the player's own resource packs, so it is not downloaded and
 * loaded again at every join:
 * - "Na stałe" (ServerPacks.Mode.KEEP, any server): the pack is saved as "Serwer <address>.zip",
 *   switched on for good and loaded once; at the next joins the server's offer is answered as loaded.
 * - SkyUp (a setting, on by default): its pack is kept as "SkyUp.zip" for the player to switch on
 *   when they like; once it is on, SkyUp's offer is not asked about either.
 *
 * Each offer checks the copy against the pack offered (the SHA-1 the server gives, else the address
 * it came from) and downloads it again when it differs; until then the server's pack covers the
 * session. A copy in use is switched off (the game lets go of its file), replaced, and switched on
 * again. Should the file stay locked even so (another running game shares the folder and has it loaded),
 * the new one waits next to it (".next") and takes its place at the next start; joins until then do not
 * download it again.
 */
public final class KeptPacks {
	private KeptPacks() {}

	public static final String SKYUP = "SkyUp.zip";
	private static final Path META = FabricLoader.getInstance().getConfigDir().resolve("slashclient-kept-packs.json");
	private static final Gson GSON = new Gson();
	/** The largest pack kept, as the game takes from a server (250 MB). */
	private static final long MAX_BYTES = 250L << 20;
	/** Copies being downloaded, by file name. */
	private static final Set<String> fetching = ConcurrentHashMap.newKeySet();
	/** Each file checked, with its size and time then and its SHA-1, so a pack of tens of MB is not read at every offer. */
	private static final java.util.Map<Path, String[]> checked = new java.util.HashMap<>();
	/** The waiting copies this game already tried to put in place (file and pack): each try loads the packs twice, so once is enough. */
	private static final Set<String> swapTried = ConcurrentHashMap.newKeySet();
	/** A download older than this was left by a game that crashed. */
	private static final Duration STALE = Duration.ofDays(1);
	/** For the test: the test world counts as SkyUp. */
	public static volatile boolean testSkyUp;

	/** Where the game reads packs from, also before it is up: the folder it was started with (the launcher's shared one), else the game folder's resourcepacks. */
	public static Path dir() {
		String[] args = FabricLoader.getInstance().getLaunchArguments(false);
		for (int i = 0; i + 1 < args.length; i++) if (args[i].equals("--resourcePackDir")) return Path.of(args[i + 1]);
		return FabricLoader.getInstance().getGameDir().resolve("resourcepacks");
	}

	static boolean skyUp(ServerData server) {
		return testSkyUp || server != null && server.ip != null && server.ip.toLowerCase(Locale.ROOT).contains("skyup.pl");
	}

	/** The file a server's pack is kept in: SkyUp's own name, else one from its address; null when it is not kept. */
	static String fileFor(ServerData server, ServerPacks.Mode mode) {
		if (mode == ServerPacks.Mode.KEEP && skyUp(server)) return SKYUP;
		if (mode == ServerPacks.Mode.KEEP && server != null && server.ip != null) {
			String host = PartnerServers.normalize(server.ip).replaceAll("[^\\w.-]", "_");
			return "Serwer " + host + ".zip";
		}
		if (skyUp(server) && SlashHud.config != null && SlashHud.config.skyPackLocal) return SKYUP;
		return null;
	}

	/**
	 * A server offers its pack: the copy brought up to date (in the background), and whether it
	 * already stands in for the offer (current and switched on): then nothing is downloaded or asked.
	 * Kept "for good", a current copy that was switched off is switched on again.
	 */
	public static boolean covers(ServerData server, ServerPacks.Mode mode, String url, String hash) {
		return covers(null, server, mode, url, hash);
	}

	/** The connection whose first pack is kept, and that pack (url and hash). */
	private static java.lang.ref.WeakReference<Object> keptFor = new java.lang.ref.WeakReference<>(null);
	private static String keptOffer = "";

	/**
	 * As above, for an offer on `connection`: only its first pack is kept. A server sending several packs
	 * would otherwise have them all saved under the one file name, each overwriting the last at every join;
	 * the others are taken as the server's own.
	 */
	public static boolean covers(Object connection, ServerData server, ServerPacks.Mode mode, String url, String hash) {
		String name = fileFor(server, mode);
		if (name == null) return false;
		if (connection != null) {
			String offer = url + " " + hash;
			if (keptFor.get() != connection) {
				keptFor = new java.lang.ref.WeakReference<>(connection);
				keptOffer = offer;
			} else if (!keptOffer.equals(offer)) return false;
		}
		boolean keep = mode == ServerPacks.Mode.KEEP;
		if (!current(name, url, hash)) {
			// a player who takes no pack from this server gets none downloaded; a copy already on still answers below
			if (mode != ServerPacks.Mode.DECLINE && mode != ServerPacks.Mode.IGNORE) fetch(name, url, hash, keep);
			return false;
		}
		if (selected(name)) return true;
		if (!keep) return false;
		select(name);
		return true;
	}

	public static String id(String name) {
		return "file/" + name;
	}

	/** A pack the game is asking about now: its server, address and SHA-1. */
	record Offer(ServerData server, String url, String hash) {}

	/** The packs of the game's open question, for its "Ustaw na stałe". */
	private static final java.util.List<Offer> offers = new java.util.concurrent.CopyOnWriteArrayList<>();

	/** The game asks about this pack (with others of the same server, maybe). */
	public static void offered(ServerData server, String url, String hash) {
		offers.add(new Offer(server, url, hash));
	}

	/**
	 * The game's pack question answered: with "Ustaw na stałe" ticked and yes, the server is kept
	 * "for good" and its packs saved; this time the game loads the server's own (two loads at once would
	 * get in each other's way), but the copy is switched on quietly beside it, so leaving the server keeps
	 * the pack on (and from the next join the copy stands in for the server's). Either way the question's
	 * packs are forgotten.
	 */
	public static void answered(boolean yes, boolean forGood) {
		java.util.List<Offer> asked = java.util.List.copyOf(offers);
		offers.clear();
		if (!yes || !forGood || asked.isEmpty()) return;
		ServerPacks.keep(asked.get(0).server());
		// only one pack is kept (one file per server, see covers): the one covers took as the connection's, else the first
		Offer o = asked.stream().filter(a -> keptOffer.equals(a.url() + " " + a.hash())).findFirst().orElse(asked.get(0));
		String name = fileFor(o.server(), ServerPacks.Mode.KEEP);
		if (name == null) return;
		if (current(name, o.url(), o.hash())) selectQuietly(name);
		else {
			quietly.add(name);
			fetch(name, o.url(), o.hash(), false);
		}
	}

	/** Copies to switch on quietly once downloaded. */
	private static final java.util.Set<String> quietly = java.util.concurrent.ConcurrentHashMap.newKeySet();

	/**
	 * Switches the copy on without loading the packs now (the server's own is loading or loaded): it
	 * is in the options (saved) and the selection, so leaving the server, when the game drops the server's
	 * pack and loads the packs again, keeps it on.
	 */
	static void selectQuietly(String name) {
		Minecraft mc = Minecraft.getInstance();
		mc.execute(() -> {
			var repo = mc.getResourcePackRepository();
			repo.reload();
			if (!repo.getAvailableIds().contains(id(name))) return;
			if (!mc.options.resourcePacks.contains(id(name))) {
				mc.options.resourcePacks.add(id(name));
				mc.options.save();
			}
			if (!repo.getSelectedIds().contains(id(name))) {
				var ids = new java.util.ArrayList<>(repo.getSelectedIds());
				ids.add(id(name));
				repo.setSelected(ids);
			}
		});
	}

	/** Whether the game's question is about packs this can keep (so it gets the checkbox). */
	public static boolean asking() {
		return !offers.isEmpty();
	}

	/** Switched on in the game's resource packs (as loaded now). */
	public static boolean selected(String name) {
		return Minecraft.getInstance().getResourcePackRepository().getSelectedIds().contains(id(name));
	}

	/** Switches the copy on (last, so it lies over the others) and loads the packs again; on the game's thread. */
	static void select(String name) {
		Minecraft mc = Minecraft.getInstance();
		mc.execute(() -> {
			var repo = mc.getResourcePackRepository();
			repo.reload();
			if (!repo.getAvailableIds().contains(id(name)) || repo.getSelectedIds().contains(id(name))) return;
			var ids = new java.util.ArrayList<>(repo.getSelectedIds());
			ids.add(id(name));
			repo.setSelected(ids);
			// the options keep it (and save it); the packs load again with it
			mc.options.updateResourcePacks(repo);
		});
	}

	/** Whether the copy is the pack the server offers now. */
	static boolean current(String name, String url, String hash) {
		// with no SHA-1 only the address tells, and that is the waiting copy's, not the old file's
		if (blank(hash) && Files.exists(waiting(name))) return false;
		return matches(dir().resolve(name), name, url, hash);
	}

	/** No SHA-1 given: also a text that is not one (40 hex digits), which no pack could ever match, as the game takes it. */
	private static boolean blank(String hash) {
		return hash == null || !hash.strip().matches("[0-9a-fA-F]{40}");
	}

	/** Where a new copy waits while the old one is held. */
	private static Path waiting(String name) {
		return dir().resolve(name + ".next");
	}

	/** Whether this file (the copy, or the one waiting to replace it) is the pack offered. */
	private static boolean matches(Path file, String name, String url, String hash) {
		if (!Files.isRegularFile(file)) return false;
		try {
			if (!blank(hash)) return hash.strip().equalsIgnoreCase(sha1(file));
			JsonObject meta = GSON.fromJson(Files.readString(META), JsonObject.class);
			return meta != null && meta.has(name) && url.equals(meta.getAsJsonObject(name).get("url").getAsString());
		} catch (Exception e) {
			return false;
		}
	}

	private static synchronized String sha1(Path file) throws Exception {
		String key = Files.size(file) + "@" + Files.getLastModifiedTime(file).toMillis();
		String[] known = checked.get(file);
		if (known != null && known[0].equals(key)) return known[1];
		MessageDigest md = MessageDigest.getInstance("SHA-1");
		try (InputStream in = Files.newInputStream(file)) {
			byte[] buf = new byte[1 << 16];
			for (int n; (n = in.read(buf)) > 0;) md.update(buf, 0, n);
		}
		String sha = HexFormat.of().formatHex(md.digest());
		checked.put(file, new String[] { key, sha });
		return sha;
	}

	/**
	 * A download straight to the disk, never past `max` bytes (a huge or endless pack would otherwise fill the game's
	 * memory and crash it); nothing left of it when it fails. Its SHA-1.
	 */
	static String save(InputStream body, Path part, long max) throws Exception {
		MessageDigest md = MessageDigest.getInstance("SHA-1");
		try (InputStream in = body; var out = Files.newOutputStream(part)) {
			byte[] buf = new byte[1 << 16];
			long total = 0;
			for (int n; (n = in.read(buf)) > 0;) {
				if ((total += n) > max) throw new IllegalStateException("pack over " + (max >> 20) + " MB");
				md.update(buf, 0, n);
				out.write(buf, 0, n);
			}
		} catch (Exception e) {
			Files.deleteIfExists(part);
			throw e;
		}
		return HexFormat.of().formatHex(md.digest());
	}

	/** For the test: an endless download stops at the limit and leaves nothing, a small one is kept whole. */
	public static String saveForTest(Path dir) throws Exception {
		Path part = dir.resolve("endless.part");
		InputStream endless = new InputStream() {
			@Override public int read() { return 0; }
			@Override public int read(byte[] b, int off, int len) { return len; }
		};
		String out;
		try {
			save(endless, part, 1 << 20);
			out = "kept";
		} catch (IllegalStateException e) {
			out = e.getMessage();
		}
		out += "," + Files.exists(part);
		Path small = dir.resolve("small.part");
		out += "," + save(new java.io.ByteArrayInputStream("pack".getBytes()), small, 1 << 20) + "," + Files.size(small);
		Files.deleteIfExists(small);
		return out;
	}

	/** Downloads the offered pack into the resource packs (one at a time per file), checked against its SHA-1. */
	static void fetch(String name, String url, String hash, boolean keep) {
		if (!fetching.add(name)) return;
		Thread t = new Thread(() -> {
			Path part = null;
			try {
				String pack = name + " " + (blank(hash) ? url : hash.strip().toLowerCase(Locale.ROOT));
				// downloaded at an earlier join (or by the other game) and only waiting for the old file to be let go
				if (matches(waiting(name), name, url, hash)) {
					if (swapTried.add(pack)) swapInUse(name);
					return;
				}
				HttpClient http = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).connectTimeout(Duration.ofSeconds(15)).build();
				HttpResponse<InputStream> res = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofMinutes(3))
					.header("User-Agent", "SlashClient").GET().build(), HttpResponse.BodyHandlers.ofInputStream());
				Path dir = dir();
				Files.createDirectories(dir);
				// a name of its own: another game sharing the folder may be downloading the same pack
				part = dir.resolve(name + "." + java.util.UUID.randomUUID() + ".part");
				Path file = dir.resolve(name);
				if (res.statusCode() != 200) {
					res.body().close();
					throw new IllegalStateException("HTTP " + res.statusCode());
				}
				String got = save(res.body(), part, MAX_BYTES);
				if (!blank(hash) && !got.equalsIgnoreCase(hash.strip())) throw new IllegalStateException("SHA-1 " + got + " ≠ " + hash);
				boolean inUse = false;
				try {
					Files.move(part, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
				} catch (Exception locked) {
					// the copy is loaded (Windows keeps it open): it is switched off, replaced and switched on below
					Files.move(part, waiting(name), StandardCopyOption.REPLACE_EXISTING);
					inUse = true;
				}
				remember(name, url, hash);
				// an older copy still waiting would take this one's place at the next start
				if (!inUse) Files.deleteIfExists(waiting(name));
				if (inUse) {
					if (swapTried.add(pack)) swapInUse(name);
					return;
				}
				// kept for good: switched on now, so the next join needs nothing (quietly while the server's own is in use)
				if (keep) select(name);
				else if (quietly.remove(name)) selectQuietly(name);
				toast(name, keep ? "slashclient-hud.keptPack.kept" : selected(name) ? "slashclient-hud.keptPack.updated" : "slashclient-hud.keptPack.saved");
			} catch (Exception e) {
				SlashHud.LOG.warn("SlashClient: keeping the server's pack {}: {}", name, e.toString());
			} finally {
				try {
					if (part != null) Files.deleteIfExists(part);
				} catch (java.io.IOException e) {
					SlashHud.LOG.debug("SlashClient: {}: {}", part, e.toString());
				}
				fetching.remove(name);
			}
		}, "SlashClient kept pack");
		t.setDaemon(true);
		t.start();
	}

	private static void toast(String name, String key) {
		dev.slash3rss.slashclient.hud.social.Social.toast(Component.translatable("slashclient-hud.keptPack.title", name.replaceFirst("\\.zip$", "")).getString(),
			Component.translatable(key).getString(), "m-server");
	}

	/**
	 * The copy in use replaced by the new one waiting beside it: switched off and the packs loaded
	 * without it (so the game lets go of its file), the file replaced, then switched on again and the
	 * packs loaded with the new one. The options are not saved in between, so a crash leaves it on.
	 */
	static void swapInUse(String name) {
		Minecraft mc = Minecraft.getInstance();
		mc.execute(() -> {
			var repo = mc.getResourcePackRepository();
			var ids = new java.util.ArrayList<>(repo.getSelectedIds());
			int at = ids.indexOf(id(name));
			if (at < 0) {
				// not on (any more): only the file is replaced
				replaceWaiting(name);
				return;
			}
			ids.remove(at);
			repo.setSelected(ids);
			mc.reloadResourcePacks().thenRun(() -> mc.execute(() -> {
				boolean replaced = replaceWaiting(name);
				repo.reload();
				var back = new java.util.ArrayList<>(repo.getSelectedIds());
				if (repo.getAvailableIds().contains(id(name))) back.add(Math.min(at, back.size()), id(name));
				repo.setSelected(back);
				mc.options.updateResourcePacks(repo);
				toast(name, replaced ? "slashclient-hud.keptPack.updated" : "slashclient-hud.keptPack.later");
			}));
		});
	}

	/** The new copy waiting beside the old one put in its place; false when the old file is still held. */
	private static boolean replaceWaiting(String name) {
		Path next = waiting(name);
		try {
			if (Files.isRegularFile(next)) Files.move(next, dir().resolve(name), StandardCopyOption.REPLACE_EXISTING);
			return true;
		} catch (Exception e) {
			SlashHud.LOG.warn("SlashClient: replacing the kept pack {}: {}", name, e.toString());
			return false;
		}
	}

	private static synchronized void remember(String name, String url, String hash) throws Exception {
		JsonObject all = Files.exists(META) ? GSON.fromJson(Files.readString(META), JsonObject.class) : null;
		if (all == null) all = new JsonObject();
		JsonObject one = new JsonObject();
		one.addProperty("url", url);
		one.addProperty("hash", hash == null ? "" : hash);
		all.add(name, one);
		dev.slash3rss.slashclient.hud.config.SafeFiles.write(META, GSON.toJson(all));
	}

	/** At the start, before the packs load: new copies that waited take the old ones' places, and downloads a crash left behind go. */
	public static void applyWaiting() {
		try (var files = Files.list(dir())) {
			for (Path p : files.toList()) {
				String name = p.getFileName().toString();
				if (name.endsWith(".zip.next")) replaceWaiting(name.substring(0, name.length() - ".next".length()));
				else if (name.endsWith(".part") && name.contains(".zip.")) dropStale(p);
			}
		} catch (java.nio.file.NoSuchFileException none) {
			// no resource packs folder yet
		} catch (Exception e) {
			SlashHud.LOG.warn("SlashClient: kept packs waiting: {}", e.toString());
		}
	}

	/** A download left behind deleted; a young one may be another game's, still running. */
	private static void dropStale(Path part) {
		try {
			if (Files.getLastModifiedTime(part).toInstant().isBefore(java.time.Instant.now().minus(STALE))) Files.deleteIfExists(part);
		} catch (java.io.IOException e) {
			SlashHud.LOG.debug("SlashClient: {}: {}", part, e.toString());
		}
	}

	/** For the test: whether a copy is being downloaded. */
	public static boolean fetchingForTest() {
		return !fetching.isEmpty();
	}
}

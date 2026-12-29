package dev.slash3rss.slashclient.hud.map;

import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.config.SafeFiles;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

/**
 * The full map kept on disk, so it is there again the next time the player joins the same server or world: a folder
 * per world (WaypointKeys.terrainKey) under .minecraft/slashclient/maps, a file per layer (each dimension, its caves
 * apart) with the chunks as drawn, their biomes and, for a dimension, the trail walked. Each read in the background when
 * the player first comes to that layer (what is seen meanwhile stays newer), written in the background every few minutes, when the
 * player leaves the world and when the game closes. A file that cannot be read is put aside (".bad-<time>"), never deleted.
 */
public final class MapStore {
	private MapStore() {}

	private static final Path DIR = FabricLoader.getInstance().getGameDir().resolve("slashclient").resolve("maps");
	private static final int MAGIC = 0x53434D31, VERSION = 1;
	/** Written every this many ticks while something changed (5 minutes). */
	private static final int EVERY = 6000;
	private static final ExecutorService IO = Executors.newSingleThreadExecutor(r -> {
		Thread t = new Thread(r, "SlashClient map store");
		t.setDaemon(true);
		return t;
	});

	/** A layer as read from its file: chunks with the file's own biome numbers, its biome ids and its trail. */
	private record Loaded(LinkedHashMap<Long, MinimapTerrain.Chunk> chunks, List<String> biomes, List<int[]> trail) {}

	/** A layer to write, copied on the game's thread. */
	private record Snapshot(String layer, List<Map.Entry<Long, MinimapTerrain.Chunk>> chunks, List<String> biomes, List<int[]> trail) {}

	private static final Set<String> dirty = new HashSet<>();
	private static volatile String world = "";
	/** The world's layers read from disk (none while saving was off): only these may be written over. */
	private static final Set<String> readLayers = new HashSet<>();
	/** Layers of `world` that could not be written (a full disk, a file held by another program): tried again with the next save. */
	private static final Set<String> failed = java.util.concurrent.ConcurrentHashMap.newKeySet();
	private static CompletableFuture<Map<String, Loaded>> loading;
	/** Files (or a world's whole folder) that could not be read and are still there, held by another program: never written over. */
	private static final Set<Path> unread = java.util.concurrent.ConcurrentHashMap.newKeySet();
	private static int ticks;

	private static boolean on() {
		return SlashHud.config == null || SlashHud.config.mapSave;
	}

	/** A layer (or a dimension's trail) changed: written with the next save. */
	static void changed(String layer) {
		dirty.add(layer);
	}

	/** A world joined: its layers are read from disk as the player comes to them. */
	static void enter(String key) {
		world = key;
		dirty.clear();
		failed.clear();
		loading = null;
		readLayers.clear();
		// tried again at every visit
		Path folder = folder(key);
		unread.removeIf(p -> p.startsWith(folder));
		read();
	}

	/** The layers the player has been to in this world, read from disk in the background, once each, as soon as saving is on. */
	static void read() {
		if (!on() || world.isEmpty()) return;
		Path folder = folder(world);
		for (String layer : MinimapTerrain.explored.keySet()) {
			if (!readLayers.add(layer)) continue;
			var before = loading == null ? CompletableFuture.completedFuture(new HashMap<String, Loaded>()) : loading;
			loading = before.thenApplyAsync(all -> {
				load(folder, layer, all);
				return all;
			}, IO);
		}
	}

	/** What could not be written, to be written again. */
	private static void retry() {
		for (String layer : failed) if (failed.remove(layer)) dirty.add(layer);
	}

	/** The world left: what changed written (after what was being read is merged, so nothing is lost). */
	static void leave(String key) {
		if (key.isEmpty() || !key.equals(world)) return;
		retry();
		read();
		finishLoading(true);
		save(false);
	}

	/**
	 * Each tick: what was read merged in once it is there, and a save now and then; out of a world (in the menus,
	 * after leaving one) what changed is written at once, in the background (not while leaving: that waits for the server).
	 */
	public static void tick(Minecraft mc) {
		if (mc.level == null) {
			finishLoading(false);
			save(false);
			return;
		}
		finishLoading(false);
		if (++ticks % EVERY == 0) {
			retry();
			save(false);
		}
	}

	/** Leaving a server or closing the game: written now, waiting for it. */
	public static void flush() {
		retry();
		read();
		finishLoading(true);
		save(true);
	}

	private static void finishLoading(boolean wait) {
		if (loading == null || !wait && !loading.isDone()) return;
		Map<String, Loaded> read;
		try {
			read = loading.join();
		} catch (RuntimeException e) {
			read = Map.of();
			unread.add(folder(world));
		}
		loading = null;
		for (var e : read.entrySet()) {
			Loaded l = e.getValue();
			// the file's biome numbers to this world's
			short[] to = new short[l.biomes().size() + 1];
			for (int i = 0; i < l.biomes().size(); i++) to[i + 1] = MapBiomes.number(l.biomes().get(i));
			for (MinimapTerrain.Chunk c : l.chunks().values()) {
				short[] b = c.biomes();
				for (int i = 0; i < b.length; i++) b[i] = b[i] > 0 && b[i] < to.length ? to[b[i]] : 0;
			}
			if (!l.chunks().isEmpty()) MinimapTerrain.merge(e.getKey(), l.chunks());
		}
	}

	private static void save(boolean wait) {
		if (!on() || world.isEmpty() || dirty.isEmpty()) return;
		// saving turned on in a world joined with it off: the map on disk read first, or this write would replace it
		read();
		// never over a file whose chunks are not merged in yet: they would be lost
		if (loading != null) return;
		List<String> biomes = MapBiomes.ids();
		List<Snapshot> out = new ArrayList<>();
		for (String layer : dirty) {
			var chunks = MinimapTerrain.explored.get(layer);
			List<Map.Entry<Long, MinimapTerrain.Chunk>> copy = new ArrayList<>();
			if (chunks != null) for (var e : chunks.entrySet()) copy.add(Map.entry(e.getKey(), new MinimapTerrain.Chunk(e.getValue().cols().clone(), e.getValue().biomes().clone())));
			// the trail is only the last few minutes, so it is no longer kept: an empty one, still read by older mods
			out.add(new Snapshot(layer, copy, biomes, List.of()));
		}
		dirty.clear();
		Path folder = folder(world);
		String key = world;
		var job = CompletableFuture.runAsync(() -> write(folder, key, out), IO);
		if (wait) job.join();
	}

	/** The world's folder: its key made safe for a file name, and a hash so two keys never share one. */
	static Path folder(String key) {
		String safe = key.replaceAll("[^A-Za-z0-9._-]", "_");
		if (safe.length() > 60) safe = safe.substring(0, 60);
		return DIR.resolve(safe + "-" + Integer.toHexString(key.hashCode()));
	}

	private static String file(String layer) {
		return layer.replaceAll("[^A-Za-z0-9._-]", "_") + ".scmap";
	}

	private static void write(Path folder, String key, List<Snapshot> layers) {
		if (unread.contains(folder)) return;
		for (Snapshot s : layers) {
			if (unread.contains(folder.resolve(file(s.layer())))) continue;
			// one layer that cannot be written does not keep the others from the disk
			try {
				Files.createDirectories(folder);
				Files.writeString(folder.resolve("world.txt"), key);
				ByteArrayOutputStream bytes = new ByteArrayOutputStream();
				try (DataOutputStream out = new DataOutputStream(new GZIPOutputStream(bytes))) {
					out.writeInt(MAGIC);
					out.writeInt(VERSION);
					out.writeUTF(s.layer());
					out.writeInt(s.biomes().size());
					for (String b : s.biomes()) out.writeUTF(b);
					out.writeInt(s.chunks().size());
					for (var e : s.chunks()) {
						out.writeLong(e.getKey());
						for (int c : e.getValue().cols()) out.writeInt(c);
						for (short b : e.getValue().biomes()) out.writeShort(b);
					}
					out.writeInt(s.trail().size());
					for (int[] p : s.trail()) {
						out.writeInt(p[0]);
						out.writeInt(p[1]);
					}
				}
				SafeFiles.write(folder.resolve(file(s.layer())), bytes.toByteArray());
			} catch (IOException | RuntimeException e) {
				SlashHud.LOG.warn("SlashClient: could not save the map", e);
				if (key.equals(world)) failed.add(s.layer());
			}
		}
	}

	/** One layer's file, when there is one, into `out`. */
	private static void load(Path folder, String wanted, Map<String, Loaded> out) {
		Path f = folder.resolve(file(wanted));
		if (!Files.exists(f)) return;
		try (DataInputStream in = new DataInputStream(new GZIPInputStream(new BufferedInputStream(Files.newInputStream(f))))) {
			if (in.readInt() != MAGIC || in.readInt() != VERSION) throw new IOException("not a map file");
			String layer = in.readUTF();
			int nb = in.readInt();
			List<String> biomes = new ArrayList<>();
			for (int i = 0; i < nb; i++) biomes.add(in.readUTF());
			int n = Math.min(in.readInt(), MinimapTerrain.EXPLORED);
			LinkedHashMap<Long, MinimapTerrain.Chunk> chunks = new LinkedHashMap<>();
			for (int i = 0; i < n; i++) {
				long k = in.readLong();
				int[] cols = new int[256];
				for (int j = 0; j < 256; j++) cols[j] = in.readInt();
				short[] b = new short[16];
				for (int j = 0; j < 16; j++) b[j] = in.readShort();
				chunks.put(k, new MinimapTerrain.Chunk(cols, b));
			}
			int nt = Math.min(in.readInt(), 4000);
			List<int[]> trail = new ArrayList<>();
			for (int i = 0; i < nt; i++) trail.add(new int[] { in.readInt(), in.readInt() });
			out.put(layer, new Loaded(chunks, biomes, trail));
		} catch (IOException | RuntimeException e) {
			SlashHud.LOG.warn("SlashClient: could not read the map file " + f + ", put aside", e);
			try {
				// its own name each time, so a file put aside earlier is never written over
				Files.move(f, f.resolveSibling(f.getFileName() + ".bad-" + System.currentTimeMillis()));
			} catch (IOException held) {
				unread.add(f);
			}
		}
	}

	/** For the test: the world's map forgotten in memory and read again from disk (waiting for it). */
	public static void reloadForTest() {
		flush();
		String key = world;
		MinimapTerrain.explored.clear();
		MinimapTerrain.merge(MinimapTerrain.layer(Minecraft.getInstance()), new LinkedHashMap<>());
		enter(key);
		finishLoading(true);
	}

	/**
	 * For the test: the world joined again with saving off, a chunk seen, saving turned on and the map written, then
	 * read back: "chunks before,chunks after" (the old ones must still be there, with the new one).
	 */
	public static String saveTurnedOnForTest() {
		String layer = MinimapTerrain.layer(Minecraft.getInstance());
		flush();
		int before = MinimapTerrain.exploredChunks();
		String key = world;
		SlashHud.config.mapSave = false;
		MinimapTerrain.explored.clear();
		MinimapTerrain.merge(layer, new LinkedHashMap<>());
		enter(key);
		LinkedHashMap<Long, MinimapTerrain.Chunk> fresh = new LinkedHashMap<>();
		fresh.put(MinimapTerrain.key(5000, 5000), new MinimapTerrain.Chunk(new int[256], new short[16]));
		MinimapTerrain.merge(layer, fresh);
		changed(layer);
		SlashHud.config.mapSave = true;
		// as the game does: a save now and then (it starts the read), what was read merged, then written when leaving
		save(false);
		finishLoading(true);
		save(true);
		reloadForTest();
		return before + "," + MinimapTerrain.exploredChunks();
	}

	/** For the test: the open layer's file taken for one that could not be read, then the map saved: whether the file stayed as it was. */
	public static boolean unreadKeptForTest() {
		String layer = MinimapTerrain.layer(Minecraft.getInstance());
		Path file = folder(world).resolve(file(layer));
		try {
			flush();
			var before = Files.getLastModifiedTime(file);
			unread.add(file);
			changed(layer);
			Thread.sleep(50);
			save(true);
			boolean kept = before.equals(Files.getLastModifiedTime(file));
			unread.remove(file);
			changed(layer);
			save(true);
			return kept && !before.equals(Files.getLastModifiedTime(file));
		} catch (Exception e) {
			throw new IllegalStateException(e);
		}
	}

	/**
	 * For the test: a layer whose file cannot be written (a folder is in its place) saved together with the open one:
	 * whether the open one got to the disk, and the other one too once it could be written.
	 */
	public static boolean failedLayerForTest() {
		String layer = MinimapTerrain.layer(Minecraft.getInstance()), other = "slashclient:test";
		Path file = folder(world).resolve(file(layer)), blocked = folder(world).resolve(file(other));
		try {
			flush();
			var before = Files.getLastModifiedTime(file);
			MinimapTerrain.merge(other, new LinkedHashMap<>());
			readLayers.add(other);
			Files.createDirectories(blocked.resolve("in the way"));
			changed(other);
			changed(layer);
			Thread.sleep(50);
			save(true);
			boolean open = !before.equals(Files.getLastModifiedTime(file)) && Files.isDirectory(blocked);
			Files.delete(blocked.resolve("in the way"));
			Files.delete(blocked);
			flush();
			boolean later = Files.isRegularFile(blocked);
			Files.deleteIfExists(blocked);
			MinimapTerrain.explored.remove(other);
			return open && later;
		} catch (Exception e) {
			throw new IllegalStateException(e);
		}
	}

	/** For the test: the folder the world's map is in. */
	public static Path folderForTest() {
		return folder(world);
	}
}

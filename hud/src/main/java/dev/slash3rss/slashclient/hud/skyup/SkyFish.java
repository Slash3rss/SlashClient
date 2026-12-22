// SkyUp's fishing is played on 26.3: the fish counter is there only
//#if MC >= 26.3
package dev.slash3rss.slashclient.hud.skyup;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.core.component.DataComponents;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.ItemStack;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import dev.slash3rss.slashclient.hud.config.HudConfig;
import dev.slash3rss.slashclient.hud.modules.HudModule;
import dev.slash3rss.slashclient.hud.modules.Modules;
import dev.slash3rss.slashclient.hud.SlashHud;

/**
 * SkyUp's fish counted: this fishing trip (until a pause without a catch), this game (since joining
 * the server, until leaving it) and for good (saved), with their
 * weight and what the fisherman pays, and split by size, species or quality when asked.
 *
 * Each catch comes from SkyUp's chat line "Wędkarstwo » Wyłowiono: …", which carries the fish
 * (SkyCounters.onChat). A fish's lore: "Waga » 22 013,82g (przeciętny)", "Jakość » 9% (niezjadliwy)",
 * "Sprzedaj u Wędkarza za 19,81 SC."; its species is in its data ("kfishing:fish_id") or its name
 * ("Przeciętny, niezjadliwy Tuńczyk pospolity").
 */
public final class SkyFish {
	private SkyFish() {}

	/** Fish counted: how many, their weight (g) and value (SC), and by size, species and quality. */
	static final class Tally {
		long count;
		double grams, value;
		Map<String, Long> sizes = new LinkedHashMap<>(), species = new LinkedHashMap<>(), qualities = new LinkedHashMap<>();

		void add(String size, String kind, String quality, double g, double sc) {
			count++;
			grams += Math.max(0, g);
			value += Math.max(0, sc);
			if (!size.isEmpty()) sizes.merge(size, 1L, Long::sum);
			if (!kind.isEmpty()) species.merge(kind, 1L, Long::sum);
			if (!quality.isEmpty()) qualities.merge(quality, 1L, Long::sum);
		}

		Map<String, Long> by(String split) {
			return switch (split) {
				case "size" -> sizes;
				case "species" -> species;
				case "quality" -> qualities;
				default -> Map.of();
			};
		}
	}

	static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve("slashclient-skyup").resolve("ryby.json");
	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
	private static Tally lifetime;
	static Tally session = new Tally();
	/** This fishing trip: since the first catch after a pause longer than the player set. */
	static Tally trip = new Tally();
	static long lastCatch;

	static Tally lifetime() {
		if (lifetime == null) {
			// a save still on its way: read once it is there
			SkyTasks.awaitWrites();
			try {
				if (Files.exists(FILE)) lifetime = GSON.fromJson(Files.readString(FILE), Tally.class);
			} catch (Exception e) {
				SlashHud.LOG.warn("SlashClient: SkyUp fish: {}", e.toString());
				// kept aside, not overwritten by the next save: the catches can be got back
				dev.slash3rss.slashclient.hud.config.SafeFiles.keepAside(FILE);
			}
			if (lifetime == null) lifetime = new Tally();
			if (lifetime.sizes == null) lifetime.sizes = new LinkedHashMap<>();
			if (lifetime.species == null) lifetime.species = new LinkedHashMap<>();
			if (lifetime.qualities == null) lifetime.qualities = new LinkedHashMap<>();
		}
		return lifetime;
	}

	/** Whether a fish was counted since the last save, and when that was. */
	private static boolean dirty;
	private static long savedAt;
	/** Fish come quickly at a contest: saved together, at most this often. */
	private static final long SAVE_MS = 3_000;

	/** A fish counted: saved within a few seconds (off the game's thread), with whatever follows it. */
	private static void save() {
		dirty = true;
	}

	private static void saveNow() {
		dirty = false;
		savedAt = System.currentTimeMillis();
		try {
			SkyTasks.writeLater(FILE, GSON.toJson(lifetime()), "fish");
		} catch (Exception e) {
			SlashHud.LOG.warn("SlashClient: SkyUp fish: {}", e.toString());
		}
	}

	/** Every tick: what was counted lately, once a few seconds went by since the last save. */
	static void saveDue() {
		if (dirty && System.currentTimeMillis() - savedAt > SAVE_MS) saveNow();
	}

	/** Leaving a server or closing the game: what is not saved yet is saved now. */
	static void flush() {
		if (dirty) saveNow();
	}

	/** A new server: a new session (and a new trip). */
	public static void joined() {
		session = new Tally();
		trip = new Tally();
	}

	/** SkyUp's fish (cod with a name of their own): "Wyłowił » nick", "Waga » 8 090,31g (niewielki)". */
	static final Pattern WEIGHT = Pattern.compile("Waga\\s*(?:»|>>|:)\\s*(\\d[\\d  ]{0,14}(?:[.,]\\d+)?)\\s*g\\b\\s*(?:\\(([^)]+)\\))?");
	private static final Pattern QUALITY = Pattern.compile("Jakość\\s*(?:»|>>|:)\\s*[\\d.,]+\\s*%\\s*(?:\\(([^)]+)\\))?");
	static final Pattern PRICE = Pattern.compile("za\\s+(\\d[\\d  ]{0,14}(?:[.,]\\d+)?)\\s*SC");

	static double number(String s) {
		return Double.parseDouble(s.replaceAll("[  ]", "").replace(',', '.'));
	}

	/** One fish caught (from the chat line). */
	static void caught(ItemStack fish) {
		double grams = -1, value = -1;
		String size = "", quality = "";
		for (Component line : SkyDump.lore(fish)) {
			String text = SkyTaskParser.plain(line.getString());
			Matcher w = WEIGHT.matcher(text), q = QUALITY.matcher(text), p = PRICE.matcher(text);
			if (w.find()) {
				grams = number(w.group(1));
				if (w.group(2) != null) size = w.group(2).strip().toLowerCase(Locale.ROOT);
			}
			if (q.find() && q.group(1) != null) quality = q.group(1).strip().toLowerCase(Locale.ROOT);
			if (text.toLowerCase(Locale.ROOT).startsWith("sprzedaj") && p.find()) value = number(p.group(1));
		}
		String kind = species(fish);
		count(size, kind, quality, grams, value, System.currentTimeMillis());
		SkyAtlas.caught(kind, grams, value, size, quality, fish);
	}

	/** A fish into the trip (a new one after a long pause), the game's session and the all-time count. */
	static void count(String size, String kind, String quality, double grams, double value, long now) {
		if (now - lastCatch > SlashHud.config.skyFishPause * 60_000L) trip = new Tally();
		lastCatch = now;
		trip.add(size, kind, quality, grams, value);
		session.add(size, kind, quality, grams, value);
		lifetime().add(size, kind, quality, grams, value);
		save();
	}

	/** The species: SkyUp's own id in the item's data, or the name without its two words of size and quality. */
	static String species(ItemStack fish) {
		var data = fish.get(DataComponents.CUSTOM_DATA);
		if (data != null) {
			String id = data.copyTag().getCompoundOrEmpty("PublicBukkitValues").getStringOr("kfishing:fish_id", "");
			if (!id.isEmpty()) return capital(id.toLowerCase(Locale.ROOT));
		}
		String name = SkyTaskParser.plain(fish.getHoverName().getString());
		// "Przeciętny, niezjadliwy Tuńczyk pospolity": after the comma, without the quality's word
		int comma = name.indexOf(", ");
		if (comma >= 0) {
			String rest = name.substring(comma + 2);
			int space = rest.indexOf(' ');
			return space > 0 ? capital(rest.substring(space + 1)) : rest;
		}
		return name;
	}

	private static String capital(String s) {
		return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1);
	}

	// ---------- on the HUD ----------

	private record Row(String left, int leftColor, String right) {}

	private static String weight(double grams) {
		return grams >= 1000 ? String.format(Locale.ROOT, "%.1f kg", grams / 1000).replace('.', ',') : Math.round(grams) + " g";
	}

	private static String money(double sc) {
		return String.format(Locale.ROOT, "%.2f SC", sc).replace('.', ',');
	}

	/** "12 · 34,5 kg · 120,50 SC", as asked. */
	private static String summary(Tally t) {
		HudConfig cfg = SlashHud.config;
		StringBuilder s = new StringBuilder(String.valueOf(t.count));
		if (cfg.skyFishWeight) s.append(" · ").append(weight(t.grams));
		if (cfg.skyFishValue) s.append(" · ").append(money(t.value));
		return s.toString();
	}

	private static List<Row> rows(Tally trip, Tally session, Tally life) {
		HudConfig cfg = SlashHud.config;
		List<Row> out = new ArrayList<>();
		out.add(new Row(Component.translatable("slashclient-hud.skyFish.title").getString(), 0xFF55FFFF, ""));
		if (trip.count > 0) out.add(new Row(Component.translatable("slashclient-hud.skyFish.trip").getString(), 0xFF9CA3AF, summary(trip)));
		out.add(new Row(Component.translatable("slashclient-hud.skyFish.session").getString(), 0xFF9CA3AF, summary(session)));
		out.add(new Row(Component.translatable("slashclient-hud.skyFish.lifetime").getString(), 0xFF9CA3AF, summary(life)));
		String split = cfg.skyFishSplit;
		if (!"none".equals(split)) {
			// every category seen, with this session's / all-time counts
			Map<String, Long> all = life.by(split);
			List<String> keys = new ArrayList<>(all.keySet());
			if ("size".equals(split)) keys.sort(Comparator.comparingInt(SkyCounters::size));
			else keys.sort(Comparator.comparingLong((String k) -> all.get(k)).reversed());
			for (String k : keys) out.add(new Row("  " + capital(k), 0xFFE5E7EB, session.by(split).getOrDefault(k, 0L) + " / " + all.get(k)));
		}
		return out;
	}

	public static final class Module implements HudModule {
		public String id() {
			return "skyfish";
		}

		@Override
		public boolean visible(Minecraft mc) {
			return visibleAt(mc, System.currentTimeMillis());
		}

		/**
		 * On SkyUp with fish counted; set to show only while fishing (as by default), from a catch in
		 * this game until the pause that ends the trip, so it does not sit on screen after joining.
		 */
		public static boolean visibleAt(Minecraft mc, long now) {
			if (!SkyTasks.onSkyUp(mc) || lifetime().count == 0) return false;
			return !SlashHud.config.skyFishOnlyFishing || trip.count > 0 && now - lastCatch <= SlashHud.config.skyFishPause * 60_000L;
		}

		private List<Row> rowsOrPreview(Minecraft mc) {
			if (lifetime().count > 0) return rows(trip, session, lifetime());
			// the editor, before the first fish: some made up
			Tally t = new Tally(), s = new Tally(), l = new Tally();
			String[][] sample = { { "niewielki", "Krąp", "niezjadliwy" }, { "przeciętny", "Tuńczyk pospolity", "niestrawny" }, { "ogromny", "Sum", "smaczny" } };
			for (int i = 0; i < 9; i++) {
				String[] f = sample[i % 3];
				l.add(f[0], f[1], f[2], 4000 + i * 1500, 6 + i);
				if (i < 4) s.add(f[0], f[1], f[2], 4000 + i * 1500, 6 + i);
				if (i < 2) t.add(f[0], f[1], f[2], 4000 + i * 1500, 6 + i);
			}
			return rows(t, s, l);
		}

		public int width(Minecraft mc) {
			int w = 70;
			for (Row r : rowsOrPreview(mc)) w = Math.max(w, mc.font.width(r.left) + (r.right.isEmpty() ? 0 : 10 + mc.font.width(r.right)));
			return w + Modules.PAD * 2;
		}

		public int height(Minecraft mc) {
			return rowsOrPreview(mc).size() * (mc.font.lineHeight + 1) - 1 + Modules.PAD * 2;
		}

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			int w = width(mc) - Modules.PAD * 2, row = y + Modules.PAD;
			for (Row r : rowsOrPreview(mc)) {
				Modules.text(g, mc, r.left, x + Modules.PAD, row, r.leftColor);
				if (!r.right.isEmpty()) Modules.text(g, mc, r.right, x + Modules.PAD + w - mc.font.width(r.right), row, Modules.textColor());
				row += mc.font.lineHeight + 1;
			}
		}
	}

	// ---------- for the in-game tests ----------

	public static String debug() {
		return "trip " + summaryPlain(trip) + " session " + summaryPlain(session) + " lifetime " + summaryPlain(lifetime()) + " sizes " + session.sizes + " species " + session.species + " qualities " + session.qualities;
	}

	private static String summaryPlain(Tally t) {
		return t.count + "/" + Math.round(t.grams) + "g/" + String.format(Locale.ROOT, "%.2f", t.value);
	}

	public static void resetForTest() {
		// the fish so far saved first, as they would be a few seconds later
		flush();
		trip = new Tally();
		session = new Tally();
		lifetime = new Tally();
		lastCatch = 0;
	}

	/** Whether the counter shows at the last catch, after a pause longer than the trip's, and then when shown all the time. */
	public static String shownForTest() {
		Minecraft mc = Minecraft.getInstance();
		long later = lastCatch + (SlashHud.config.skyFishPause + 1) * 60_000L;
		String out = Module.visibleAt(mc, lastCatch) + " " + Module.visibleAt(mc, later);
		SlashHud.config.skyFishOnlyFishing = false;
		out += " " + Module.visibleAt(mc, later);
		SlashHud.config.skyFishOnlyFishing = true;
		return out;
	}

	/** A pause longer than the player's, then one more fish: a new trip, the same game. */
	public static String afterPauseForTest() {
		count("niewielki", "Krąp", "smaczny", 1000, 2, lastCatch + (SlashHud.config.skyFishPause + 1) * 60_000L);
		return debug();
	}
}
//#endif

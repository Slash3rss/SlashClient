// SkyUp's week is for SkyUp, played on 26.3: the module is there only
//#if MC >= 26.3
package dev.slash3rss.slashclient.hud.skyup;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import dev.slash3rss.slashclient.hud.config.HudConfig;
import dev.slash3rss.slashclient.hud.modules.HudModule;
import dev.slash3rss.slashclient.hud.modules.Modules;
import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.chat.ChatTabs;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * SkyUp's plan of the week (skyup.pl/wiki/plan-tygodnia): when its events, fishing contests and boss arena are. The
 * module lists the next few with how long until each, and a few minutes before one starts a banner (SkyReminder)
 * says so, for the kinds the player wants. The plan is read from the wiki through the launcher once a game, as it
 * changes with SkyUp's editions, and kept for the next time; the plan below is for a launcher without the wiki.
 * The wiki gives only when things start: when they end the chat says (a fishing contest's "zakończyły się!", the
 * last of the three events' "został zakończony!", the boss "pokonany!"), and without it each kind is taken to last as
 * long as it usually does.
 */
public final class SkyPlan {
	private SkyPlan() {}

	/** SkyUp's own time: its plan is in Polish hours. */
	static final ZoneId ZONE = ZoneId.of("Europe/Warsaw");
	/** The longest anything is shown as going on when the chat said it started and never that it ended (left SkyUp). */
	private static final Duration LONGEST = Duration.ofHours(1);

	/** One thing on the plan: the day, the hour, and its name as the wiki has it ("Zawody wędkarskie"). */
	public record Slot(DayOfWeek day, LocalTime at, String name) {}

	/** A slot's next time: when it starts, from a moment. */
	record Next(Slot slot, ZonedDateTime at) {}

	/** What a name is, for its colour, its item and whether it is wanted. */
	enum Kind {
		EVENTS(SkyReminder.Look.EVENTS), FISHING(SkyReminder.Look.FISHING), BOSS(SkyReminder.Look.BOSS);

		final SkyReminder.Look look;

		Kind(SkyReminder.Look look) {
			this.look = look;
		}

		/**
		 * How long it goes on when the chat has said nothing (as SkyUp's chat had them in October 2026): a fishing
		 * contest 10 minutes, the three events one after another some 15, the boss fight some 6 (taken as 10).
		 */
		Duration usual() {
			return Duration.ofMinutes(this == EVENTS ? 15 : 10);
		}

		/**
		 * The longest it is shown as going on when the chat said it started and never that it ended: the events and a
		 * contest may run long, while a boss fight is over in some 15 minutes whatever happens (beaten, or its time up),
		 * so a fight ending in a way the mod does not know yet is not "on now" for the rest of the hour.
		 */
		Duration longest() {
			return this == BOSS ? Duration.ofMinutes(20) : LONGEST;
		}

		static Kind of(String name) {
			String n = name.toLowerCase(Locale.ROOT);
			if (n.contains("boss")) return BOSS;
			if (n.contains("wędk") || n.contains("ryb")) return FISHING;
			return EVENTS;
		}

		/** Whether the player wants a reminder of this kind (each its own switch in the module's settings). */
		boolean reminded(HudConfig c) {
			return switch (this) {
				case EVENTS -> c.skyPlanEvents;
				case FISHING -> c.skyPlanFishing;
				case BOSS -> c.skyPlanBoss;
			};
		}

		ItemStack icon() {
			return switch (this) {
				case EVENTS -> new ItemStack(Items.FIREWORK_ROCKET);
				// SkyUp's own rod, Karpiołap (a plain rod without its pack)
				case FISHING -> SkyAtlasScreen.KARPIOLAP.copy();
				case BOSS -> new ItemStack(Items.WITHER_SKELETON_SKULL);
			};
		}
	}

	/** The plan as the wiki had it in October 2026 (edition XXXII), until the wiki is read. */
	private static final List<Slot> BUILT_IN = List.of(
		slot(1, "19:00", "Eventy"), slot(1, "21:00", "Zawody wędkarskie"),
		slot(2, "18:00", "Zawody wędkarskie"), slot(2, "20:00", "Eventy"),
		slot(3, "19:00", "Zawody wędkarskie"), slot(3, "20:00", "Boss arena"), slot(3, "21:00", "Eventy"),
		slot(4, "18:00", "Eventy"), slot(4, "20:00", "Zawody wędkarskie"),
		slot(5, "19:00", "Eventy"), slot(5, "21:00", "Zawody wędkarskie"),
		slot(6, "12:00", "Zawody wędkarskie"), slot(6, "14:00", "Eventy"), slot(6, "17:00", "Zawody wędkarskie"), slot(6, "19:00", "Eventy"), slot(6, "21:00", "Boss arena"),
		slot(7, "12:00", "Eventy"), slot(7, "14:00", "Zawody wędkarskie"), slot(7, "17:00", "Eventy"), slot(7, "19:00", "Boss arena"), slot(7, "21:00", "Zawody wędkarskie"));

	private static Slot slot(int day, String at, String name) {
		return new Slot(DayOfWeek.of(day), LocalTime.parse(at), name);
	}

	static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve("slashclient-skyup").resolve("plan-tygodnia.json");
	private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

	/** As saved: the slots as "1 19:00 Eventy" (day of the week from Monday, hour, name). */
	private static final class Data {
		List<String> slots = new ArrayList<>();
	}

	private static List<Slot> plan;
	/** The wiki was asked this game (once is enough: the plan changes with editions). */
	private static boolean asked;
	/** Slots already brought up, by their start ("2026-10-28T19:00 Eventy"), so each is said once. */
	private static final Set<String> reminded = new HashSet<>();

	public static List<Slot> plan() {
		if (plan == null) {
			try {
				if (Files.exists(FILE)) plan = fromSaved(GSON.fromJson(Files.readString(FILE), Data.class));
			} catch (Exception e) {
				SlashHud.LOG.warn("SlashClient: SkyUp plan of the week: {}", e.toString());
				dev.slash3rss.slashclient.hud.config.SafeFiles.keepAside(FILE);
			}
			if (plan == null || plan.isEmpty()) plan = BUILT_IN;
		}
		return plan;
	}

	private static List<Slot> fromSaved(Data d) {
		List<Slot> out = new ArrayList<>();
		if (d == null || d.slots == null) return out;
		for (String s : d.slots) {
			String[] p = s.split(" ", 3);
			if (p.length == 3) out.add(slot(Integer.parseInt(p[0]), p[1], p[2]));
		}
		return out;
	}

	private static void save(List<Slot> slots) {
		Data d = new Data();
		for (Slot s : slots) d.slots.add(s.day().getValue() + " " + s.at() + " " + s.name());
		try {
			Files.createDirectories(FILE.getParent());
			dev.slash3rss.slashclient.hud.config.SafeFiles.write(FILE, GSON.toJson(d));
		} catch (Exception e) {
			SlashHud.LOG.warn("SlashClient: SkyUp plan of the week: {}", e.toString());
		}
	}

	/** Joining SkyUp: the plan read from the wiki, once a game. */
	public static void joined(Minecraft mc) {
		if (asked || !SkyTasks.onSkyUp(mc) || !SkyWiki.bridgedNow()) return;
		asked = true;
		SkyWiki.read("plan-tygodnia", a -> {
			if (a.value() == null) return;
			List<Slot> read = parse(a.value().blocks());
			if (read.isEmpty()) return;
			plan = read;
			save(read);
		});
	}

	private static final Map<String, DayOfWeek> DAYS = Map.of("poniedziałek", DayOfWeek.MONDAY, "wtorek", DayOfWeek.TUESDAY, "środa", DayOfWeek.WEDNESDAY,
		"czwartek", DayOfWeek.THURSDAY, "piątek", DayOfWeek.FRIDAY, "sobota", DayOfWeek.SATURDAY, "niedziela", DayOfWeek.SUNDAY);

	/**
	 * The plan from the wiki article's blocks: its table has the days across the top ("Godzina", "Poniedziałek", …) and
	 * an hour down the side ("19:00"), each cell what is then ("Boss arena*": the star points at a note under it).
	 */
	static List<Slot> parse(JsonArray blocks) {
		List<Slot> out = new ArrayList<>();
		for (JsonElement b : blocks) {
			JsonObject o = b.getAsJsonObject();
			if (!"table".equals(str(o, "k"))) continue;
			DayOfWeek[] columns = null;
			for (JsonElement r : o.getAsJsonArray("rows")) {
				List<String> cells = new ArrayList<>();
				for (JsonElement c : r.getAsJsonArray()) {
					String text = cellText(c.getAsJsonObject());
					int span = c.getAsJsonObject().has("cols") ? c.getAsJsonObject().get("cols").getAsInt() : 1;
					for (int i = 0; i < Math.max(1, span); i++) cells.add(text);
				}
				if (columns == null) {
					// the row of the days
					DayOfWeek[] days = new DayOfWeek[cells.size()];
					boolean any = false;
					for (int i = 0; i < cells.size(); i++) any |= (days[i] = DAYS.get(cells.get(i).toLowerCase(Locale.ROOT))) != null;
					if (any) columns = days;
					continue;
				}
				if (cells.isEmpty() || !cells.get(0).matches("\\d{1,2}:\\d{2}")) continue;
				LocalTime at = LocalTime.parse(cells.get(0).length() == 4 ? "0" + cells.get(0) : cells.get(0));
				for (int i = 1; i < cells.size() && i < columns.length; i++) {
					String name = cells.get(i).replace("*", "").trim();
					if (columns[i] != null && !name.isEmpty()) out.add(new Slot(columns[i], at, name));
				}
			}
			if (!out.isEmpty()) return out;
		}
		return out;
	}

	private static String cellText(JsonObject cell) {
		StringBuilder s = new StringBuilder();
		// the cell's lines with a space between ("Eventy", "od 22.12", "do 06.01")
		if (cell.has("spans")) for (JsonElement span : cell.getAsJsonArray("spans"))
			s.append(span.getAsJsonObject().has("br") ? " " : str(span.getAsJsonObject(), "t"));
		return s.toString().replace(' ', ' ').trim();
	}

	private static String str(JsonObject o, String key) {
		return o.has(key) && o.get(key).isJsonPrimitive() ? o.get(key).getAsString() : "";
	}

	/** The coming slots from a moment, soonest first: one going on counts as coming. */
	static List<Next> coming(ZonedDateTime now, int count) {
		List<Next> all = new ArrayList<>();
		for (Slot s : plan()) {
			ZonedDateTime at = now.with(java.time.temporal.TemporalAdjusters.nextOrSame(s.day())).with(s.at()).withSecond(0).withNano(0);
			// this week's has passed (and is no longer going on): next week's
			if (over(Kind.of(s.name()), at, now)) at = at.plusWeeks(1);
			// only for a while ("Eventy od 22.12 do 06.01") and not now: straight to the first such day from its start,
			// this year's or next year's (drawn every frame, so no stepping week by week)
			if (!within(s.name(), at)) {
				java.time.MonthDay from = range(s.name())[0];
				ZonedDateTime start = at.with(from.atYear(at.getYear()));
				if (start.isBefore(at)) start = at.with(from.atYear(at.getYear() + 1));
				at = start.with(java.time.temporal.TemporalAdjusters.nextOrSame(s.day()));
			}
			if (within(s.name(), at)) all.add(new Next(s, at));
		}
		all.sort(java.util.Comparator.comparing(Next::at));
		return all.subList(0, Math.min(count, all.size()));
	}

	/**
	 * Below the coming ones: the next of each kind not among them (the boss arena on Wednesday while today has only
	 * events and fishing), soonest first, so the player knows when it is even when it is not today.
	 */
	static List<Next> others(ZonedDateTime now, List<Next> shown) {
		java.util.Set<Kind> seen = java.util.EnumSet.noneOf(Kind.class);
		for (Next n : shown) seen.add(Kind.of(n.slot().name()));
		List<Next> out = new ArrayList<>();
		for (Next n : coming(now, Integer.MAX_VALUE)) if (seen.add(Kind.of(n.slot().name()))) out.add(n);
		return out;
	}

	/** Whether a slot starting then is over: as the chat said, or (heard nothing of it) after its usual length. */
	private static boolean over(Kind kind, ZonedDateTime at, ZonedDateTime now) {
		if (now.isBefore(at)) return false;
		Heard h = heard.get(kind);
		if (h != null && h.of(at)) return h.ended != null && !h.ended.isAfter(now) || !now.isBefore(at.plus(kind.longest()));
		return !now.isBefore(at.plus(kind.usual()));
	}

	// ---------- what the chat says ----------

	/** When SkyUp's chat said one of a kind started and ended (null: not said). */
	private static final class Heard {
		ZonedDateTime started, ended;

		/** Whether this is about the slot starting then (the chat is a few seconds off the plan's hour, or more). */
		boolean of(ZonedDateTime at) {
			ZonedDateTime said = started != null ? started : ended;
			return !said.isBefore(at.minusMinutes(10)) && said.isBefore(at.plus(LONGEST));
		}
	}

	private static final Map<Kind, Heard> heard = new java.util.EnumMap<>(Kind.class);
	/** The events Fortuna picked for this round ("Labirynt", "Parkour miłosny", …), the one going on and how many are done. */
	private static List<String> picked = List.of();
	private static String event;
	private static int eventsDone;
	/** An event ended without the next said: when no other is announced by then, the round is over. */
	private static ZonedDateTime roundEnds;

	private static final java.util.regex.Pattern PICKED = java.util.regex.Pattern.compile("^Event » Eventy rozpoczną się za .*Fortuna wybrała (.+)!$");
	private static final java.util.regex.Pattern EVENT_STARTED = java.util.regex.Pattern.compile("^Event » (.+) rozpoczął się!$");
	private static final java.util.regex.Pattern EVENT_ENDED = java.util.regex.Pattern.compile("^Event » (.+) został zakończony!$");
	/**
	 * When the player joined the boss fight ("Dołączono do walki z bossem!", after /dng boss), or null: the
	 * autoclicker rests at the arena as in a dungeon (Assist), until they leave it ("Opuszczono walkę z bossem!"),
	 * the fight is over or they are sent elsewhere.
	 */
	private static ZonedDateTime inArena;

	/** The fight over either way: the boss beaten, or the time up with the boss left standing ("Czas minął! Boss wygrał!"). */
	private static final java.util.regex.Pattern BOSS_OVER = java.util.regex.Pattern.compile("^Dungeon » (?:Boss został .*pokonany|.*Boss wygrał.*)!?$");

	/** A line of the chat (ChatComponentMixin): SkyUp's fishing contests, events and boss fights starting and ending. */
	public static void onChat(String line) {
		if (SlashHud.config == null || !SkyTasks.onSkyUp(Minecraft.getInstance())) return;
		heard(line, ZonedDateTime.now(ZONE));
	}

	/** For the test: the player joined the boss fight, or left it (said by the server). */
	public static void bossArenaForTest(boolean in) {
		heard(in ? "Dungeon » Dołączono do walki z bossem!" : "Opuszczono walkę z bossem!", ZonedDateTime.now(ZONE));
	}

	/** In SkyUp's world for the boss fight (DungeonMap.world): holds even when a join or leave message was missed. */
	private static boolean bossWorld() {
		return DungeonMap.world().contains("dungeon_boss");
	}

	/** Whether the player is at the boss arena now (in its world, or see `inArena`): a fight is over in some 15 minutes whatever the chat says. */
	public static boolean inBossArena() {
		if (bossWorld()) return true;
		if (inArena == null) return false;
		if (ZonedDateTime.now(ZONE).isBefore(inArena.plus(Kind.BOSS.longest()))) return true;
		inArena = null;
		return false;
	}

	/** Compiled once: every chat line on SkyUp goes through it. */
	private static final java.util.regex.Pattern SPACES = java.util.regex.Pattern.compile("\\s+");

	static void heard(String line, ZonedDateTime now) {
		line = SPACES.matcher(DungeonMap.uncoloured(line)).replaceAll(" ").trim();
		if (line.startsWith("Wędkarstwo » Zawody wędkarskie")) {
			if (line.endsWith("wystartowały!")) started(Kind.FISHING, now);
			else if (line.contains("zakończyły się!")) ended(Kind.FISHING, now);
			return;
		}
		// joining and leaving the boss fight (with SkyUp's "Dungeon »" in front or not), or sent away: to the island, the spawn
		if (line.contains("Dołączono do walki z bossem")) inArena = now;
		else if (line.contains("Opuszczono walkę z bossem") || line.startsWith("Teleporty »") && line.contains("Przenos")
			|| line.startsWith("Wyspy » Teleportowanie")) inArena = null;
		if (line.startsWith("Dungeon »")) {
			Heard h = heard.get(Kind.BOSS);
			boolean on = h != null && h.started != null && h.ended == null && now.isBefore(h.started.plus(Kind.BOSS.longest()));
			// the arena's gates open a minute before the fight (and say so every few seconds)
			if (line.startsWith("Dungeon » Wrota Boss Areny otwarte!")) {
				if (!on) started(Kind.BOSS, now);
			} else if (BOSS_OVER.matcher(line).matches()) ended(Kind.BOSS, now);
			// the time up said alone: only while the fight is on, as a dungeon's own time may run out at any hour
			else if (on && line.startsWith("Dungeon » Czas minął")) ended(Kind.BOSS, now);
			// the answer to /dng boss: only after the gates opened, as before them there is no fight yet either
			else if (on && line.startsWith("Dungeon » Aktualnie nie ma walki z bossem")) ended(Kind.BOSS, now);
			return;
		}
		if (!line.startsWith("Event »")) return;
		var m = PICKED.matcher(line);
		if (m.matches()) {
			picked = List.of(m.group(1).split(", "));
			eventsDone = 0;
			event = null;
		} else if ((m = EVENT_STARTED.matcher(line)).matches()) {
			Heard h = heard.get(Kind.EVENTS);
			// the first of the round (the others go on in it)
			if (h == null || h.ended != null || h.started == null || !now.isBefore(h.started.plus(LONGEST))) started(Kind.EVENTS, now);
			event = m.group(1);
			roundEnds = null;
		} else if (line.contains(" rozpocznie się za ")) {
			// the next one announced: the round goes on
			roundEnds = null;
		} else if (EVENT_ENDED.matcher(line).matches()) {
			event = null;
			eventsDone++;
			// the last of those picked; not knowing which were, only when nothing else is said in a moment
			if (!picked.isEmpty() && eventsDone >= picked.size()) ended(Kind.EVENTS, now);
			else roundEnds = now.plusSeconds(15);
		}
	}

	private static void started(Kind kind, ZonedDateTime now) {
		Heard h = new Heard();
		h.started = now;
		heard.put(kind, h);
	}

	private static void ended(Kind kind, ZonedDateTime now) {
		Heard h = heard.get(kind);
		if (h == null || h.ended != null) heard.put(kind, h = new Heard());
		h.ended = now;
		if (kind == Kind.BOSS) inArena = null;
		if (kind == Kind.EVENTS) {
			picked = List.of();
			event = null;
			roundEnds = null;
		}
	}

	/** The round's end once nothing more was announced. */
	private static void tickChat(ZonedDateTime now) {
		if (roundEnds != null && !now.isBefore(roundEnds)) ended(Kind.EVENTS, now);
	}

	/** What a row says: its name, or the event going on now ("Labirynt") while the events are. */
	static Component label(Next n, ZonedDateTime now) {
		if (event != null && !n.at().isAfter(now) && Kind.of(n.slot().name()) == Kind.EVENTS) return Component.literal(event);
		java.util.regex.Matcher m = WHILE.matcher(n.slot().name());
		if (!m.matches()) return Component.literal(SkyLang.tr(n.slot().name()));
		// only for a while ("Eventy od 22.12 do 06.01"): the name, then the days dimmed
		return Component.literal(SkyLang.tr(m.group(1)) + " ")
			.append(Component.translatable("slashclient-hud.skyPlan.while", m.group(2), m.group(3)).withColor(0x9CA3AF));
	}

	/** A slot's name without its while ("Eventy" of "Eventy od 22.12 do 06.01"), as the reminders say it. */
	private static String bare(String name) {
		java.util.regex.Matcher m = WHILE.matcher(name);
		return m.matches() ? m.group(1) : name;
	}

	/** A slot only for a while, as the wiki has it: its name, then "od 22.12 do 06.01" (or glued, as saved before). */
	private static final java.util.regex.Pattern WHILE = java.util.regex.Pattern.compile("(?iu)^(.*?\\S)\\s*od\\s*(\\d{1,2}\\.\\d{1,2})\\.?\\s*do\\s*(\\d{1,2}\\.\\d{1,2})\\.?$");

	/** Whether a day is within a slot's while ("od 22.12 do 06.01", over the new year too); a slot without one always is. */
	private static boolean within(String name, ZonedDateTime at) {
		java.time.MonthDay[] r = range(name);
		if (r.length == 0) return true;
		java.time.MonthDay from = r[0], to = r[1], day = java.time.MonthDay.from(at);
		return from.isAfter(to) ? !day.isBefore(from) || !day.isAfter(to) : !day.isBefore(from) && !day.isAfter(to);
	}

	/** A slot's while, its first and last day, read once per name: none for a slot always on. */
	private static final Map<String, java.time.MonthDay[]> whiles = new java.util.concurrent.ConcurrentHashMap<>();

	private static java.time.MonthDay[] range(String name) {
		return whiles.computeIfAbsent(name, n -> {
			java.util.regex.Matcher m = WHILE.matcher(n);
			if (!m.matches()) return new java.time.MonthDay[0];
			try {
				return new java.time.MonthDay[] {monthDay(m.group(2)), monthDay(m.group(3))};
			} catch (RuntimeException e) {
				// days that are no date ("od 31.02"): shown every week as before
				return new java.time.MonthDay[0];
			}
		});
	}

	private static java.time.MonthDay monthDay(String dm) {
		String[] p = dm.split("\\.");
		return java.time.MonthDay.of(Integer.parseInt(p[1]), Integer.parseInt(p[0]));
	}

	/** When a row is: as when(), and while the events go on which of them it is ("trwa 2/3"). */
	static Component whenOf(Next n, ZonedDateTime now) {
		if (event != null && !picked.isEmpty() && !n.at().isAfter(now) && Kind.of(n.slot().name()) == Kind.EVENTS)
			return Component.translatable("slashclient-hud.skyPlan.nowOf", eventsDone + 1, picked.size());
		return when(now, n.at());
	}

	// ---------- the reminder ----------

	public static void tick(Minecraft mc) {
		tickChat(ZonedDateTime.now(ZONE));
		HudConfig c = SlashHud.config;
		if (c == null || c.skyPlanRemind <= 0 || !c.placement("skyplan").enabled || !SkyTasks.onSkyUp(mc) || SkyTasks.testWorld) return;
		remind(mc, ZonedDateTime.now(ZONE));
	}

	/** The banner for a slot starting within the set minutes, of a kind the player wants; null when none is due. */
	static Next remind(Minecraft mc, ZonedDateTime now) {
		HudConfig c = SlashHud.config;
		for (Next n : coming(now, 3)) {
			long minutes = Duration.between(now, n.at()).toMinutes();
			if (minutes < 0 || minutes >= c.skyPlanRemind) continue;
			Kind kind = Kind.of(n.slot().name());
			if (!kind.reminded(c) || !reminded.add(n.at().toLocalDateTime() + " " + n.slot().name())) continue;
			SkyReminder.show(kind.look, SkyLang.tr(bare(n.slot().name())),
				Component.translatable("slashclient-hud.skyPlan.starts", Math.max(1, minutes + 1), hour(n.at())).getString(), kind.icon());
			mc.execute(() -> ChatTabs.playSound(mc, sound(), c.skyPlanVolume));
			return n;
		}
		return null;
	}

	/** The reminder's sound as ChatTabs plays them ("" the bell). */
	static String sound() {
		String s = SlashHud.config.skyPlanSound;
		return s == null || s.equals("default") ? "" : s;
	}

	private static String hour(ZonedDateTime at) {
		return String.format(Locale.ROOT, "%d:%02d", at.getHour(), at.getMinute());
	}

	/**
	 * When, said short: "trwa", "za 45 min", "za 2 h 10 min" today (or the hour, or both, as the player set it);
	 * "jutro 19:00", "pt 19:00" later.
	 */
	static Component when(ZonedDateTime now, ZonedDateTime at) {
		if (!at.isAfter(now)) return Component.translatable("slashclient-hud.skyPlan.now");
		long minutes = Duration.between(now, at).toMinutes() + 1;
		if (at.toLocalDate().equals(now.toLocalDate()) || minutes < 60) {
			String in = minutes < 60 ? minutes + " min" : (minutes / 60) + " h " + (minutes % 60) + " min";
			return switch (SlashHud.config.skyPlanTime) {
				case "clock" -> Component.literal(hour(at));
				case "relative" -> Component.translatable("slashclient-hud.skyPlan.in", in);
				default -> Component.translatable("slashclient-hud.skyPlan.inAt", in, hour(at));
			};
		}
		if (at.toLocalDate().equals(now.toLocalDate().plusDays(1))) return Component.translatable("slashclient-hud.skyPlan.tomorrow", hour(at));
		return Component.translatable("slashclient-hud.skyPlan.day." + at.getDayOfWeek().getValue()).append(" " + hour(at));
	}

	// ---------- the module ----------

	public static final class Module implements HudModule {
		public String id() {
			return "skyplan";
		}

		@Override
		public boolean textColored() {
			return false;
		}

		@Override
		public boolean visible(Minecraft mc) {
			return SkyTasks.onSkyUp(mc);
		}

		private static int rows() {
			return Math.max(1, Math.min(8, SlashHud.config.skyPlanRows));
		}

		/** The next of the kinds not among the coming ones, when the player wants them. */
		private static List<Next> later(ZonedDateTime now, List<Next> shown) {
			return SlashHud.config.skyPlanOthers ? others(now, shown) : List.of();
		}

		public int width(Minecraft mc) {
			ZonedDateTime now = ZonedDateTime.now(ZONE);
			int w = mc.font.width(Component.translatable("slashclient-hud.skyPlan.title"));
			List<Next> shown = coming(now, rows());
			List<Next> all = new ArrayList<>(shown);
			all.addAll(later(now, shown));
			for (Next n : all) w = Math.max(w, mc.font.width(label(n, now)) + 8 + mc.font.width(whenOf(n, now)));
			return Math.max(110, w) + Modules.PAD * 2;
		}

		public int height(Minecraft mc) {
			int others = later(ZonedDateTime.now(ZONE), coming(ZonedDateTime.now(ZONE), rows())).size();
			return 10 + rows() * 10 + (others > 0 ? GAP + others * 10 : 0) + Modules.PAD * 2 - 1;
		}

		/** The space between today's rows and the later ones of other kinds, so they do not read as next in line. */
		private static final int GAP = 5;

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			ZonedDateTime now = ZonedDateTime.now(ZONE);
			int w = width(mc) - Modules.PAD * 2, left = x + Modules.PAD, top = y + Modules.PAD;
			Modules.text(g, mc, Component.translatable("slashclient-hud.skyPlan.title"), left, top, 0xFFFACC15);
			int row = top + 10;
			List<Next> shown = coming(now, rows());
			for (Next n : shown) {
				Kind kind = Kind.of(n.slot().name());
				Modules.text(g, mc, label(n, now), left, row, kind.look.light);
				Component when = whenOf(n, now);
				boolean going = !n.at().isAfter(now);
				Modules.text(g, mc, when, left + w - mc.font.width(when), row, going ? 0xFF4ADE80 : 0xFFE5E7EB);
				row += 10;
			}
			List<Next> later = later(now, shown);
			if (later.isEmpty()) return;
			// a thin line in the gap: what follows is further off
			row += GAP;
			g.fill(left, row - 3, left + w, row - 2, 0x40FFFFFF);
			for (Next n : later) {
				Kind kind = Kind.of(n.slot().name());
				Modules.text(g, mc, label(n, now), left, row, kind.look.light);
				Component when = whenOf(n, now);
				Modules.text(g, mc, when, left + w - mc.font.width(when), row, 0xFF9CA3AF);
				row += 10;
			}
		}
	}

	// ---------- for the in-game tests ----------

	/** The built-in plan back, nothing reminded, the wiki not asked yet. */
	static void resetForTest() {
		plan = BUILT_IN;
		reminded.clear();
		asked = false;
		heard.clear();
		picked = List.of();
		event = null;
		eventsDone = 0;
		roundEnds = null;
	}

	/**
	 * For the test, on Wednesday 28 October 2026 at 18:56: a wiki table read, the built-in plan's next three and how
	 * long until the first, then the reminders with the fishing contests switched off and on (and once more: said once).
	 */
	/**
	 * For the test and its screenshot, the plan as the wiki had it in December 2026: the holidays' extra hours at noon
	 * on weekdays, each cell "Eventy", "od 22.12", "do 06.01" in lines. The coming ones' rows on 22.12, "<name>=<when>;", then on 10.12 and 07.01 the first coming
	 * one and the holidays' next, "|<day> <name>,<when>".
	 */
	public static String whileForTest() {
		String cell = "[{\"t\":\"%s\"},{\"br\":1},{\"t\":\"od 22.12\"},{\"br\":1},{\"t\":\"do 06.01\"}]";
		StringBuilder rows = new StringBuilder("[[{\"spans\":[{\"t\":\"Godzina\"}]}");
		for (String day : List.of("Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela")) rows.append(",{\"spans\":[{\"t\":\"").append(day).append("\"}]}");
		for (String hour : List.of("12:00", "14:00")) {
			rows.append("],[{\"spans\":[{\"t\":\"").append(hour).append("\"}]}");
			for (int d = 1; d <= 7; d++) {
				String name = (d + (hour.equals("12:00") ? 0 : 1)) % 2 == 1 ? "Eventy" : "Zawody wędkarskie";
				rows.append(",{\"spans\":").append(d <= 5 ? cell.formatted(name) : "[{\"t\":\"" + name + "\"}]").append('}');
			}
		}
		rows.append("]]");
		plan = parse(com.google.gson.JsonParser.parseString("[{\"k\":\"table\",\"rows\":" + rows + "}]").getAsJsonArray());
		SkyReminder.hideForTest();
		ZonedDateTime now = ZonedDateTime.of(2026, 12, 22, 11, 0, 0, 0, ZONE);
		StringBuilder out = new StringBuilder();
		for (Next n : coming(now, 3)) out.append(label(n, now).getString()).append('=').append(whenOf(n, now).getString()).append(';');
		// before the holidays and after them: the weekend's hours first, the holidays' next on 22.12 (this year, then the next)
		for (ZonedDateTime at : List.of(ZonedDateTime.of(2026, 12, 10, 11, 0, 0, 0, ZONE), ZonedDateTime.of(2027, 1, 7, 11, 0, 0, 0, ZONE))) {
			List<Next> next = coming(at, Integer.MAX_VALUE);
			out.append('|').append(next.get(0).at().toLocalDate()).append(' ').append(next.get(0).slot().name());
			for (Next n : next) if (WHILE.matcher(n.slot().name()).matches()) {
				out.append(',').append(n.at().toLocalDateTime());
				break;
			}
		}
		return out.toString();
	}

	public static String checkForTest() {
		JsonArray blocks = com.google.gson.JsonParser.parseString("""
			[{"k":"h","text":"Plan tygodnia"},{"k":"table","rows":[
			 [{"spans":[{"t":"Godzina"}]},{"spans":[{"t":"Poniedziałek"}]},{"spans":[{"t":"Wtorek"}]}],
			 [{"spans":[{"t":"19:00"}]},{"spans":[{"t":"Eventy"}]},{"spans":[]}],
			 [{"spans":[{"t":"21:00"}]},{"spans":[]},{"spans":[{"t":"Boss arena*"},{"br":1},{"t":"od 22.12"},{"br":1},{"t":"do 06.01"}]}]]}]""").getAsJsonArray();
		StringBuilder out = new StringBuilder();
		for (Slot s : parse(blocks)) out.append(s.day()).append(' ').append(s.at()).append(' ').append(s.name()).append(';');
		resetForTest();
		Minecraft mc = Minecraft.getInstance();
		ZonedDateTime now = ZonedDateTime.of(2026, 10, 28, 18, 56, 0, 0, ZONE);
		List<Next> next = coming(now, 3);
		out.append('|');
		for (Next n : next) out.append(n.at().getDayOfWeek()).append(' ').append(hour(n.at())).append(' ').append(n.slot().name()).append(';');
		HudConfig c = SlashHud.config;
		String time = c.skyPlanTime;
		c.skyPlanTime = "relative";
		out.append('|').append(when(now, next.get(0).at()).getString()).append(',').append(when(now, next.get(1).at()).getString());
		out.append(',').append(when(now.plusDays(1), next.get(0).at().plusWeeks(1)).getString());
		// the hour instead, and both
		for (String t : List.of("clock", "both")) {
			c.skyPlanTime = t;
			out.append(',').append(when(now, next.get(1).at()).getString());
		}
		c.skyPlanTime = time;
		boolean fishing = c.skyPlanFishing;
		int remind = c.skyPlanRemind;
		c.skyPlanRemind = 5;
		c.skyPlanFishing = false;
		Next off = remind(mc, now);
		c.skyPlanFishing = true;
		Next on = remind(mc, now);
		Next again = remind(mc, now);
		c.skyPlanFishing = fishing;
		c.skyPlanRemind = remind;
		out.append('|').append(off == null ? "-" : off.slot().name()).append(',').append(on == null ? "-" : on.slot().name()).append(',').append(again == null ? "-" : again.slot().name());
		out.append('|').append(liveForTest());
		// the kinds not among the coming three: Wednesday 18:56 has them all, Monday 18:56 no boss arena until Wednesday
		ZonedDateTime monday = ZonedDateTime.of(2026, 10, 26, 18, 56, 0, 0, ZONE);
		out.append('|').append(others(now, coming(now, 3)).size());
		for (Next n : others(monday, coming(monday, 3))) out.append(',').append(n.at().getDayOfWeek()).append(' ').append(hour(n.at())).append(' ').append(n.slot().name());
		return out.toString();
	}

	/**
	 * The chat on the same Wednesday, as SkyUp says it: the fishing contest at 19:00 over at 19:06 (not 19:10), the
	 * boss at 20:00 beaten at 20:06 (the /dng boss answer before the gates opened changing nothing), the three events
	 * at 21:00 going on past their usual 15 minutes with the one going on shown, over with the last;
	 * Thursday's events not knowing which were picked, over a moment after one ends with no next announced; Sunday's
	 * boss winning when the time is up, the fight over then, and Saturday's never said to end over after 20 minutes.
	 * Each moment as "<hour> <first row's name>=<when>;".
	 */
	private static String liveForTest() {
		StringBuilder out = new StringBuilder();
		String time = SlashHud.config.skyPlanTime;
		SlashHud.config.skyPlanTime = "both";
		java.util.function.Consumer<ZonedDateTime> row = at -> {
			tickChat(at);
			Next n = coming(at, 1).get(0);
			out.append(hour(at)).append(' ').append(label(n, at).getString()).append('=').append(whenOf(n, at).getString()).append(';');
		};
		ZonedDateTime day = ZonedDateTime.of(2026, 10, 28, 0, 0, 0, 0, ZONE);
		row.accept(day.withHour(19).withMinute(5));
		heard("Wędkarstwo » Zawody wędkarskie o największą rybę zakończyły się! Zwyciężył Kaseczek Mamuci Jesiotr 69932.63g", day.withHour(19).withMinute(6));
		row.accept(day.withHour(19).withMinute(7));
		heard("Dungeon » Aktualnie nie ma walki z bossem!", day.withHour(19).withMinute(30));
		heard("§5Dungeon §8» §7W dungeonach budzi się §4ɴᴀᴅᴘʟᴏᴍʏᴋ §8(§5ᴘʀᴢᴇᴋʟᴇᴛʏ§8)! Pozostało 10 minut do otwarcia wrot Boss Areny!", day.withHour(19).withMinute(49));
		heard("Dungeon » Wrota Boss Areny otwarte! Pozostało 1 min do rozpoczęcia walki! Wpisz /dng boss, by dołączyć!", day.withHour(19).withMinute(59));
		heard("Dungeon » Wrota Boss Areny otwarte! Pozostało 5 sek do rozpoczęcia walki! Wpisz /dng boss, by dołączyć!", day.withHour(19).withMinute(59).withSecond(55));
		row.accept(day.withHour(20).withMinute(5));
		heard("Dungeon » Boss został sromotnie pokonany!", day.withHour(20).withMinute(6));
		row.accept(day.withHour(20).withMinute(7));
		heard("§6Event §8» §eEventy rozpoczną się za 10 minut! Fortuna wybrała Labirynt, Parkour miłosny, Strzelec na boisku!", day.withHour(20).withMinute(50));
		heard("Event » Labirynt rozpoczął się!", day.withHour(21));
		row.accept(day.withHour(21).withMinute(1));
		heard("Event » Labirynt został zakończony!", day.withHour(21).withMinute(2));
		heard("Event » Parkour miłosny rozpocznie się za 1 min! Wpisz /event, by dołączyć!", day.withHour(21).withMinute(2).withSecond(2));
		heard("Event » Parkour miłosny rozpoczął się!", day.withHour(21).withMinute(3));
		row.accept(day.withHour(21).withMinute(20));
		heard("Event » Parkour miłosny został zakończony!", day.withHour(21).withMinute(21));
		heard("Event » Strzelec na boisku rozpoczął się!", day.withHour(21).withMinute(22));
		heard("Event » Strzelec na boisku został zakończony!", day.withHour(21).withMinute(25));
		row.accept(day.withHour(21).withMinute(26));
		ZonedDateTime thu = day.plusDays(1);
		heard("Event » Kopacz w jaskini rozpoczął się!", thu.withHour(18));
		heard("Event » Kopacz w jaskini został zakończony!", thu.withHour(18).withMinute(3));
		row.accept(thu.withHour(18).withMinute(3).withSecond(5));
		row.accept(thu.withHour(18).withMinute(3).withSecond(20));
		// Saturday's boss at 21:00 never said to end: over 20 minutes on all the same
		ZonedDateTime sat = day.plusDays(3);
		heard("Dungeon » Wrota Boss Areny otwarte! Pozostało 1 min do rozpoczęcia walki! Wpisz /dng boss, by dołączyć!", sat.withHour(20).withMinute(59));
		row.accept(sat.withHour(21).withMinute(19));
		row.accept(sat.withHour(21).withMinute(21));
		// Sunday's boss at 19:00 not beaten in time: over with the time up, not "on now" for the rest of the hour
		ZonedDateTime sun = day.plusDays(4);
		heard("Dungeon » Wrota Boss Areny otwarte! Pozostało 1 min do rozpoczęcia walki! Wpisz /dng boss, by dołączyć!", sun.withHour(18).withMinute(59));
		row.accept(sun.withHour(19).withMinute(10));
		heard("§6Dungeon §8» §cCzas minął! Boss wygrał!", sun.withHour(19).withMinute(15));
		row.accept(sun.withHour(19).withMinute(16));
		SlashHud.config.skyPlanTime = time;
		resetForTest();
		return out.toString();
	}
}
//#endif

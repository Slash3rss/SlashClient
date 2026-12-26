package dev.slash3rss.slashclient.hud.skyup;

import dev.slash3rss.slashclient.hud.Compat;
import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.chat.ChatTabs;
import dev.slash3rss.slashclient.hud.config.HudConfig;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * SkyUp's boosts and job skills, read from their boss bars, with a banner and a sound:
 * - a boost ("Boost » Drop z mobów » 1 godz 59 min") about to run out, a set number of minutes before;
 * - a job skill ("Nawałnica (pozostało 1 min 14 sek)") over, and ready again once its cooldown (10 minutes
 *   from its end on SkyUp, a setting) has passed.
 * A bar gone with time still left on it (another sector, the server left) is not the end: only one gone in its
 * last seconds is.
 */
public final class SkyBoosts {
	private SkyBoosts() {}

	/** "Boost » Drop z mobów » 1 godz 59 min". */
	private static final Pattern BOOST = Pattern.compile("^\\s*Boost\\s*»\\s*(.+?)\\s*»\\s*(.+?)\\s*$");
	/** "Nawałnica (pozostało 1 min 14 sek)", a symbol before it. */
	private static final Pattern SKILL = Pattern.compile("^[^\\p{L}]*(\\p{L}[\\p{L} ]*?)\\s*\\(\\s*pozosta\\p{L}*\\s+(.+?)\\)\\s*$");
	private static final Pattern PART = Pattern.compile("(\\d+)\\s*(godz|h|min|m|sek|s)\\p{L}*", Pattern.CASE_INSENSITIVE);
	/** A bar that went with no more than this left ran out (its time is read once a second). */
	private static final long ENDED_WITHIN = 5_000;
	/** How long the bars may take to come back after a sector change. */
	private static final long BACK_WITHIN = 2_000;

	/** A boost or skill seen on a bar: when it ends as last read, and whether its warning was given. */
	private static final class Timer {
		long endsAt;
		boolean warned;
		long seenAt;
		/** How far off the time may be: a second, or a minute when the bar shows minutes only. */
		long slack;
	}

	private static final Map<String, Timer> boosts = new HashMap<>(), skills = new HashMap<>();
	/**
	 * Job skills on their cooldown: name → the time still to wait. SkyUp stops the cooldown while the player is
	 * logged out, so it counts down only while on SkyUp.
	 */
	private static final Map<String, Long> cooldowns = new HashMap<>();
	/** When the cooldowns were last counted down (-1: off SkyUp since). */
	private static long countedAt = -1;
	/** When the player came to this sector. */
	private static long backAt;

	/** As if on SkyUp (the in-game test's world). */
	public static boolean testWorld;
	/** For the test: the cooldown in ms instead of the setting's minutes (-1: the setting). */
	public static long cooldownForTest = -1;
	private static String lastForTest = "";

	static boolean onSkyUp(Minecraft mc) {
		if (testWorld) return true;
		var server = mc.getCurrentServer();
		return server != null && server.ip.toLowerCase(Locale.ROOT).contains("skyup.pl");
	}

	/** "1 godz 58 min", "1 min 14 sek", "45 sek" in ms; -1 when it says no time. */
	static long parse(String text) {
		Matcher m = PART.matcher(text);
		long ms = 0;
		boolean any = false;
		while (m.find()) {
			long n = SkyTaskParser.small(m.group(1));
			if (n < 0) return -1;
			String unit = m.group(2).toLowerCase(Locale.ROOT);
			ms += unit.startsWith("g") || unit.equals("h") ? n * 3_600_000 : unit.startsWith("m") ? n * 60_000 : n * 1_000;
			any = true;
		}
		return any ? ms : -1;
	}

	public static void tick(Minecraft mc) {
		HudConfig c = SlashHud.config;
		boolean between = mc.level == null || mc.player == null;
		if (c == null || !c.skyAlerts || (between ? !Compat.connected() : !onSkyUp(mc))) {
			boosts.clear();
			skills.clear();
			countedAt = -1;
			return;
		}
		if (between) {
			// on the way to another sector: what was on the bars is kept, the cooldowns stand still
			countedAt = -1;
			return;
		}
		if (mc.level.getGameTime() % 5 != 0) return;
		long now = System.currentTimeMillis();
		if (countedAt < 0) backAt = now;
		long passed = countedAt < 0 ? 0 : now - countedAt;
		countedAt = now;
		for (String bar : DungeonMap.bossBarTexts(mc)) {
			Matcher b = BOOST.matcher(bar);
			if (b.find()) {
				long left = parse(b.group(2));
				if (left >= 0) seen(boosts, b.group(1).strip(), left, b.group(2), now);
				continue;
			}
			Matcher s = SKILL.matcher(bar);
			if (s.find()) {
				long left = parse(s.group(2));
				if (left >= 0) {
					seen(skills, s.group(1).strip(), left, s.group(2), now);
					cooldowns.remove(s.group(1).strip());
				}
			}
		}
		// boosts about to run out, then gone
		long warnBefore = c.skyBoostWarn * 60_000L;
		for (var it = boosts.entrySet().iterator(); it.hasNext(); ) {
			var e = it.next();
			Timer t = e.getValue();
			if (t.seenAt == now) {
				if (warnBefore > 0 && !t.warned && t.endsAt - now <= warnBefore && t.endsAt > now) {
					t.warned = true;
					alert(mc, c, "boostSoon", e.getKey(), time(t.endsAt - now), boostLook(mc, e.getKey()));
				}
				continue;
			}
			if (comingBack(t, now)) continue;
			it.remove();
			if (c.skyBoostEnd && t.endsAt - now <= ENDED_WITHIN + t.slack) alert(mc, c, "boostEnd", e.getKey(), "", boostLook(mc, e.getKey()));
		}
		// skills about to end (a banner counting down to their end), over, then ready again after their cooldown
		long skillWarn = c.skySkillWarn * 1000L;
		for (var it = skills.entrySet().iterator(); it.hasNext(); ) {
			var e = it.next();
			Timer t = e.getValue();
			if (t.seenAt == now) {
				// only a bar with seconds says the end exactly
				if (skillWarn > 0 && !t.warned && t.slack == 0 && t.endsAt - now <= skillWarn && t.endsAt - now > 1000) {
					t.warned = true;
					String skill = e.getKey();
					alertUntil(mc, c, "skillSoon", skill, t.endsAt, skillLook(mc, skill));
				}
				continue;
			}
			if (comingBack(t, now)) continue;
			it.remove();
			if (t.endsAt - now > ENDED_WITHIN + t.slack) continue;
			if (c.skySkillEnd) alert(mc, c, "skillEnd", e.getKey(), "", skillLook(mc, e.getKey()));
			long cooldown = cooldownForTest >= 0 ? cooldownForTest : c.skySkillCooldown * 60_000L;
			if (c.skySkillReady && cooldown > 0) cooldowns.put(e.getKey(), cooldown + passed);
		}
		for (var it = cooldowns.entrySet().iterator(); it.hasNext(); ) {
			var e = it.next();
			e.setValue(e.getValue() - passed);
			if (e.getValue() > 0) continue;
			it.remove();
			alert(mc, c, "skillReady", e.getKey(), "", skillLook(mc, e.getKey()));
		}
	}

	/** Just after a sector change: a bar from the sector before, not shown again yet. */
	private static boolean comingBack(Timer t, long now) {
		return t.seenAt < backAt && now - backAt < BACK_WITHIN;
	}

	/** Each job's skill on SkyUp: its name on the bar → the job. */
	private static final Map<String, String> SKILL_JOBS = Map.of(
		"wiertło", "Górnik", "piła", "Drwal", "pług", "Farmer", "nawałnica", "Łowca",
		"rozbiórka", "Budowniczy", "sieci rybackie", "Rybak", "eskalacja", "Czarodziej");

	/** The job a skill belongs to, or null for one not known. */
	static String jobOf(String skill) {
		return SKILL_JOBS.get(skill.strip().toLowerCase(Locale.ROOT));
	}

	/**
	 * The item the skill is used with (skyup.pl/wiki/prace): the drill a pickaxe, the saw an axe, the plough a hoe,
	 * the storm a sword, the demolition a shovel, the nets a fishing rod, the escalation a potion; another skill
	 * its job's picture.
	 */
	static net.minecraft.world.item.Item skillIcon(String skill) {
		return switch (skill.strip().toLowerCase(Locale.ROOT)) {
			case "wiertło" -> Items.DIAMOND_PICKAXE;
			case "piła" -> Items.DIAMOND_AXE;
			case "pług" -> Items.DIAMOND_HOE;
			case "nawałnica" -> Items.DIAMOND_SWORD;
			case "rozbiórka" -> Items.DIAMOND_SHOVEL;
			case "sieci rybackie" -> Items.FISHING_ROD;
			case "eskalacja" -> Items.POTION;
			default -> {
				String job = jobOf(skill);
				yield job == null ? Items.IRON_PICKAXE : DungeonRun.jobIcon(job);
			}
		};
	}

	private static void seen(Map<String, Timer> map, String name, long left, String text, long now) {
		Timer t = map.computeIfAbsent(name, k -> new Timer());
		t.slack = text.toLowerCase(Locale.ROOT).matches(".*\\d+\\s*s.*") ? 0 : 60_000;
		long endsAt = now + left;
		// a new boost of the same kind (longer than the one before): warned again when it runs low
		if (endsAt > t.endsAt + 120_000) t.warned = false;
		t.endsAt = endsAt;
		t.seenAt = now;
	}

	/** "1 min 5 sek", "45 sek": how long is left, as SkyUp writes it. */
	static String time(long ms) {
		long s = Math.max(0, Math.round(ms / 1000.0));
		return s >= 60 ? Component.translatable("slashclient-hud.skyAlerts.minSec", s / 60, s % 60).getString()
			: Component.translatable("slashclient-hud.skyAlerts.sec", s).getString();
	}

	/**
	 * The jobs in SkyUp's order and their active skill's picture in its /prace menu: a head with the model
	 * 641 (the miner) to 647 (the wizard) from SkyUp's resource pack.
	 */
	private static final List<String> JOB_ORDER = List.of("Górnik", "Drwal", "Farmer", "Łowca", "Budowniczy", "Rybak", "Czarodziej");

	/** The beacon's boosts in its menu's order: a head with the model 960 (drop from generators) to 965 (animals' growth). */
	private static final List<String> BOOST_ORDER = List.of("drop z generatorów", "drop z mobów", "exp z mobów", "cięższe ryby", "wzrost roślin", "wzrost zwierząt");

	/** The boost as SkyUp's beacon menu draws it (with its pack loaded), else an item like it; a clock for one not known. */
	public static ItemStack boostLook(Minecraft mc, String boost) {
		String key = boost.strip().toLowerCase(Locale.ROOT);
		int at = BOOST_ORDER.indexOf(key);
		//#if MC >= 26.3
		if (at >= 0 && mc.getResourceManager().getNamespaces().contains("skyup")) {
			ItemStack head = new ItemStack(Items.PLAYER_HEAD);
			head.set(net.minecraft.core.component.DataComponents.CUSTOM_MODEL_DATA,
				new net.minecraft.world.item.component.CustomModelData(List.of(960f + at), List.of(), List.of(), List.of()));
			return head;
		}
		//#endif
		return new ItemStack(switch (key) {
			case "drop z generatorów" -> Items.COBBLESTONE;
			case "drop z mobów" -> Items.ROTTEN_FLESH;
			case "exp z mobów" -> Items.EXPERIENCE_BOTTLE;
			case "cięższe ryby" -> Items.COD;
			case "wzrost roślin" -> Items.WHEAT;
			case "wzrost zwierząt" -> Items.EGG;
			default -> Items.CLOCK;
		});
	}

	/** The skill as SkyUp's menu draws it (with its pack loaded), else the item it is used with. */
	public static ItemStack skillLook(Minecraft mc, String skill) {
		String job = jobOf(skill);
		int at = job == null ? -1 : JOB_ORDER.indexOf(job);
		//#if MC >= 26.3
		if (at >= 0 && mc.getResourceManager().getNamespaces().contains("skyup")) {
			ItemStack head = new ItemStack(Items.PLAYER_HEAD);
			head.set(net.minecraft.core.component.DataComponents.CUSTOM_MODEL_DATA,
				new net.minecraft.world.item.component.CustomModelData(List.of(641f + at), List.of(), List.of(), List.of()));
			return head;
		}
		//#endif
		return new ItemStack(skillIcon(skill));
	}

	private static void alert(Minecraft mc, HudConfig c, String key, String name, String left, ItemStack icon) {
		alert(mc, c, key, name, left, icon, 0);
	}

	/** A banner that counts down and goes when `endsAt` comes (a skill about to end). */
	private static void alertUntil(Minecraft mc, HudConfig c, String key, String name, long endsAt, ItemStack icon) {
		alert(mc, c, key, name, time(endsAt - System.currentTimeMillis()), icon, endsAt);
	}

	private static void alert(Minecraft mc, HudConfig c, String key, String name, String left, ItemStack icon, long endsAt) {
		String title = Component.translatable("slashclient-hud.skyAlerts." + key + "Title").getString();
		String text = Component.translatable("slashclient-hud.skyAlerts." + key, name, left).getString();
		lastForTest = title + ": " + text;
		//#if MC >= 26.3
		SkyReminder.Look look = key.startsWith("boost") ? SkyReminder.Look.BOOST : SkyReminder.Look.SKILL;
		if (endsAt > 0) SkyReminder.showUntil(look, title, ms -> Component.translatable("slashclient-hud.skyAlerts." + key, name, time(ms)).getString(), icon, endsAt);
		else SkyReminder.show(look, title, text, icon);
		//#endif
		String chosen = switch (key) {
			case "boostSoon" -> c.skyBoostSoonSound;
			case "skillSoon" -> c.skySkillSoonSound;
			case "boostEnd" -> c.skyBoostEndSound;
			case "skillEnd" -> c.skySkillEndSound;
			default -> c.skySkillReadySound;
		};
		String sound = chosen == null || chosen.equals("default") ? "" : chosen;
		mc.execute(() -> ChatTabs.playSound(mc, sound, c.skyAlertsVolume));
		// with the game in the background: on the desktop too, each kind as set
		boolean desktop = switch (key) {
			case "boostSoon" -> c.skyBoostSoonDesktop;
			case "boostEnd" -> c.skyBoostEndDesktop;
			case "skillReady" -> c.skySkillReadyDesktop;
			default -> false;
		};
		if (desktop && (!mc.isWindowActive() || backgroundForTest)) {
			desktopForTest = title + ": " + text;
			dev.slash3rss.slashclient.hud.social.Social.desktopNotify(title, text);
		}
	}

	/** For the test: the last desktop notification asked for; the game as if in the background. */
	public static String desktopForTest = "";
	public static boolean backgroundForTest;

	/** For the test: the last banner, "title: text". */
	public static String lastForTest() {
		return lastForTest;
	}

	/** For the test: nothing seen, nothing waiting. */
	public static void clearForTest() {
		boosts.clear();
		skills.clear();
		cooldowns.clear();
		countedAt = -1;
		desktopForTest = "";
		backgroundForTest = false;
		lastForTest = "";
	}
}

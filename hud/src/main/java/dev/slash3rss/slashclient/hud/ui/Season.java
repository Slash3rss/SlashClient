package dev.slash3rss.slashclient.hud.ui;

import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.client.gui.GuiGraphicsExtractor;

import java.time.LocalDate;

/**
 * The seasonal looks, as in the launcher: around Halloween (25 October – 2 November) SlashClient's menus
 * and loading screen turn orange and violet, with bats flying over them and the logo with a pumpkin; around
 * Poland's Independence Day (8 – 12 November) they turn white and red, with confetti drifting down, the logo
 * in white and red and "POLSKA GUROM!" on fire in the main menu; at Christmas (6 – 26 December) they turn red,
 * green and gold, with snow falling gently, the logo in a Santa hat and a golden "Wesołych Świąt!" in the main menu;
 * around the New Year (30 December – 2 January) night blue with gold and silver, fireworks bursting now and then,
 * gold sparkles on the logo and "Szczęśliwego Nowego Roku <year>!" in the main menu. "Wygląd sezonowy" in the HUD
 * window switches it off.
 */
public final class Season {
	private Season() {}

	public static final String HALLOWEEN = "halloween", INDEPENDENCE = "independence", CHRISTMAS = "christmas", NEW_YEAR = "newyear";

	/** For the tests: this season ("" none) whatever the date (null: the date decides). */
	public static String forTest;
	/** False when the launcher said the look is off (its setting or the admin's switch, slashclient-launcher.json). */
	public static boolean launcherAllows = true;

	/** The season now (HALLOWEEN, INDEPENDENCE, CHRISTMAS, NEW_YEAR), or null outside them or when the look is off. */
	public static String current() {
		if (forTest != null) return forTest.isEmpty() ? null : forTest;
		// (nor with the launcher's saving mode for slower computers)
		if (!launcherAllows || SlashHud.saver() || SlashHud.config != null && !SlashHud.config.seasonalLook) return null;
		LocalDate d = LocalDate.now();
		if ((d.getMonthValue() == 10 && d.getDayOfMonth() >= 25) || (d.getMonthValue() == 11 && d.getDayOfMonth() <= 2)) return HALLOWEEN;
		if (d.getMonthValue() == 11 && d.getDayOfMonth() >= 8 && d.getDayOfMonth() <= 12) return INDEPENDENCE;
		if (d.getMonthValue() == 12 && d.getDayOfMonth() >= 6 && d.getDayOfMonth() <= 26) return CHRISTMAS;
		// across the turn of the year
		if ((d.getMonthValue() == 12 && d.getDayOfMonth() >= 30) || (d.getMonthValue() == 1 && d.getDayOfMonth() <= 2)) return NEW_YEAR;
		return null;
	}

	public static boolean halloween() {
		return HALLOWEEN.equals(current());
	}

	public static boolean independence() {
		return INDEPENDENCE.equals(current());
	}

	public static boolean christmas() {
		return CHRISTMAS.equals(current());
	}

	public static boolean newYear() {
		return NEW_YEAR.equals(current());
	}

	/** The launcher's blue: the accent unless the player picked their own. */
	public static final int BLUE = 0xFF3B82F6;

	/** The player's own accent (HUD look settings), or 0 while it is the usual blue. */
	private static int own() {
		if (SlashHud.config == null) return 0;
		int c = SlashHud.config.accentColor | 0xFF000000;
		return c == BLUE ? 0 : c;
	}

	/** The accent's colours: the player's own, else orange for Halloween, red for Independence Day and Christmas, gold for the New Year, the launcher's blue otherwise. */
	public static int accent() {
		if (own() != 0) return own();
		String s = current();
		return HALLOWEEN.equals(s) ? 0xFFF97316 : INDEPENDENCE.equals(s) || CHRISTMAS.equals(s) ? 0xFFDC2626 : NEW_YEAR.equals(s) ? 0xFFFACC15 : 0xFF3B82F6;
	}

	public static int accentLight() {
		if (own() != 0) return Ui.blend(own(), 0xFFFFFFFF, 0.25f);
		String s = current();
		// Christmas' gold, the New Year's silver
		return HALLOWEEN.equals(s) ? 0xFFFB923C : INDEPENDENCE.equals(s) ? 0xFFF87171 : CHRISTMAS.equals(s) ? 0xFFFACC15 : NEW_YEAR.equals(s) ? 0xFFE2E8F0 : 0xFF60A5FA;
	}

	public static int accentDark() {
		if (own() != 0) return Ui.blend(own(), 0xFF000000, 0.35f);
		String s = current();
		// Christmas' green, the New Year's deep night blue
		return HALLOWEEN.equals(s) ? 0xFFC2410C : INDEPENDENCE.equals(s) ? 0xFFB91C1C : CHRISTMAS.equals(s) ? 0xFF16A34A : NEW_YEAR.equals(s) ? 0xFF1E3A8A : 0xFF1D4ED8;
	}

	/** Every window's accent (Ui) as the season says: called each tick, so the date, the setting or a test switch it at once. */
	public static void refresh() {
		String s = current();
		Ui.ACCENT = accent();
		Ui.ACCENT_LIGHT = accentLight();
		Ui.ACCENT_DARK = accentDark();
		Ui.ACCENT_PALE = own() != 0 ? Ui.blend(own(), 0xFFFFFFFF, 0.55f) : HALLOWEEN.equals(s) ? 0xFFFDBA74 : INDEPENDENCE.equals(s) ? 0xFFFECACA
			: CHRISTMAS.equals(s) ? 0xFFBBF7D0 : NEW_YEAR.equals(s) ? 0xFFFEF08A : 0xFF93C5FD;
	}

	private static final net.minecraft.resources.Identifier LOGO = net.minecraft.resources.Identifier.fromNamespaceAndPath("slashclient-hud", "icon-halloween.png");
	private static final net.minecraft.resources.Identifier LOGO_PL = net.minecraft.resources.Identifier.fromNamespaceAndPath("slashclient-hud", "icon-independence.png");
	private static final net.minecraft.resources.Identifier LOGO_XMAS = net.minecraft.resources.Identifier.fromNamespaceAndPath("slashclient-hud", "icon-christmas.png");
	private static final net.minecraft.resources.Identifier LOGO_NY = net.minecraft.resources.Identifier.fromNamespaceAndPath("slashclient-hud", "icon-newyear.png");

	/**
	 * The logo: orange with a pumpkin, red with the flag, in a Santa hat or with gold sparkles
	 * (scripts/make-season-logo.cjs), else `usual`.
	 */
	public static net.minecraft.resources.Identifier logo(net.minecraft.resources.Identifier usual) {
		String s = current();
		return HALLOWEEN.equals(s) ? LOGO : INDEPENDENCE.equals(s) ? LOGO_PL : CHRISTMAS.equals(s) ? LOGO_XMAS : NEW_YEAR.equals(s) ? LOGO_NY : usual;
	}

	/**
	 * The main menu's greeting: "POLSKA GUROM, <nick>!" (a Polish meme) on Independence Day, "Wesołych Świąt!"
	 * at Christmas, "Szczęśliwego Nowego Roku <year>!" around the New Year (the coming one still in December),
	 * else null (the usual one).
	 */
	public static net.minecraft.network.chat.Component greeting(String name) {
		String s = current();
		if (INDEPENDENCE.equals(s)) return net.minecraft.network.chat.Component.translatable("slashclient-hud.menu.helloIndependence", name);
		if (CHRISTMAS.equals(s)) return net.minecraft.network.chat.Component.translatable("slashclient-hud.menu.helloChristmas");
		if (!NEW_YEAR.equals(s)) return null;
		LocalDate d = LocalDate.now();
		return net.minecraft.network.chat.Component.translatable("slashclient-hud.menu.helloNewYear", String.valueOf(d.getMonthValue() == 12 ? d.getYear() + 1 : d.getYear()));
	}

	/** The season's greeting drawn its way, centred on `cx`: on fire on Independence Day, in glowing gold at Christmas and the New Year. */
	public static void greet(GuiGraphicsExtractor g, String text, int cx, int y, long ms, boolean still) {
		if (independence()) burning(g, text, cx, y, ms, still);
		else golden(g, text, cx, y, ms, still);
	}

	/**
	 * A festive line in gold, centred on `cx`: a soft golden glow behind it, a brighter gleam passing over the
	 * letters one by one and a small sparkle twinkling at each end.
	 */
	public static void golden(GuiGraphicsExtractor g, String text, int cx, int y, long ms, boolean still) {
		var font = net.minecraft.client.Minecraft.getInstance().font;
		int w = font.width(text), x0 = cx - w / 2;
		// the glow: many very faint gold rounded layers, each a little smaller, so it has no visible edge
		for (int k = 6; k >= 0; k--) Ui.round(g, x0 - 3 - k * 3, y - 2 - k, w + 6 + k * 6, 12 + k * 2, 6 + k, 0x07000000 | 0xFACC15);
		int at = x0;
		double gleam = still ? -10 : (ms / 90.0) % (text.length() + 14) - 4;
		for (int i = 0; i < text.length(); i++) {
			String ch = text.substring(i, i + 1);
			double near = Math.max(0, 1 - Math.abs(i - gleam) / 2.5);
			int color = Ui.blend(0xFFFACC15, 0xFFFEF9C3, (float) near);
			// a dark brown shadow keeps the gold readable over the panorama
			g.text(font, ch, at + 1, y + 1, 0xFF422006, false);
			g.text(font, ch, at, y, color, false);
			at += font.width(ch);
		}
		sparkle(g, x0 - 7, y + 3, still ? 2 : (int) Math.round(1 + 1.5 * (0.5 + 0.5 * Math.sin(ms / 300.0))));
		sparkle(g, x0 + w + 6, y + 3, still ? 2 : (int) Math.round(1 + 1.5 * (0.5 + 0.5 * Math.sin(ms / 300.0 + 2))));
	}

	/** A small four-pointed sparkle around (x, y), its arms `r` long. */
	private static void sparkle(GuiGraphicsExtractor g, int x, int y, int r) {
		g.fill(x - r, y, x + r + 1, y + 1, 0xE0FDE68A);
		g.fill(x, y - r, x + 1, y + r + 1, 0xE0FDE68A);
		g.fill(x, y, x + 1, y + 1, 0xFFFFFFFF);
	}

	/**
	 * A line on fire, centred on `cx`: one rolling edge of fire behind it (lower at its ends), orange-red with
	 * a shorter yellow heart, rising above the letters; the letters outlined dark red, flickering from
	 * yellow to orange one by one.
	 */
	public static void burning(GuiGraphicsExtractor g, String text, int cx, int y, long ms, boolean still) {
		var font = net.minecraft.client.Minecraft.getInstance().font;
		int w = font.width(text), x0 = cx - w / 2, left = x0 - 3, right = x0 + w + 3, foot = y + 6;
		for (int x = left; x < right; x++) {
			double n = still ? 0.6 * Math.sin(x * 0.35) + 0.4 * Math.sin(x * 0.9)
				: 0.5 * Math.sin(x * 0.35 + ms / 110.0) + 0.3 * Math.sin(x * 0.8 - ms / 70.0) + 0.2 * Math.sin(x * 1.7 + ms / 45.0);
			double taper = Math.sqrt(Math.max(0, Math.sin(Math.PI * (x - left + 0.5) / (right - left))));
			int outer = (int) Math.round((8 + 6 * (0.5 + 0.5 * n)) * taper), inner = (int) Math.round(outer * 0.5);
			for (int j = 0; j < outer; j++) {
				float t = j / (float) Math.max(1, outer);
				int c = t < 0.45f ? 0xDC2626 : t < 0.8f ? 0xF97316 : 0xFB923C;
				g.fill(x, foot - j, x + 1, foot - j + 1, (int) (0xE0 * (1 - t * 0.85f)) << 24 | c);
			}
			for (int j = 0; j < inner; j++) {
				float t = j / (float) Math.max(1, inner);
				g.fill(x, foot - j, x + 1, foot - j + 1, (int) (0xF0 * (1 - t * 0.8f)) << 24 | 0xFDE047);
			}
		}
		int at = x0;
		for (int i = 0; i < text.length(); i++) {
			String ch = text.substring(i, i + 1);
			double heat = still ? 0.5 : 0.5 + 0.5 * Math.sin(ms / 110.0 + i * 0.9);
			int color = heat > 0.5 ? 0xFFFEF08A : 0xFFFDBA74;
			// a dark red outline keeps the letters readable in the fire
			for (int[] o : new int[][] { { -1, 0 }, { 1, 0 }, { 0, -1 }, { 0, 1 } }) g.text(font, ch, at + o[0], y + o[1], 0xFF450A0A, false);
			g.text(font, ch, at, y, color, false);
			at += font.width(ch);
		}
	}

	/** How far something has gone by now at `speed` pixels a second, going round every `span`: the whole way since 1970 does not fit an int. */
	public static int moved(long ms, double speed, int span) {
		return (int) (ms / 1000.0 * speed % span);
	}

	/** A bat, 9×5 pixels, its wings up ('X' a pixel) and down. */
	private static final String[][] BAT = {
		{ "X.......X", "XX.....XX", "XXX.X.XXX", ".XXXXXXX.", "...X.X..." },
		{ "...X.X...", ".XXXXXXX.", "XXX.X.XXX", "XX.....XX", "X.......X" },
	};

	/**
	 * The season over a menu: Halloween's warm, violet tint and a few bats crossing the upper part of the
	 * screen, flapping as they go; Independence Day's white-to-red tint and white and red confetti drifting
	 * down; Christmas' snow; the New Year's night blue and fireworks. Standing still when `still`; nothing
	 * outside the seasons.
	 */
	public static void sky(GuiGraphicsExtractor g, int w, int h, long ms, boolean still) {
		String s = current();
		if (INDEPENDENCE.equals(s)) {
			confetti(g, w, h, ms, still);
			return;
		}
		if (CHRISTMAS.equals(s)) {
			snow(g, w, h, ms, still);
			return;
		}
		if (NEW_YEAR.equals(s)) {
			fireworks(g, w, h, ms, still);
			return;
		}
		if (!HALLOWEEN.equals(s)) return;
		g.fillGradient(0, 0, w, h, 0x26EA580C, 0x307E22CE);
		int bats = Math.max(3, Math.min(7, w / 70));
		for (int i = 0; i < bats; i++) {
			// each one its own height, speed and way, from its number: the same bats every frame
			int scale = 1 + (i % 3 == 0 ? 1 : 0);
			double speed = 9 + (i * 7 % 11);
			boolean left = i % 2 == 0;
			int span = w + 40;
			int base = (int) ((i * 97L) % span);
			int run = still ? 0 : moved(ms, speed, span);
			int x = Math.floorMod(base + (left ? -run : run), span) - 20;
			int y = 12 + (int) ((i * 53L) % Math.max(20, h / 2)) + (still ? 0 : (int) Math.round(Math.sin(ms / 700.0 + i) * 4));
			int frame = still ? 0 : (int) ((ms / 160 + i) % 2);
			bat(g, x, y, scale, frame);
		}
	}

	/** White and red scraps falling, each its own column, speed and sway; turning (thinner, wider) as they fall. */
	private static void confetti(GuiGraphicsExtractor g, int w, int h, long ms, boolean still) {
		g.fillGradient(0, 0, w, h, 0x14F8FAFC, 0x28DC2626);
		int count = Math.max(12, Math.min(40, w / 14));
		for (int i = 0; i < count; i++) {
			int span = h + 20;
			double speed = 12 + (i * 13 % 17);
			int fall = still ? 0 : moved(ms, speed, span);
			int y = Math.floorMod((int) ((i * 131L) % span) + fall, span) - 10;
			int x = (int) ((i * 211L) % Math.max(1, w)) + (still ? 0 : (int) Math.round(Math.sin(ms / 900.0 + i) * 6));
			int size = 2 + i % 2;
			int turn = still ? size : Math.max(1, (int) Math.round(size * Math.abs(Math.cos(ms / 400.0 + i))));
			int color = i % 2 == 0 ? 0xB0F8FAFC : 0xC0DC2626;
			g.fill(x, y, x + size, y + turn, color);
		}
	}

	/** Snowflakes falling slowly and swaying, nearer ones bigger and quicker; a red-to-green winter tint under them. */
	private static void snow(GuiGraphicsExtractor g, int w, int h, long ms, boolean still) {
		g.fillGradient(0, 0, w, h, 0x18DC2626, 0x2016A34A);
		int count = Math.max(20, Math.min(70, w / 9));
		for (int i = 0; i < count; i++) {
			boolean near = i % 4 == 0;
			int span = h + 10;
			double speed = (near ? 14 : 7) + (i * 7 % 6);
			int fall = still ? 0 : moved(ms, speed, span);
			int y = Math.floorMod((int) ((i * 137L) % span) + fall, span) - 5;
			int x = (int) ((i * 199L) % Math.max(1, w)) + (still ? 0 : (int) Math.round(Math.sin(ms / 1400.0 + i * 1.7) * (near ? 5 : 3)));
			if (near) {
				// a little cross of a flake, its middle brightest
				g.fill(x - 1, y, x + 2, y + 1, 0x90F8FAFC);
				g.fill(x, y - 1, x + 1, y + 2, 0x90F8FAFC);
				g.fill(x, y, x + 1, y + 1, 0xE0FFFFFF);
			} else {
				g.fill(x, y, x + 1, y + 1, i % 3 == 0 ? 0xC0FFFFFF : 0x80E2E8F0);
			}
		}
	}

	/** Gold, silver and a few coloured sparks. */
	private static final int[] SPARKS = { 0xFACC15, 0xE2E8F0, 0xFDE68A, 0xF8FAFC, 0xFB7185, 0x93C5FD };

	/**
	 * Fireworks over the night-blue tint: a few at a time in the upper part of the screen, each bursting in its
	 * own place, its sparks flying out, slowing, sinking a little and fading, then a pause before the next.
	 * Still: each one drawn once, mid-burst.
	 */
	private static void fireworks(GuiGraphicsExtractor g, int w, int h, long ms, boolean still) {
		g.fillGradient(0, 0, w, h, 0x601E3A8A, 0x300A0D14);
		int count = Math.max(3, Math.min(6, w / 110));
		long period = 2800;
		for (int i = 0; i < count; i++) {
			long t0 = still ? 0 : ms + i * period / count + i * 377L;
			long round = Math.floorDiv(t0, period);
			// the burst lasts the first 75 % of its period, then the sky is clear there for a moment
			float t = still ? 0.45f : Math.floorMod(t0, period) / (period * 0.75f);
			if (t > 1) continue;
			// each round of each firework its own place and colour, from its numbers
			long seed = (i + 1) * 7919L + round * 104729L;
			// at the sides, by turns: the middle has the logo, the name and the greeting
			int side = (int) Math.floorMod(seed * 31, (long) Math.max(1, (int) (w * 0.22)));
			int cx = (i + round) % 2 == 0 ? (int) (w * 0.06) + side : (int) (w * 0.72) + side;
			int cy = (int) (h * 0.1) + (int) Math.floorMod(seed * 17, (long) Math.max(1, (int) (h * 0.22)));
			int color = SPARKS[(int) Math.floorMod(seed, (long) SPARKS.length)];
			int radius = 24 + (int) Math.floorMod(seed * 13, 18L);
			float out = 1 - (1 - t) * (1 - t);
			int alpha = (int) (0xFF * (1 - t * t * t));
			if (alpha <= 0) continue;
			// a bright flash in the middle at first
			if (t < 0.2f) g.fill(cx - 1, cy - 1, cx + 2, cy + 2, (int) (0xFF * (1 - t / 0.2f)) << 24 | 0xFFFFFF);
			int sparks = 16;
			for (int k = 0; k < sparks; k++) {
				double a = k * Math.PI * 2 / sparks + round;
				double r = radius * out;
				int sx = cx + (int) Math.round(Math.cos(a) * r), sy = cy + (int) Math.round(Math.sin(a) * r + t * t * 6);
				// the spark itself, a little cross while it is young
				g.fill(sx, sy, sx + 1, sy + 1, alpha << 24 | 0xFFFFFF);
				if (t < 0.6f) {
					g.fill(sx - 1, sy, sx + 2, sy + 1, (alpha * 3 / 4) << 24 | color);
					g.fill(sx, sy - 1, sx + 1, sy + 2, (alpha * 3 / 4) << 24 | color);
				}
				// a fading trail behind it
				for (int j = 1; j <= 3; j++) {
					double back = 1 - j * 0.12;
					int tx = cx + (int) Math.round(Math.cos(a) * r * back), ty = cy + (int) Math.round(Math.sin(a) * r * back + t * t * 6 * back);
					g.fill(tx, ty, tx + 1, ty + 1, (alpha * (4 - j) / 5) << 24 | color);
				}
			}
		}
	}

	private static void bat(GuiGraphicsExtractor g, int x, int y, int scale, int frame) {
		String[] rows = BAT[frame];
		for (int r = 0; r < rows.length; r++) {
			for (int c = 0; c < rows[r].length(); c++) {
				if (rows[r].charAt(c) != 'X') continue;
				g.fill(x + c * scale, y + r * scale, x + (c + 1) * scale, y + (r + 1) * scale, 0xE0140A1E);
			}
		}
	}
}

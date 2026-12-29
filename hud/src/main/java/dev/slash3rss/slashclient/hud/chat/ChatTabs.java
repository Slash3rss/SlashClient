package dev.slash3rss.slashclient.hud.chat;

import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.network.chat.Component;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;
import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.Compat;
import dev.slash3rss.slashclient.hud.config.HudConfig;
import dev.slash3rss.slashclient.hud.players.TabStatus;
import dev.slash3rss.slashclient.hud.ui.HudEditScreen;

/**
 * Chat tabs: "All" plus the player's own tabs, each catching lines by text or regex.
 * The game's chat already has a filter for visible lines; switching tabs sets it.
 * Tabs that are not open count the lines they caught since they were last looked at.
 */
public final class ChatTabs {
	private ChatTabs() {}

	/** -1 = "All". */
	private static int active = -1;
	/** What the search box over the open chat looks for ("" = nothing). */
	private static String search = "";
	/** The same as written in the box: a resized game window makes the box anew. */
	private static String searchText = "";
	private static final Map<Integer, Integer> unread = new HashMap<>();
	/** Lines that named the player since the chat was last open. */
	private static int mentions;
	private static long lastChime;

	public static void lastChimeForTest(long at) {
		lastChime = at;
	}
	private static final Map<String, Pattern> compiled = new HashMap<>();

	public static void register() {
		ChatTabInput.register();
		ScreenEvents.AFTER_INIT.register((mc, screen, width, height) -> {
			if (!(screen instanceof ChatScreen)) return;
			chatOpened();
			int x = 2;
			int y = height - 29;
			int h = 13;
			List<Button> buttons = new ArrayList<>();
			if (active >= 0 && active < SlashHud.config.chatTabs.size() && SlashHud.config.chatTabs.get(active).window != null) select(-1);
			for (int i = -1; i < SlashHud.config.chatTabs.size(); i++) {
				int index = i;
				if (i >= 0 && SlashHud.config.chatTabs.get(i).window != null) continue;
				// room for the label and a two-digit count, so the row does not move as lines come in
				int w = ChatTabButton.widthFor(label(i), Math.max(10, unread.getOrDefault(i, 0)));
				buttons.add(new ChatTabButton(x, y, w, h, () -> label(index), () -> unread.getOrDefault(index, 0), () -> active == index, null, btn -> select(index)).mention(mentionTab(index)).detachable(index, y));
				x += w + 3;
			}
			ChatTabButton edit = new ChatTabButton(x, y, 17, h, () -> Component.translatable("slashclient-hud.chat.tabs"), () -> 0, () -> false, "sliders",
				btn -> mc.setScreenAndShow(new HudEditScreen("chatTabs")));
			edit.setTooltip(net.minecraft.client.gui.components.Tooltip.create(Component.translatable("slashclient-hud.chat.tabs")));
			buttons.add(edit);
			Screens.getWidgets(screen).addAll(buttons);
			// Esc in the middle of a drag never lets the button go: no tab stays stuck to the cursor
			// next time, and a window moved before Esc keeps where it got to
			dragging = -1;
			ScreenEvents.remove(screen).register(s -> {
				dragging = -1;
				ChatWindows.scrollToNewest();
				SlashHud.config.save();
			});
			// the wheel over a pulled-out window scrolls its lines (elsewhere the chat's own)
			net.fabricmc.fabric.api.client.screen.v1.ScreenMouseEvents.allowMouseScroll(screen).register((s, mx, my, sideways, v) -> !ChatWindows.scroll(mx, my, v));
			// pulled-out tabs: drawn under their handles, dragged by their title, docked back with the ×
			ScreenEvents.beforeExtract(screen).register((s, g, mouseX, mouseY, delta) -> ChatWindows.drawOpen(g, mc));
			ChatWindows.addHandles(screen, width, height, () -> mc.execute(() -> Compat.relayout(screen)));
			// the windows' own typing lines, and the open tab's reply prefix in front of the chat's line
			ChatTabInput.addFields(screen, width, height);
			// a tab being dragged out shows where its window will go
			ScreenEvents.afterExtract(screen).register((s, g, mouseX, mouseY, delta) -> drawDrag(g, mouseX, mouseY));
			// a search box on the right of the same row; it filters the chat until it is closed
			if (SlashHud.config.chatSearch) {
				int bw = 130, bx = width - bw - 2;
				// borderless text on our own rounded field, like the HUD window's search
				// clicked to search; the arrow keys and Tab never move into it (they belong to the chat's input)
				EditBox box = new EditBox(mc.font, bx + 16, y + 3, bw - 20, 9, Component.translatable("slashclient-hud.chat.search")) {
					@Override
					public net.minecraft.client.gui.ComponentPath nextFocusPath(net.minecraft.client.gui.navigation.FocusNavigationEvent event) {
						return null;
					}
				};
				box.setBordered(false);
				box.setTextColor(dev.slash3rss.slashclient.hud.ui.Ui.TEXT);
				box.setHint(Component.translatable("slashclient-hud.chat.search"));
				box.setMaxLength(64);
				box.setValue(searchText);
				box.setResponder(ChatTabs::searchFor);
				Screens.getWidgets(screen).add(box);
				ScreenEvents.beforeExtract(screen).register((s, g, mouseX, mouseY, delta) -> {
					dev.slash3rss.slashclient.hud.ui.Ui.round(g, bx, y, bw, h, 5, 0xD0111622);
					dev.slash3rss.slashclient.hud.ui.Ui.roundOutline(g, bx, y, bw, h, 5, box.isFocused() ? dev.slash3rss.slashclient.hud.ui.Ui.withAlpha(dev.slash3rss.slashclient.hud.ui.Ui.ACCENT, 0x99) : dev.slash3rss.slashclient.hud.ui.Ui.BORDER);
					dev.slash3rss.slashclient.hud.ui.Ui.icon(g, "search", bx + 5, y + 3, 7, dev.slash3rss.slashclient.hud.ui.Ui.MUTED);
				});
				ScreenEvents.remove(screen).register(s -> {
					searchText = "";
					if (search.isEmpty()) return;
					search = "";
					apply();
				});
			}
		});
	}

	private static Component label(int index) {
		if (index < 0) return Component.translatable("slashclient-hud.chat.all");
		if (index >= SlashHud.config.chatTabs.size()) return Component.empty();
		return Component.literal(SlashHud.config.chatTabs.get(index).name);
	}

	public static void select(int index) {
		active = index;
		unread.remove(index);
		apply();
		if (Compat.screen(Minecraft.getInstance()) instanceof ChatScreen chat) ChatTabInput.fitMain(chat);
	}

	/** The open tab in the chat's row, or null for "All" (a pulled-out tab is never the open one). */
	static HudConfig.ChatTab activeTab() {
		List<HudConfig.ChatTab> tabs = SlashHud.config.chatTabs;
		return active >= 0 && active < tabs.size() && tabs.get(active).window == null ? tabs.get(active) : null;
	}

	/** The search box's text (also for the in-game test). */
	public static void searchFor(String text) {
		searchText = text;
		search = text.strip().toLowerCase(Locale.ROOT);
		apply();
	}

	// ---------- pulling a tab out ----------

	/** The tab being dragged out of the row (-1 = none). */
	public static int dragging = -1;

	/** While dragging: the window's outline where it would land, once it is above the row. */
	private static void drawDrag(net.minecraft.client.gui.GuiGraphicsExtractor g, int mx, int my) {
		if (dragging < 0 || dragging >= SlashHud.config.chatTabs.size()) return;
		int w = ChatWindows.width(1f), h = ChatWindows.height(1f);
		int x = Math.max(0, Math.min(g.guiWidth() - w, mx - w / 2)), y = Math.max(0, Math.min(g.guiHeight() - h, my - 6));
		dev.slash3rss.slashclient.hud.ui.Ui.round(g, x, y, w, h, 6, dev.slash3rss.slashclient.hud.ui.Ui.withAlpha(dev.slash3rss.slashclient.hud.ui.Ui.ACCENT, 0x60));
		dev.slash3rss.slashclient.hud.ui.Ui.roundOutline(g, x, y, w, h, 6, dev.slash3rss.slashclient.hud.ui.Ui.withAlpha(dev.slash3rss.slashclient.hud.ui.Ui.ACCENT_LIGHT, 0xC0));
		Component hint = dev.slash3rss.slashclient.hud.ui.Ui.tr("slashclient-hud.chat.window.drop", SlashHud.config.chatTabs.get(dragging).name);
		dev.slash3rss.slashclient.hud.ui.Ui.centered(g, dev.slash3rss.slashclient.hud.ui.Ui.fit(hint, w - 12), x + w / 2, y + h / 2 - 4, 0xFFFFFFFF);
	}

	/** A tab let go above the row: its own window there, and the chat shown without its lines. */
	static void detach(int index, int mx, int my) {
		dragging = -1;
		if (index < 0 || index >= SlashHud.config.chatTabs.size()) return;
		Minecraft mc = Minecraft.getInstance();
		var screen = Compat.screen(mc);
		if (screen == null) return;
		HudConfig.ChatTab tab = SlashHud.config.chatTabs.get(index);
		tab.window = HudConfig.Placement.at(0, 0);
		int w = ChatWindows.width(1f), h = ChatWindows.height(1f);
		ChatWindows.moveTo(tab, mx - w / 2, my - 6, screen.width, screen.height);
		// the window starts with what the tab already caught, not empty
		ChatWindows.backfill(tab);
		unread.remove(index);
		if (active == index) active = -1;
		SlashHud.config.save();
		apply();
		mc.execute(() -> Compat.relayout(screen));
	}

	/** The settings changed what "All" shows: the chat's filter again. */
	public static void reapply() {
		apply();
	}

	/** Sets the game's chat filter for the open tab. */
	static void apply() {
		var chat = Compat.chat(Minecraft.getInstance());
		if (active >= SlashHud.config.chatTabs.size()) active = -1;
		HudConfig.ChatTab tab = active < 0 ? null : SlashHud.config.chatTabs.get(active);
		String query = search;
		// "All" shows everything, unless the player wants what pulled-out tabs catch only in their windows
		List<HudConfig.ChatTab> out = SlashHud.config.chatWindowsOnly
			? SlashHud.config.chatTabs.stream().filter(t -> t.window != null).toList()
			: List.of();
		Compat.setChatFilter(chat, m -> {
			String text = m.content().getString();
			boolean inTab = tab == null ? out.stream().noneMatch(t -> matches(t, text)) : matches(tab, text);
			return inTab && (query.isEmpty() || text.toLowerCase(Locale.ROOT).contains(query));
		});
	}

	/** The last mention sound chosen (for the test). */
	public static String lastSound;

	/** The sounds a tab's mention can have, in the order the setting cycles through them ("" = the usual bell), then the shared ones. */
	public static final String[] SOUNDS = dev.slash3rss.slashclient.hud.Sounds.with("", "none", "pling", "chime", "harp", "orb", "amethyst", "hat");

	/** A mention's sound, also as a preview when the setting is changed, at the mentions' volume. */
	public static void playSound(Minecraft mc, String sound) {
		playSound(mc, sound, SlashHud.config == null ? 70 : SlashHud.config.chatMentionVolume);
	}

	/** One of these sounds at `volume` (0–100): SkyUp's reminders pick them too, each at its own volume. */
	public static void playSound(Minecraft mc, String sound, int volume) {
		lastSound = sound;
		if ("none".equals(sound)) return;
		if (sound.startsWith(dev.slash3rss.slashclient.hud.SoundFiles.PREFIX)) {
			dev.slash3rss.slashclient.hud.Sounds.playFile(sound, 1f, volume);
			return;
		}
		// "chime" is the note block's here (older than the shared list); "" and anything unknown, the usual bell
		if ("chime".equals(sound)) dev.slash3rss.slashclient.hud.Sounds.play(net.minecraft.sounds.SoundEvents.NOTE_BLOCK_CHIME.value(), 1.4f, volume);
		else dev.slash3rss.slashclient.hud.Sounds.play(dev.slash3rss.slashclient.hud.Sounds.event(sound) == null ? "bell" : sound, volume);
	}

	/** A new line in chat: tabs that catch it and are not open count it; a line with our nick chimes. */
	public static void onMessage(String text) {
		Minecraft mc = Minecraft.getInstance();
		if (SlashHud.config.chatMentions && mc.player != null && mentions(text, mc.player.getName().getString())) {
			if (!(Compat.screen(mc) instanceof ChatScreen)) mentions++;
			long now = System.currentTimeMillis();
			// several lines at once ring once
			if (now - lastChime > 700) {
				lastChime = now;
				// the first tab catching the line with a sound of its own decides it
				String sound = "";
				for (HudConfig.ChatTab t : SlashHud.config.chatTabs) if (!t.sound().isEmpty() && matches(t, text)) {
					sound = t.sound();
					break;
				}
				playSound(mc, sound);
			}
		}
		List<HudConfig.ChatTab> tabs = SlashHud.config.chatTabs;
		for (int i = 0; i < tabs.size(); i++) {
			if (i != active && tabs.get(i).window == null && matches(tabs.get(i), text)) unread.merge(i, 1, Integer::sum);
		}
	}

	/**
	 * Whether a line belongs in the tab: it matches one of the patterns (or there are none, but there
	 * are exclusions: "everything except"), and none of the exclusions.
	 */
	/**
	 * Whether a line names the player: the nick as a word, not counting the line's own sender
	 * ("<Nick> …", "[VIP] Nick: …", "Nick » …"), so your own messages do not ring.
	 */
	public static boolean mentions(String text, String nick) {
		if (nick == null || nick.isEmpty() || text == null) return false;
		String rest = withoutOwnName(text, nick);
		return nickPatterns(nick).word().matcher(rest).find();
	}

	/** A line without the player's own name as its sender ("<Nick> …", "[VIP] Nick » …"): their own lines never name them. */
	static String withoutOwnName(String text, String nick) {
		if (nick == null || nick.isEmpty()) return text;
		return nickPatterns(nick).sender().matcher(text).replaceFirst("");
	}

	/** The nick as a word and as a line's sender, made once per nick (it is the same for every line). */
	private record NickPatterns(String nick, Pattern word, Pattern sender) {}

	private static volatile NickPatterns nickPatterns;

	private static NickPatterns nickPatterns(String nick) {
		NickPatterns p = nickPatterns;
		if (p != null && p.nick().equals(nick)) return p;
		p = new NickPatterns(nick,
			Pattern.compile("(?<![A-Za-z0-9_])" + Pattern.quote(nick) + "(?![A-Za-z0-9_])", Pattern.CASE_INSENSITIVE),
			// "*+": a repeated group that may be given back takes stack for each repeat, and thousands of "[]" from a server closed the game
			Pattern.compile("^(?:\\[[^\\]]{0,24}\\]\\s*+)*+<?" + Pattern.quote(nick) + ">?\\s*[:»>\\-]", Pattern.CASE_INSENSITIVE));
		nickPatterns = p;
		return p;
	}

	/** The open chat shows them in the "@" tab: the badge over the closed chat starts again. */
	static void chatOpened() {
		mentions = 0;
	}

	/** Over the closed chat, where the tabs sit when it is open: a red "@ 2" while someone named you. */
	public static void drawMentionBadge(net.minecraft.client.gui.GuiGraphicsExtractor g, Minecraft mc) {
		if (mentions <= 0 || !SlashHud.config.chatMentions || Compat.screen(mc) instanceof ChatScreen) return;
		Component text = dev.slash3rss.slashclient.hud.ui.Ui.bold("@ " + (mentions > 99 ? "99+" : mentions));
		int tw = dev.slash3rss.slashclient.hud.ui.Ui.width(text), w = tw + 12, h = 13, x = 2, y = g.guiHeight() - 29;
		// a slow pulse of its own colour, so it is seen without being in the way (a glow around it looks muddy over the world)
		float pulse = 0.5f + 0.5f * (float) Math.sin(System.currentTimeMillis() / 300.0);
		dev.slash3rss.slashclient.hud.ui.Ui.round(g, x, y + 1, w, h, 6, 0x50000000);
		// one rounded pill: lighter red at the top, darker at the bottom, a thin darker edge
		dev.slash3rss.slashclient.hud.ui.Ui.roundGradient(g, x, y, w, h, 6, dev.slash3rss.slashclient.hud.ui.Ui.blend(0xFFEF4444, 0xFFF87171, pulse), 0xFFC81E1E);
		dev.slash3rss.slashclient.hud.ui.Ui.roundOutline(g, x, y, w, h, 6, 0x80991B1B);
		dev.slash3rss.slashclient.hud.ui.Ui.draw(g, text, x + (w - tw) / 2, y + 3, 0xFFFFFFFF);
	}

	/** Tabs that catch the player's nick count in red, like a mention. */
	static boolean mentionTab(int index) {
		if (index < 0 || index >= SlashHud.config.chatTabs.size()) return false;
		return SlashHud.config.chatTabs.get(index).patterns.stream().anyMatch(p -> p != null && p.contains("{nick}"));
	}

	public static boolean matches(HudConfig.ChatTab tab, String text) {
		List<String> excludes = tab.excludes();
		boolean any = tab.patterns.stream().anyMatch(p -> p != null && !p.isBlank());
		boolean caught = any ? anyMatches(tab.regex, tab.patterns, text) : excludes.stream().anyMatch(p -> p != null && !p.isBlank());
		return caught && !anyMatches(tab.regex, excludes, text);
	}

	private static boolean anyMatches(boolean regex, List<String> patterns, String text) {
		String nick = Minecraft.getInstance().player == null ? "" : Minecraft.getInstance().player.getName().getString();
		for (String raw : patterns) {
			if (raw == null || raw.isBlank()) continue;
			// "{nick}": named by someone else, not in the player's own line
			String in = raw.contains("{nick}") ? withoutOwnName(text, nick) : text;
			if (regex) {
				if (finds(raw.replace("{nick}", Pattern.quote(nick)), in)) return true;
			} else {
				String needle = raw.replace("{nick}", nick).toLowerCase(Locale.ROOT);
				if (!needle.isEmpty() && in.toLowerCase(Locale.ROOT).contains(needle)) return true;
			}
		}
		return false;
	}

	/** Reads one pattern may take on one line: a few milliseconds, and far more than a sensible one needs. */
	private static final int STEP_BUDGET = 1_000_000;

	/**
	 * Whether the pattern is in the text. One that would take forever (a tab can come from someone else's share code)
	 * is stopped and counts as broken from then on: it would freeze the game on every chat line.
	 */
	private static boolean finds(String regex, String text) {
		Pattern p = pattern(regex);
		if (p == null) return false;
		try {
			return p.matcher(new TabStatus.Budget(text, new int[] { STEP_BUDGET })).find();
		} catch (TabStatus.TooSlow | StackOverflowError e) {
			compiled.put(regex, BROKEN);
			SlashHud.LOG.warn("SlashClient: a chat tab's pattern is too slow and is not used: {}", regex);
			return false;
		}
	}

	/** Compiled once per pattern; a broken pattern simply catches nothing. */
	private static Pattern pattern(String regex) {
		// a broken one is remembered as broken too, not compiled (and failed) again for every chat line
		Pattern p = compiled.computeIfAbsent(regex, r -> {
			try {
				return Pattern.compile(r);
			} catch (PatternSyntaxException e) {
				return BROKEN;
			}
		});
		return p == BROKEN ? null : p;
	}

	private static final Pattern BROKEN = Pattern.compile("(?!)");

	/** Checks a pattern for the editor; null when it is fine, else the problem. */
	public static String problem(String regex) {
		try {
			Pattern.compile(regex);
			return null;
		} catch (PatternSyntaxException e) {
			return e.getDescription();
		}
	}

	/** A tab's patterns as one line for the editor: separated by commas, or the one regular expression. */
	public static String joined(HudConfig.ChatTab t) {
		return t.regex ? (t.patterns.isEmpty() ? "" : t.patterns.get(0)) : String.join(", ", t.patterns);
	}

	public static String joinedExcludes(HudConfig.ChatTab t) {
		List<String> ex = t.excludes();
		return t.regex ? (ex.isEmpty() ? "" : ex.get(0)) : String.join(", ", ex);
	}

	public static void setExcludes(HudConfig.ChatTab t, String value) {
		List<String> ex = t.excludes();
		ex.clear();
		if (t.regex) {
			if (!value.isBlank()) ex.add(value);
		} else Arrays.stream(value.split(",")).map(String::trim).filter(s -> !s.isEmpty()).forEach(ex::add);
	}

	public static void setPatterns(HudConfig.ChatTab t, String value) {
		t.patterns.clear();
		if (t.regex) t.patterns.add(value);
		else Arrays.stream(value.split(",")).map(String::trim).filter(s -> !s.isEmpty()).forEach(t.patterns::add);
	}

	/** After tabs were edited: counts belong to positions, so they start over. */
	public static void changed() {
		unread.clear();
		compiled.clear();
		apply();
	}
}

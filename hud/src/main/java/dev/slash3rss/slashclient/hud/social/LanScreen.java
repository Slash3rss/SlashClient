package dev.slash3rss.slashclient.hud.social;

import com.mojang.blaze3d.platform.InputConstants;
import dev.slash3rss.slashclient.hud.ui.Ui;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * "Świat dla znajomych": the friends asking to join the open world now (let in or refuse), and who may join:
 * all friends, the ones picked or nobody, whether to ask first, and how many at once. What was changed is
 * saved on leaving the window.
 */
public class LanScreen extends Screen {
	private record Hit(int x, int y, int w, int h, Runnable action, String name) {
		Hit(int x, int y, int w, int h, Runnable action) {
			this(x, y, w, h, action, "");
		}
	}

	private static final int ROW = 22, MOST = 100;
	private static final String[] MODES = { "all", "some", "off" };
	private final Screen parent;
	private final List<Hit> hits = new ArrayList<>();
	private int px, py, pw, ph, scroll;
	/** The rules as edited here; null until the server's came. */
	private LanWorlds.Rules edited;

	public LanScreen(Screen parent) {
		super(Component.translatable("slashclient-hud.lan.title"));
		this.parent = parent;
		edited = LanWorlds.rules();
		if (edited == null) LanWorlds.fetch();
	}

	@Override
	protected void init() {
		pw = Math.min(width - 24, 320);
		ph = Math.min(height - 24, 280);
		px = (width - pw) / 2;
		py = (height - ph) / 2;
	}

	private void edit(String mode, List<String> friends, boolean ask, int max) {
		edited = new LanWorlds.Rules(mode, friends, ask, max);
	}

	@Override
	public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
		//#if MC < 1.21.6
		//$ extractBackground(g, mx, my, delta);
		//#endif
		hits.clear();
		if (edited == null) edited = LanWorlds.rules();
		Ui.panel(g, px, py, pw, ph);
		Ui.begin("lan rules", px, py, pw, ph);
		Ui.icon(g, "world", px + 14, py + 11, 10, Ui.ACCENT_LIGHT);
		Ui.draw(g, Ui.fit(Ui.trBold("slashclient-hud.lan.title"), pw - 70), px + 30, py + 12, Ui.TEXT);
		Ui.button(g, "lan:close", px + pw - 26, py + 7, 18, 18, "close", Component.empty(), false, mx, my);
		hits.add(new Hit(px + pw - 26, py + 7, 18, 18, this::onClose));
		g.fill(px + 1, py + 30, px + pw - 1, py + 31, Ui.BORDER);
		int x = px + 10, w = pw - 20, y = py + 37;

		for (LanWorlds.Ask a : LanWorlds.asking()) {
			if (y + ROW > py + ph - 120) break;
			Ui.round(g, x, y, w, ROW - 2, 4, Ui.withAlpha(Ui.ACCENT, 0x2A));
			Component no = Ui.tr("slashclient-hud.lan.refuse"), yes = Ui.tr("slashclient-hud.lan.letIn");
			int nw = Ui.buttonWidth(no, "close", 16, 2), yw = Ui.buttonWidth(yes, "check", 16, 2);
			int right = x + w - 2;
			String id = a.id();
			Ui.button(g, "lan:no:" + id, right - nw, y + 2, nw, 16, "close", no, false, mx, my);
			hits.add(new Hit(right - nw, y + 2, nw, 16, () -> answer(id, false)));
			Ui.button(g, "lan:yes:" + id, right - nw - 4 - yw, y + 2, yw, 16, "check", yes, true, mx, my);
			hits.add(new Hit(right - nw - 4 - yw, y + 2, yw, 16, () -> answer(id, true), "yes"));
			Ui.draw(g, Ui.fit(Ui.trBold("slashclient-hud.lan.asks", a.name()), w - nw - yw - 20), x + 7, y + 6, Ui.TEXT);
			y += ROW + 2;
		}

		LanWorlds.Rules r = edited;
		if (r == null) {
			Ui.wrapped(g, Ui.tr("slashclient-hud.lan.noRules"), x + 4, y + 6, w - 8, Ui.MUTED);
			Ui.end();
			super.extractRenderState(g, mx, my, delta);
			return;
		}
		Ui.draw(g, Ui.fit(Ui.tr("slashclient-hud.lan.who"), w), x + 2, y + 2, Ui.TEXT_2);
		y += 14;
		int bw = (w - 8) / 3;
		for (int i = 0; i < 3; i++) {
			String mode = MODES[i];
			int bx = x + i * (bw + 4);
			Ui.button(g, "lan:mode:" + mode, bx, y, bw, 18, Ui.tr("slashclient-hud.lan.who." + mode), mode.equals(r.mode()), mx, my);
			hits.add(new Hit(bx, y, bw, 18, () -> edit(mode, r.friends(), r.ask(), r.max()), mode));
		}
		y += 24;
		if (!"off".equals(r.mode())) {
			Ui.draw(g, Ui.fit(Ui.tr("slashclient-hud.lan.askFirst"), w - 30), x + 2, y + 3, Ui.TEXT);
			Ui.toggle(g, "lan:ask", x + w - 22, y + 2, r.ask());
			hits.add(new Hit(x, y, w, 15, () -> edit(r.mode(), r.friends(), !r.ask(), r.max())));
			y += 18;
			Component count = r.max() == 0 ? Ui.tr("slashclient-hud.lan.noLimit") : Ui.text(String.valueOf(r.max()));
			Ui.draw(g, Ui.fit(Ui.tr("slashclient-hud.lan.most"), w - 100), x + 2, y + 4, Ui.TEXT);
			step(g, x + w - 16, y, "+", r, 1, mx, my);
			step(g, x + w - 92, y, "−", r, -1, mx, my);
			Ui.centered(g, Ui.fit(count, 56), x + w - 46, y + 4, Ui.TEXT);
			y += 21;
		}
		int bottom = py + ph - 20;
		if ("some".equals(r.mode())) friends(g, r, x, y, w, bottom - 2, mx, my);
		else Ui.wrapped(g, Ui.tr("off".equals(r.mode()) ? "slashclient-hud.lan.hintOff" : "slashclient-hud.lan.hintAll"), x + 2, y + 4, w - 4, Ui.MUTED);
		Ui.draw(g, Ui.fit(Ui.tr("slashclient-hud.lan.hintOwn"), w - 4), x + 2, bottom + 4, Ui.MUTED);
		Ui.end();
		super.extractRenderState(g, mx, my, delta);
	}

	private void step(GuiGraphicsExtractor g, int x, int y, String sign, LanWorlds.Rules r, int by, int mx, int my) {
		Ui.button(g, "lan:max" + by, x, y, 16, 16, Ui.text(sign), false, mx, my);
		hits.add(new Hit(x, y, 16, 16, () -> edit(r.mode(), r.friends(), r.ask(), Math.max(0, Math.min(MOST, r.max() + by)))));
	}

	private void friends(GuiGraphicsExtractor g, LanWorlds.Rules r, int x, int top, int w, int bottom, int mx, int my) {
		List<Social.Friend> friends = Social.friends();
		if (friends.isEmpty()) {
			Ui.draw(g, Ui.fit(Ui.tr("slashclient-hud.friends.none"), w - 4), x + 2, top + 4, Ui.MUTED);
			return;
		}
		int fit = Math.max(1, (bottom - top) / ROW);
		scroll = Math.max(0, Math.min(scroll, Math.max(0, friends.size() - fit)));
		for (int i = scroll; i < Math.min(friends.size(), scroll + fit); i++) {
			Social.Friend f = friends.get(i);
			int y = top + (i - scroll) * ROW;
			boolean on = r.friends().contains(f.id());
			float t = Ui.hover("lan:f:" + f.id(), Ui.inside(mx, my, x, y, w, ROW - 3));
			Ui.round(g, x, y, w, ROW - 3, 4, on ? 0xFF1C2B4A : Ui.blend(Ui.CARD, Ui.CARD_HOVER, t));
			Ui.round(g, x + 6, y + 4, 11, 11, 3, on ? Ui.ACCENT : Ui.PANEL);
			Ui.roundOutline(g, x + 6, y + 4, 11, 11, 3, on ? Ui.ACCENT_LIGHT : Ui.BORDER);
			if (on) Ui.icon(g, "check", x + 7, y + 5, 9, 0xFFFFFFFF);
			Ui.draw(g, Ui.fit(Ui.bold(f.name()), w - 32), x + 24, y + 6, Ui.TEXT);
			hits.add(new Hit(x, y, w, ROW - 3, () -> {
				Set<String> next = new LinkedHashSet<>(r.friends());
				if (!next.remove(f.id())) next.add(f.id());
				edit(r.mode(), List.copyOf(next), r.ask(), r.max());
			}));
		}
	}

	/** For the test: the middle of a button ("yes" or who may join: "all", "some", "off"). */
	public int[] buttonForTest(String name) {
		for (Hit h : hits) if (h.name().equals(name)) return new int[] { h.x() + h.w() / 2, h.y() + h.h() / 2 };
		throw new AssertionError("No button " + name);
	}

	/** Back to the game once the last one asking has an answer (the window was opened for them). */
	private void answer(String id, boolean ok) {
		LanWorlds.answer(id, ok);
		if (parent == null && LanWorlds.asking().isEmpty()) onClose();
	}

	@Override
	//#if MC >= 1.21.9
	public boolean mouseClicked(MouseButtonEvent e, boolean doubleClick) {
		if (super.mouseClicked(e, doubleClick)) return true;
	//#else
	//$ public boolean mouseClicked(double mouseX, double mouseY, int button) {
	//$ 	MouseButtonEvent e = new MouseButtonEvent(mouseX, mouseY, button);
	//$ 	if (super.mouseClicked(mouseX, mouseY, button)) return true;
	//#endif
		if (e.button() != InputConstants.MOUSE_BUTTON_LEFT) return false;
		for (Hit h : List.copyOf(hits)) {
			if (Ui.inside(e.x(), e.y(), h.x(), h.y(), h.w(), h.h())) {
				h.action().run();
				return true;
			}
		}
		return false;
	}

	@Override
	//#if MC >= 1.20.2
	public boolean mouseScrolled(double x, double y, double h, double v) {
	//#else
	//$ public boolean mouseScrolled(double x, double y, double v) {
	//#endif
		scroll = Math.max(0, scroll - (int) Math.signum(v));
		return true;
	}

	/** However the window is left, what was changed is kept. */
	@Override
	public void removed() {
		super.removed();
		if (edited != null && !edited.equals(LanWorlds.rules())) LanWorlds.save(edited);
	}

	@Override
	public void onClose() {
		minecraft.setScreenAndShow(parent);
	}

	@Override
	public boolean isPauseScreen() {
		return false;
	}

	//#if MC >= 1.20.2
	@Override
	//#endif
	public void extractBackground(GuiGraphicsExtractor g, int mx, int my, float delta) {
		// opened from the main menu there is no world behind: its panorama, as in the friends window
		if (minecraft.level == null) extractPanorama(g, delta);
		g.fill(0, 0, width, height, minecraft.level == null ? 0x800A0D14 : 0x80000000);
	}
}

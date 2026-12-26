package dev.slash3rss.slashclient.hud.test;

import com.google.gson.JsonParser;
import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.config.HudConfig;
import dev.slash3rss.slashclient.hud.config.HudPresets;
import dev.slash3rss.slashclient.hud.config.ShareCode;
import dev.slash3rss.slashclient.hud.testing.PresetTestHooks;
import dev.slash3rss.slashclient.hud.testing.TestHooks;
import dev.slash3rss.slashclient.hud.ui.HudEditScreen;
import dev.slash3rss.slashclient.hud.ui.PresetsPanel;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;

import java.util.List;

/**
 * The ready layouts in the editor's Share page: a card's click puts its modules on (each preset
 * with no two modules on each other, its HUD and the editor in screenshots), the player's own layout saved under
 * a name comes back from its card, "Back to my layout" brings back exactly the modules from before
 * the first preset, and a saved one is forgotten with two clicks on its ×. A friend's pasted code
 * leaves the player's own automatic helpers as they were, and the dark windows it switches (as undo and
 * the reset do) have their textures loaded again. A code that could not be saved again is refused.
 */
public class GamePresets implements FabricClientGameTest {
	/** A click on a place of the Share page, scrolled to first in the low test window (the point is asked again after each step). */
	private static void click(ClientGameTestContext context, java.util.function.Supplier<double[]> point, String what) {
		for (int i = 0; i < 60; i++) {
			if (context.computeOnClient(mc -> PresetTestHooks.scrollStep(point.get()))) break;
			context.waitTicks(1);
		}
		double[] at = context.computeOnClient(mc -> point.get());
		if (at == null || !context.computeOnClient(mc -> ((HudEditScreen) dev.slash3rss.slashclient.hud.Compat.screen(mc)).onSharePage(at)))
			throw new AssertionError("Not on the Share page to click: " + what);
		context.runOnClient(mc -> {
			TestHooks.mouse("press", at);
			TestHooks.mouse("release", at);
		});
		context.waitTicks(3);
	}

	private static void sharePage(ClientGameTestContext context) {
		context.setScreen(() -> HudEditScreen.category("share"));
		context.waitTicks(4);
	}


	private static void same(String a, String b, String when) {
		var x = JsonParser.parseString(a).getAsJsonObject();
		var y = JsonParser.parseString(b).getAsJsonObject();
		if (x.equals(y)) return;
		StringBuilder diff = new StringBuilder();
		java.util.Set<String> keys = new java.util.TreeSet<>(x.keySet());
		keys.addAll(y.keySet());
		for (String k : keys) if (!java.util.Objects.equals(x.get(k), y.get(k))) diff.append(' ').append(k).append(": ").append(x.get(k)).append(" / ").append(y.get(k));
		throw new AssertionError(when + ": the modules are not the same:" + diff);
	}

	/** A friend's code with every automatic helper on, pasted by a player without them, and by one with only the autoclicker on. */
	private static void pasteKeepsHelpers() {
		HudConfig cfg = SlashHud.config;
		HudConfig before = ShareCode.decode(ShareCode.encode(cfg));
		cfg.assistWarned = cfg.autoClicker = cfg.autoTool = cfg.autoRefill = true;
		cfg.zoomFactor = 7;
		String code = ShareCode.encode(cfg);
		cfg.assistWarned = cfg.autoClicker = cfg.autoTool = cfg.autoRefill = false;
		cfg.zoomFactor = 3;
		cfg.pasteFrom(ShareCode.decode(code));
		String off = cfg.assistWarned + " " + cfg.autoClicker + " " + cfg.autoTool + " " + cfg.autoRefill + " " + (cfg.zoomFactor == 7);
		String plain = ShareCode.encode(cfg);
		cfg.assistWarned = cfg.autoClicker = true;
		cfg.pasteFrom(ShareCode.decode(plain));
		String on = cfg.assistWarned + " " + cfg.autoClicker + " " + cfg.autoTool + " " + cfg.autoRefill;
		cfg.copyFrom(before);
		if (!off.equals("false false false false true") || !on.equals("true true false false"))
			throw new AssertionError("The helpers after pasting a code (none on, the autoclicker on): " + off + " | " + on);
	}

	/** The textures loaded again after `what` or not, as expected; waited for until they are. */
	private static void reloaded(ClientGameTestContext context, boolean want, String what) {
		context.waitTicks(2);
		boolean got = context.computeOnClient(mc -> TestHooks.reloading());
		if (got != want) throw new AssertionError("The windows' textures loaded again after " + what + ": " + got);
		context.waitFor(mc -> !TestHooks.reloading(), 1200);
		context.waitTicks(5);
	}

	/** This code pasted with the Share page's button. */
	private static void paste(ClientGameTestContext context, String code) {
		context.runOnClient(mc -> mc.keyboardHandler.setClipboard(code));
		click(context, () -> HudEditScreen.pasteAt, "Paste");
	}

	/** Codes with a number too big for its field (a module's or a pulled-out tab's place 1e40), which no save could write: refused. */
	private static void refusesInfinity(ClientGameTestContext context) {
		String before = context.computeOnClient(mc -> ShareCode.encode(SlashHud.config));
		if (context.computeOnClient(mc -> ShareCode.decodeTabs("SCTABS1:BcFBCoAgEEDRu_y1i4JWc4egvbgwnEVQU5ihIN6993zH4qUI24rjiaVothfxNIKjHpbuinTU4n5qQkr-1BEbMusyjRF-") != null))
			throw new AssertionError("A tabs code with a number too big was taken");
		sharePage(context);
		paste(context, "SCHUD1:q1bKzU8pzUktVrKqVkorAFOpeYlJOakpSlYlRaWpOkqJFUpWhqkmBrW1tQA");
		if (!context.computeOnClient(mc -> ShareCode.encode(SlashHud.config)).equals(before)) throw new AssertionError("A HUD code with a number too big was taken");
	}

	/** A code with the dark windows, one with their other shade, undo and the reset: each time the textures follow; the same code again loads nothing. */
	private static void windowLooks(ClientGameTestContext context) {
		String before = context.computeOnClient(mc -> ShareCode.encode(SlashHud.config));
		String[] codes = context.computeOnClient(mc -> {
			HudConfig cfg = ShareCode.decode(before);
			cfg.darkGui = true;
			cfg.darkGuiShade = "dark";
			String dark = ShareCode.encode(cfg);
			cfg.darkGuiShade = "darker";
			return new String[] { dark, ShareCode.encode(cfg) };
		});
		sharePage(context);
		paste(context, codes[0]);
		reloaded(context, true, "a pasted code with the dark windows");
		paste(context, codes[0]);
		reloaded(context, false, "the same code again");
		paste(context, codes[1]);
		reloaded(context, true, "a pasted code with the other shade");
		context.runOnClient(mc -> TestHooks.commandKey('z', false));
		reloaded(context, true, "undoing the other shade");
		String shade = context.computeOnClient(mc -> SlashHud.config.darkGui + " " + SlashHud.config.darkGuiShade);
		if (!shade.equals("true dark")) throw new AssertionError("Undoing the other shade: " + shade);
		click(context, () -> HudEditScreen.resetAt, "Reset");
		reloaded(context, true, "the reset");
		if (context.computeOnClient(mc -> SlashHud.config.darkGui)) throw new AssertionError("The reset left the dark windows on");
		context.runOnClient(mc -> {
			SlashHud.config.copyFrom(ShareCode.decode(before));
			TestHooks.closeScreen();
		});
	}

	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		context.runOnClient(mc -> {
			TestHooks.serverLayoutsReset();
			PresetTestHooks.reset();
		});
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(40);
			String original = context.computeOnClient(mc -> PresetTestHooks.modules());

			sharePage(context);
			context.takeScreenshot("presets-share");
			// PvP from its card
			click(context, () -> PresetsPanel.centers.get("pvp"), "the PvP card");
			String pvp = context.computeOnClient(mc -> HudPresets.picked() + " " + PresetTestHooks.enabled("cps") + " " + PresetTestHooks.enabled("coords")
				+ " " + PresetTestHooks.enabled("chat") + " " + HudPresets.canGoBack());
			if (!pvp.equals("pvp true false true true")) throw new AssertionError("The PvP card did not put its modules on: " + pvp);
			context.takeScreenshot("presets-share-pvp");

			// every preset on the HUD of a usual screen (1920×1080, the game's GUI scale 3), with nothing lying on anything else
			context.getInput().resizeWindow(1920, 1080);
			context.runOnClient(mc -> TestHooks.guiScale(3));
			StringBuilder overlapping = new StringBuilder();
			for (String id : HudPresets.IDS) {
				context.runOnClient(mc -> HudPresets.apply(id));
				context.setScreen(() -> null);
				context.waitTicks(5);
				List<String> overlaps = context.computeOnClient(mc -> PresetTestHooks.overlaps());
				if (!overlaps.isEmpty()) overlapping.append("\n").append(id).append(": ").append(overlaps);
				context.takeScreenshot("presets-hud-" + id);
				// in the editor every module shows, with a sample where the world has nothing to show yet
				context.setScreen(HudEditScreen::new);
				context.waitTicks(5);
				context.takeScreenshot("presets-editor-" + id);
				context.setScreen(() -> null);
			}
			context.getInput().resizeWindow(854, 480);
			context.runOnClient(mc -> TestHooks.guiScale(2));
			if (!overlapping.isEmpty()) throw new AssertionError("Modules lie on each other or on the game's parts:" + overlapping);

			// PvP saved under a name, then put back from its card
			context.runOnClient(mc -> HudPresets.apply("pvp"));
			String pvpModules = context.computeOnClient(mc -> PresetTestHooks.modules());
			sharePage(context);
			context.runOnClient(mc -> PresetTestHooks.typeName("Mój PvP"));
			click(context, () -> PresetsPanel.saveCenter, "Save");
			List<String> saved = context.computeOnClient(mc -> HudPresets.saved());
			if (!saved.equals(List.of("Mój PvP"))) throw new AssertionError("Save did not keep the preset: " + saved);
			context.runOnClient(mc -> HudPresets.apply("minimal"));
			context.waitTicks(2);
			context.takeScreenshot("presets-share-saved");
			click(context, () -> PresetsPanel.centers.get(HudPresets.OWN + "Mój PvP"), "the saved preset's card");
			same(context.computeOnClient(mc -> PresetTestHooks.modules()), pvpModules, "The saved preset put back");

			// back to the player's own layout, exactly as it was: the button over the cards
			sharePage(context);
			context.takeScreenshot("presets-share-back");
			click(context, () -> PresetsPanel.backCenter, "Back to my layout");
			same(context.computeOnClient(mc -> PresetTestHooks.modules()), original, "Back to my layout");
			boolean still = context.computeOnClient(mc -> HudPresets.canGoBack() || HudPresets.picked() != null);
			if (still) throw new AssertionError("The way back is still offered after going back");

			// the saved one forgotten with two clicks on its ×
			click(context, () -> PresetsPanel.firstDelete, "the saved preset's ×");
			if (context.computeOnClient(mc -> HudPresets.saved()).isEmpty()) throw new AssertionError("One click on × deleted the preset at once");
			context.takeScreenshot("presets-delete-ask");
			click(context, () -> PresetsPanel.firstDelete, "the saved preset's × again");
			if (!context.computeOnClient(mc -> HudPresets.saved()).isEmpty()) throw new AssertionError("The second click on × did not delete the preset");
			same(context.computeOnClient(mc -> PresetTestHooks.modules()), original, "Deleting a saved preset");
			context.runOnClient(mc -> TestHooks.closeScreen());
			context.runOnClient(mc -> pasteKeepsHelpers());
			refusesInfinity(context);
			windowLooks(context);
			context.runOnClient(mc -> PresetTestHooks.reset());
		}
		context.runOnClient(mc -> TestHooks.vanillaMenu());
	}
}

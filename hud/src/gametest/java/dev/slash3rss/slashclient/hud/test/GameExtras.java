package dev.slash3rss.slashclient.hud.test;

import dev.slash3rss.slashclient.hud.Compat;
import dev.slash3rss.slashclient.hud.social.Social;
import dev.slash3rss.slashclient.hud.testing.TestHooks;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.TitleScreen;

/**
 * The extras in a world: a waypoint in view, your own night, repeated chat lines stacked,
 * a right click copying a line, the chat search, the screenshot preview and freelook; after leaving the kept chat
 * (or the emptied one, with its windows) and the launcher's accounts.
 */
public class GameExtras implements FabricClientGameTest {
	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(40);
			// a waypoint 12 blocks ahead (south), then night only for us
			context.runOnClient(mc -> TestHooks.worldExtras());
			for (int i = 0; i < 3; i++) world.getServer().runCommand("say Ta sama wiadomość");
			world.getServer().runCommand("say Inna wiadomość");
			context.waitTicks(30);
			String stacked = context.computeOnClient(mc -> TestHooks.chatLines());
			if (!stacked.contains("Ta sama wiadomość ×3")) throw new AssertionError("Repeated lines did not stack: " + stacked);
			// the drawn lines too: the earlier ×2 and the first one are gone, not left above
			String shown = context.computeOnClient(mc -> TestHooks.chatShownLines());
			if (shown.split("Ta sama wiadomość", -1).length != 2 || !shown.contains("×3")) throw new AssertionError("Stacked lines left behind: " + shown);
			context.takeScreenshot("extras-world");

			// the chat times switched on: the lines already there get the time they came in, the stack stays
			// and a repeat still stacks onto it; switched off, the times go again
			context.runOnClient(mc -> TestHooks.oldChatLine("Stara wiadomość", 90));
			context.setScreen(() -> dev.slash3rss.slashclient.hud.Compat.chatScreen());
			context.waitTicks(5);
			context.takeScreenshot("extras-chat-times-before");
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.chatTimestamps = true);
			context.waitTicks(3);
			context.takeScreenshot("extras-chat-times-after");
			context.setScreen(() -> null);
			String timed = context.computeOnClient(mc -> TestHooks.chatLines());
			String[] old = context.computeOnClient(mc -> TestHooks.stampsAgo(90));
			if (!timed.contains(old[0] + "Stara wiadomość") && !timed.contains(old[1] + "Stara wiadomość")) throw new AssertionError("An old line did not get the time it came in: " + timed);
			for (String line : timed.split(" \\| ")) if (!line.isBlank() && !line.matches("\\[\\d{2}:\\d{2}] .*")) throw new AssertionError("A line got no time: " + timed);
			if (!timed.contains("] Ta sama wiadomość ×3")) throw new AssertionError("The stack was lost: " + timed);
			world.getServer().runCommand("say Inna wiadomość");
			context.waitTicks(10);
			String repeated = context.computeOnClient(mc -> TestHooks.chatLines());
			String newest = repeated.split(" \\| ")[0];
			if (!newest.matches("\\[\\d{2}:\\d{2}] .*Inna wiadomość ×2") || repeated.split("Inna wiadomość", -1).length != 2) throw new AssertionError("A repeat did not stack onto a restamped line: " + repeated);
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.chatTimestamps = false);
			context.waitTicks(3);
			String untimed = context.computeOnClient(mc -> TestHooks.chatLines());
			if (untimed.matches("(?s).*\\[\\d{2}:\\d{2}] .*") || !untimed.contains("Ta sama wiadomość ×3") || !untimed.contains("Inna wiadomość ×2")) throw new AssertionError("The times did not go: " + untimed);
			String drawn = context.computeOnClient(mc -> TestHooks.chatShownLines());
			if (drawn.matches("(?s).*\\[\\d{2}:\\d{2}] .*")) throw new AssertionError("The drawn lines kept their times: " + drawn);

			// open chat: a right click on the second line from the bottom copies it
			context.setScreen(() -> dev.slash3rss.slashclient.hud.Compat.chatScreen());
			context.waitTicks(5);
			String copied = context.computeOnClient(mc -> TestHooks.copyLine(1));
			if (copied == null || !copied.contains("Ta sama wiadomość")) throw new AssertionError("Copied the wrong line: " + copied);
			// through the screen: a right click copies a plain line, but not one with a click event,
			// and a left click runs that event (26.3 numbers the mouse buttons anew)
			String plain = context.computeOnClient(mc -> TestHooks.clickChat(0, true));
			if (!plain.split("\\|")[0].contains("Inna wiadomość")) throw new AssertionError("A right click did not copy the line: " + plain);
			context.runOnClient(mc -> TestHooks.clickableLine("[Kliknij]", "/slashtest"));
			context.waitTicks(2);
			String right = context.computeOnClient(mc -> TestHooks.clickChat(0, true));
			if (!right.startsWith("-|")) throw new AssertionError("A right click copied a clickable line: " + right);
			String left = context.computeOnClient(mc -> TestHooks.clickChat(0, false));
			if (!left.equals("-|/slashtest")) throw new AssertionError("A left click did not run the click event: " + left);
			// the copy settings: § codes, the time it came in, without the sender; then as JSON
			context.runOnClient(mc -> TestHooks.coloredLine());
			context.waitTicks(2);
			context.runOnClient(mc -> TestHooks.copySettings("section", "hm", true));
			String coded = context.computeOnClient(mc -> TestHooks.clickChat(0, true)).split("\\|")[0];
			if (!coded.matches("\\[\\d{2}:\\d{2}] \u00a7cczerwony")) throw new AssertionError("Copied with the wrong settings: " + coded);
			context.runOnClient(mc -> TestHooks.copySettings("json", "off", false));
			String json = context.computeOnClient(mc -> TestHooks.clickChat(0, true)).split("\\|")[0];
			if (!json.contains("<Gracz> ") || !json.contains("\"color\":\"red\"")) throw new AssertionError("Copied the wrong JSON: " + json);
			context.runOnClient(mc -> TestHooks.copySettings("plain", "off", false));
			context.runOnClient(mc -> TestHooks.chatSearch("inna"));
			context.waitTicks(5);
			context.takeScreenshot("extras-chat-search");
			context.setScreen(() -> null);
			// the longer chat history: as many lines as set, the game's 100 when off
			String longer = context.computeOnClient(mc -> TestHooks.chatHistory(true, 1200)), vanilla = context.computeOnClient(mc -> TestHooks.chatHistory(false, 1200));
			//#if MC >= 1.20.2
			String sent = "1200", sentVanilla = "100";
			//#else
			//$ // the game itself forgets none of the sent ones yet
			//$ String sent = "1500", sentVanilla = "1500";
			//#endif
			if (!longer.equals("1200/" + sent) || !vanilla.equals("100/" + sentVanilla)) throw new AssertionError("Chat history kept (lines/sent) " + longer + " | " + vanilla);

			// F2: the preview in the corner
			context.runOnClient(mc -> TestHooks.screenshot());
			context.waitTicks(20);
			context.takeScreenshot("extras-screenshot-preview");

			// a pattern from someone's share code that would take forever: stopped, not used again, and other tabs still work
			String slow = context.computeOnClient(mc -> {
				var bad = new dev.slash3rss.slashclient.hud.config.HudConfig.ChatTab("Bad", true);
				bad.patterns.add(".*.*.*.*.*.*.*.*.*.*.*.*.*.*.*#");
				var good = new dev.slash3rss.slashclient.hud.config.HudConfig.ChatTab("Good", true);
				good.patterns.add("^a+b?$");
				String line = "a".repeat(256);
				long at = System.nanoTime();
				boolean caught = dev.slash3rss.slashclient.hud.chat.ChatTabs.matches(bad, line);
				if (System.nanoTime() - at > 2_000_000_000L) return "it took " + (System.nanoTime() - at) / 1_000_000 + " ms";
				return caught + " " + dev.slash3rss.slashclient.hud.chat.ChatTabs.matches(bad, "#") + " " + dev.slash3rss.slashclient.hud.chat.ChatTabs.matches(good, line);
			});
			if (!slow.equals("false false true")) throw new AssertionError("A chat tab's endless pattern: " + slow);

			// F1: nothing of ours is drawn, on any loader (the CPS module counts a click only while the HUD draws)
			context.runOnClient(mc -> TestHooks.hideGui(true));
			if (clicksCounted(context)) throw new AssertionError("The HUD still draws with F1");
			context.takeScreenshot("extras-f1");
			context.runOnClient(mc -> TestHooks.hideGui(false));
			if (!clicksCounted(context)) throw new AssertionError("The HUD does not draw after F1");

			// waypoints stand by the world's field of view, not by the hand's (always 70 before 26.1)
			int fov = context.computeOnClient(mc -> mc.options.fov().get());
			context.runOnClient(mc -> mc.options.fov().set(110));
			context.waitTicks(3);
			float used = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.Extras.lastFov);
			context.runOnClient(mc -> mc.options.fov().set(fov));
			if (used < 100) throw new AssertionError("Waypoints use the field of view " + used + ", the world has 110");

			// freelook: the camera turns, the player does not
			context.getInput().holdKey(o -> dev.slash3rss.slashclient.hud.camera.Freelook.key);
			context.waitTicks(3);
			float yaw = context.computeOnClient(mc -> TestHooks.cameraYaw());
			boolean ok = context.computeOnClient(mc -> TestHooks.freelookTurn());
			context.waitTicks(3);
			// 600 of the mouse's units are 90 degrees
			float turned = context.computeOnClient(mc -> TestHooks.cameraYaw()) - yaw;
			context.takeScreenshot("extras-freelook");
			context.getInput().releaseKey(o -> dev.slash3rss.slashclient.hud.camera.Freelook.key);
			if (!ok) throw new AssertionError("Freelook turned the player");
			if (Math.abs(turned - 90) > 1) throw new AssertionError("Freelook turned the camera by " + turned + " degrees, expected 90");

			// crosshair presets, the pixel editor, and the × that hides a module in the layout editor
			context.runOnClient(mc -> {
				TestHooks.crosshairStyle("circledot");
				TestHooks.cpuGpu();
			});
			context.waitTicks(40);
			String loads = context.computeOnClient(mc -> TestHooks.cpuGpuValues());
			String[] cg = loads.split(" ");
			// from 26.1 on, the game gets no GPU timestamps on macOS (F3 shows no GPU load there either)
			boolean mac = System.getProperty("os.name").toLowerCase().contains("mac");
			if (Double.parseDouble(cg[0]) < 0 || (!mac && Double.parseDouble(cg[1]) <= 0)) throw new AssertionError("CPU or GPU not measured: " + loads);
			context.takeScreenshot("extras-crosshair-circle");
			context.setScreen(() -> new dev.slash3rss.slashclient.hud.ui.HudEditScreen("crosshair"));
			context.waitTicks(5);
			double[] from = context.computeOnClient(mc -> TestHooks.gridPoint(13, 4));
			double[] to = context.computeOnClient(mc -> TestHooks.gridPoint(16, 4));
			context.runOnClient(mc -> {
				TestHooks.mouse("press", from);
				TestHooks.mouse("drag", to);
				TestHooks.mouse("release", to);
			});
			context.waitTicks(3);
			context.takeScreenshot("extras-crosshair-editor");
			String state = context.computeOnClient(mc -> TestHooks.crosshairState());
			String row4 = state.startsWith("custom ") ? state.substring(7).split("/")[4] : "";
			if (!row4.startsWith(".............####")) throw new AssertionError("Painting the crosshair failed: " + state);
			context.setScreen(dev.slash3rss.slashclient.hud.ui.HudEditScreen::new);
			context.waitTicks(3);
			double[] x = context.computeOnClient(mc -> TestHooks.closePoint("fps"));
			// the × shows with the mouse on the module (the test's cursor sits in GUI points × scale)
			double scale = context.computeOnClient(mc -> mc.getWindow().getScreenWidth() / (double) mc.getWindow().getGuiScaledWidth());
			context.getInput().setCursorPos(x[0] * scale, x[1] * scale);
			// the × is there once the editor has the module under the mouse (a frame or a few later)
			for (int t = 0; t < 40 && !"fps".equals(context.computeOnClient(mc -> TestHooks.editorHovered())); t++) context.waitTick();
			context.waitTicks(2);
			context.takeScreenshot("extras-hide-module");
			// where the × is now: the module gets narrower or wider with the number of frames
			context.runOnClient(mc -> TestHooks.mouse("press", TestHooks.closePoint("fps")));
			context.waitTicks(2);
			if (context.computeOnClient(mc -> TestHooks.moduleOn("fps"))) throw new AssertionError("The × did not hide the module");
			context.setScreen(() -> null);

			// the SlashClient pause menu
			context.setScreen(dev.slash3rss.slashclient.hud.ui.SlashPauseScreen::new);
			context.waitTicks(10);
			context.takeScreenshot("extras-pause-menu");
			modsButton(context, "pause");
			context.setScreen(() -> null);
			// the menu paused the world: it runs again before the world is closed (closing it as it wakes hung the game)
			context.waitTicks(20);
			// the chat stays after leaving (the game would empty it)
			context.runOnClient(mc -> {
				//#if MC >= 26.1
				dev.slash3rss.slashclient.hud.Compat.chat(mc).addClientSystemMessage(net.minecraft.network.chat.Component.literal("Zostaje po wyjściu"));
				//#else
				//$ dev.slash3rss.slashclient.hud.Compat.chat(mc).addMessage(net.minecraft.network.chat.Component.literal("Zostaje po wyjściu"));
				//#endif
				TestHooks.pmWindow(true);
			});
			world.getServer().runCommand("tellraw @a \"[MSG] Steve -> me: hej\"");
			context.waitTicks(5);
			windowLines(context, 1, "with a message");
			// the same again stacks ("×2") in the window as in the chat
			world.getServer().runCommand("tellraw @a \"[MSG] Steve -> me: hej\"");
			context.waitTicks(5);
			windowLines(context, 1, "with the message repeated");
		}
		// a pulled-out window too
		windowLines(context, 1, "after leaving");
		String kept = context.computeOnClient(mc -> TestHooks.chatLines());
		if (!kept.contains("Zostaje po wyjściu")) throw new AssertionError("The chat was emptied on leaving: " + kept);
		// with "keep chat" off the windows lose their lines with the chat: on leaving, not between sectors; and after F3 + D
		context.runOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.chatKeep = false);
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(20);
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.Compat.chat(mc).clearMessages(false));
			windowLines(context, 0, "after F3 + D");
			context.waitTicks(5);
			windowLines(context, 0, "a moment after F3 + D");
			world.getServer().runCommand("tellraw @a \"[MSG] Steve -> me: znowu\"");
			context.waitTicks(5);
			//#if MC >= 1.20.5
			SectorChange.run(context, world, () -> {});
			context.waitTicks(20);
			//#endif
			windowLines(context, 1, "after a sector change");
		}
		windowLines(context, 0, "after leaving without \"keep chat\"");
		context.runOnClient(mc -> {
			dev.slash3rss.slashclient.hud.SlashHud.config.chatKeep = true;
			TestHooks.pmWindow(false);
		});
		accounts(context);
		manyAccounts(context);
		// switching accounts in the main menu, without a restart (an offline account here)
		context.runOnClient(mc -> TestHooks.slashMenu());
		context.setScreen(dev.slash3rss.slashclient.hud.ui.SlashTitleScreen::new);
		context.waitTicks(10);
		String name = context.computeOnClient(mc -> TestHooks.switchAccount("Drugi"));
		if (!"Drugi".equals(name)) throw new AssertionError("Account switch failed: " + name);
		context.setScreen(dev.slash3rss.slashclient.hud.ui.SlashTitleScreen::new);
		context.waitTicks(10);
		context.takeScreenshot("extras-switched-account");
		modsButton(context, "main");
		context.runOnClient(mc -> {
			// the next tests in this game see the server's time again
			dev.slash3rss.slashclient.hud.SlashHud.config.timeChanger = false;
			TestHooks.vanillaMenu();
		});
	}

	private static void windowLines(ClientGameTestContext context, int want, String when) {
		int n = context.computeOnClient(mc -> TestHooks.chatWindowLines("PM"));
		if (n != want) throw new AssertionError("Lines in the PM window " + when + ": " + n + ", expected " + want);
	}

	/**
	 * The launcher's accounts (a made-up launcher): its answer comes while the player is already joining a server –
	 * the join goes on as who they are, and the account can be picked again; picked in the menu, it goes back there.
	 */
	private static void accounts(ClientGameTestContext context) {
		String me = context.computeOnClient(mc -> mc.getUser().getName());
		var answer = new java.util.concurrent.atomic.AtomicReference<>(new java.util.concurrent.CountDownLatch(1));
		var current = new java.util.concurrent.atomic.AtomicReference<>("me");
		Social.fakeLauncher = path -> {
			if (path.equals("/accounts")) return com.google.gson.JsonParser.parseString("{\"accounts\":[{\"id\":\"me\",\"name\":\"" + me + "\",\"type\":\"offline\",\"current\":" + current.get().equals("me")
				+ "},{\"id\":\"inne\",\"name\":\"Inne\",\"type\":\"offline\",\"current\":" + current.get().equals("inne") + "}]}").getAsJsonObject();
			try {
				answer.get().await();
			} catch (InterruptedException e) {
				throw new RuntimeException(e);
			}
			current.set("inne");
			return com.google.gson.JsonParser.parseString("{\"uuid\":\"00000000-0000-3000-8000-000000000002\",\"name\":\"Inne\",\"accessToken\":\"0\",\"xuid\":\"\",\"type\":\"offline\"}").getAsJsonObject();
		};
		// a server that never answers: the joining screen stays
		try (var server = new java.net.ServerSocket(0, 5, java.net.InetAddress.getByName("127.0.0.1"))) {
			context.setScreen(TitleScreen::new);
			pickSecond(context);
			context.setScreen(TitleScreen::new);
			context.runOnClient(mc -> Social.join("127.0.0.1:" + server.getLocalPort()));
			context.waitFor(mc -> Compat.screen(mc) instanceof ConnectScreen, 100);
			answer.get().countDown();
			context.waitTicks(20);
			context.takeScreenshot("accounts-while-joining");
			String after = context.computeOnClient(mc -> Compat.screen(mc).getClass().getSimpleName() + " " + mc.getUser().getName());
			if (!after.equals("ConnectScreen " + me)) throw new AssertionError("The launcher's answer while joining a server: " + after);
		} catch (java.io.IOException e) {
			throw new AssertionError(e);
		}
		context.waitFor(mc -> Compat.screen(mc) instanceof net.minecraft.client.gui.screens.DisconnectedScreen, 400);
		// the launcher calls it the current one now, the game does not play as it: it can be picked again
		context.setScreen(TitleScreen::new);
		pickSecond(context);
		context.waitTicks(20);
		String after = context.computeOnClient(mc -> (Compat.screen(mc) instanceof TitleScreen) + " " + mc.getUser().getName());
		Social.fakeLauncher = null;
		if (!after.equals("true Inne")) throw new AssertionError("Switching the account in the menu: " + after);
	}

	/** More accounts than fit: the wheel brings the last one into view, and a click there picks it. */
	private static void manyAccounts(ClientGameTestContext context) {
		var done = new java.util.concurrent.CountDownLatch(1);
		Social.fakeLauncher = path -> {
			if (path.equals("/accounts")) {
				StringBuilder all = new StringBuilder();
				for (int i = 1; i <= 14; i++) all.append(i == 1 ? "" : ",").append("{\"id\":\"a" + i + "\",\"name\":\"Konto" + i + "\",\"type\":\"offline\"}");
				return com.google.gson.JsonParser.parseString("{\"accounts\":[" + all + "]}").getAsJsonObject();
			}
			try {
				done.await();
			} catch (InterruptedException e) {
				throw new RuntimeException(e);
			}
			throw new IllegalStateException("not switched in this test");
		};
		context.runOnClient(mc -> mc.setScreenAndShow(new dev.slash3rss.slashclient.hud.account.AccountsScreen(Compat.screen(mc))));
		context.waitTicks(10);
		context.takeScreenshot("accounts-many");
		context.runOnClient(mc -> {
			for (int i = 0; i < 20; i++) TestHooks.scrollDown();
		});
		context.waitTicks(5);
		context.takeScreenshot("accounts-many-scrolled");
		String picked = context.computeOnClient(mc -> {
			var s = (dev.slash3rss.slashclient.hud.account.AccountsScreen) Compat.screen(mc);
			TestHooks.mouse("press", s.lastRowForTest());
			return s.switchingForTest();
		});
		context.waitTicks(5);
		context.takeScreenshot("accounts-many-switching");
		done.countDown();
		context.waitTicks(5);
		Social.fakeLauncher = null;
		if (!"a14".equals(picked)) throw new AssertionError("The last of 14 accounts, scrolled to and clicked: " + picked);
	}

	/** Opens the accounts from this screen and clicks the second one. */
	private static void pickSecond(ClientGameTestContext context) {
		context.runOnClient(mc -> mc.setScreenAndShow(new dev.slash3rss.slashclient.hud.account.AccountsScreen(Compat.screen(mc))));
		context.waitTicks(10);
		context.runOnClient(mc -> {
			var s = Compat.screen(mc);
			// two rows of 26 under the 36 of the title, in the middle of the screen
			TestHooks.mouse("press", new double[] { s.width / 2.0, (s.height - 104) / 2 + 36 + 26 + 11 });
		});
		context.waitTicks(5);
	}

	/** Whether the HUD noticed the use key going down. */
	private static boolean clicksCounted(ClientGameTestContext context) {
		context.waitTicks(2);
		int before = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.modules.Modules.CLICKS.right());
		context.runOnClient(mc -> mc.options.keyUse.setDown(true));
		context.waitTicks(2);
		int after = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.modules.Modules.CLICKS.right());
		context.runOnClient(mc -> mc.options.keyUse.setDown(false));
		return after > before;
	}

	/** Stands in for Mod Menu (called by name, as the real one). */
	public static final class FakeModMenu {
		public static net.minecraft.client.gui.screens.Screen createModsScreen(net.minecraft.client.gui.screens.Screen previous) {
			return new ModsStandIn(previous);
		}
	}

	private static final class ModsStandIn extends net.minecraft.client.gui.screens.Screen {
		final net.minecraft.client.gui.screens.Screen previous;

		ModsStandIn(net.minecraft.client.gui.screens.Screen previous) {
			super(net.minecraft.network.chat.Component.literal("Mods"));
			this.previous = previous;
		}
	}

	/** The menu on screen has "Mods" only with a list of mods there (Forge's, NeoForge's or Mod Menu's); it opens the list, which leads back to the menu. */
	private static void modsButton(ClientGameTestContext context, String menu) {
		var mods = net.fabricmc.loader.api.FabricLoader.getInstance();
		String list = mods.isModLoaded("neoforge") ? "net.neoforged.neoforge." : mods.isModLoaded("forge") ? "net.minecraftforge." : mods.isModLoaded("modmenu") ? "com.terraformersmc.modmenu." : null;
		boolean real = list != null;
		if (!real) {
			if (context.computeOnClient(mc -> modsAt(mc)) != null) throw new AssertionError("\"Mods\" in the " + menu + " menu without a list of mods");
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.ui.ModList.useForTest(FakeModMenu.class.getName()));
			context.waitTicks(3);
		}
		try {
			double[] at = context.computeOnClient(mc -> modsAt(mc));
			if (at == null) throw new AssertionError("No \"Mods\" in the " + menu + " menu");
			context.takeScreenshot("extras-mods-" + menu);
			var before = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.Compat.screen(mc));
			context.runOnClient(mc -> TestHooks.mouse("press", at));
			context.waitTicks(5);
			var opened = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.Compat.screen(mc));
			context.takeScreenshot("extras-mods-" + menu + "-list");
			if (real ? !opened.getClass().getName().startsWith(list) : !(opened instanceof ModsStandIn standIn && standIn.previous == before))
				throw new AssertionError("\"Mods\" in the " + menu + " menu opened " + opened);
			if (real) {
				context.runOnClient(mc -> opened.onClose());
				context.waitTicks(3);
				if (context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.Compat.screen(mc)) != before) throw new AssertionError("The list of mods did not lead back to the " + menu + " menu");
			}
			context.setScreen(() -> before);
		} finally {
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.ui.ModList.useForTest(null));
		}
	}

	private static double[] modsAt(net.minecraft.client.Minecraft mc) {
		return ((dev.slash3rss.slashclient.hud.ui.MenuScreen) dev.slash3rss.slashclient.hud.Compat.screen(mc)).buttonForTest("plug");
	}
}

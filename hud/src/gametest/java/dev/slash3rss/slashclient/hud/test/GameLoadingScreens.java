package dev.slash3rss.slashclient.hud.test;

import dev.slash3rss.slashclient.hud.Compat;
import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.testing.TestHooks;
import dev.slash3rss.slashclient.hud.ui.SlashLoading;
import dev.slash3rss.slashclient.hud.ui.Ui;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.LevelLoadingScreen;
import net.minecraft.client.gui.screens.ProgressScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.network.chat.Component;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * SlashClient's loading screens (ui.SlashLoading): a real world made and entered is drawn in our
 * look while it loads; still frames of the world's loading (a fixed percentage), saving and a
 * progress screen; a join to a made-up server that takes the connection and never answers (with
 * its name, address and icon), at several window sizes with the layout audit, with motion off,
 * cancelled with our Cancel button; and with the setting off the game's own screens as before.
 */
public class GameLoadingScreens implements FabricClientGameTest {
	private static void size(ClientGameTestContext context, int w, int h, int scale) {
		context.getInput().resizeWindow(w, h);
		context.runOnClient(mc -> TestHooks.guiScale(scale));
		context.waitTicks(4);
	}

	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		if (Boolean.getBoolean("slashclient.test.friendsOnly")) return;
		size(context, 854, 480, 2);
		context.runOnClient(mc -> {
			SlashHud.config.customLoading = true;
			SlashHud.config.loadingTips = true;
			SlashLoading.drawnForTest.clear();
			SlashLoading.recordForTest = true;
		});
		try {
			run(context);
		} finally {
			context.runOnClient(mc -> {
				SlashLoading.recordForTest = false;
				SlashLoading.frozenForTest = false;
				SlashLoading.progressForTest = null;
				SlashLoading.worldForTest = null;
				SlashHud.config.customLoading = true;
				mc.options.screenEffectScale().set(1.0);
				TestHooks.audit(false);
			});
			size(context, 854, 480, 2);
		}
		context.runOnClient(mc -> TestHooks.vanillaMenu());
	}

	private void run(ClientGameTestContext context) {
		// a real world, made and entered: its loading is drawn in our look
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(10);
		}
		context.waitTicks(5);
		List<String> drawn = context.computeOnClient(mc -> new ArrayList<>(SlashLoading.drawnForTest));
		System.out.println("SlashClient loading screens drawn while making a world: " + drawn);
		if (drawn.stream().noneMatch(d -> d.startsWith("spawn:") || d.startsWith("terrain:") || d.startsWith("message:")))
			throw new AssertionError("Making a world showed none of our loading screens: " + drawn);

		// still frames: the world's loading at 42 %, saving, a progress screen at 66 %
		context.runOnClient(mc -> {
			TestHooks.audit(true);
			SlashLoading.frozenForTest = true;
			SlashLoading.progressForTest = 0.42f;
			SlashLoading.worldForTest = "Testowy świat";
		});
		context.setScreen(GameLoadingScreens::levelLoading);
		context.waitTicks(4);
		context.takeScreenshot("loading-world");
		// the Halloween season: orange, bats and the pumpkin logo on the loading screen and in the main menu
		context.runOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Season.forTest = dev.slash3rss.slashclient.hud.ui.Season.HALLOWEEN);
		context.waitTicks(2);
		context.takeScreenshot("loading-halloween");
		context.setScreen(dev.slash3rss.slashclient.hud.ui.SlashTitleScreen::new);
		context.waitTicks(4);
		context.takeScreenshot("menu-halloween");
		context.setScreen(() -> new net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen(new dev.slash3rss.slashclient.hud.ui.SlashTitleScreen()));
		context.waitTicks(10);
		context.takeScreenshot("servers-halloween");
		// Independence Day: white and red, confetti, the flag on the logo and "Polska górą!" in the menu
		context.runOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Season.forTest = dev.slash3rss.slashclient.hud.ui.Season.INDEPENDENCE);
		context.setScreen(GameLoadingScreens::levelLoading);
		context.waitTicks(2);
		context.takeScreenshot("loading-independence");
		context.setScreen(dev.slash3rss.slashclient.hud.ui.SlashTitleScreen::new);
		context.waitTicks(4);
		context.takeScreenshot("menu-independence");
		// Christmas: red, green and gold, snow, the logo in a Santa hat and a golden "Wesołych Świąt!" in the menu
		// (a bigger window, so the logos show)
		size(context, 1280, 720, 2);
		context.runOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Season.forTest = dev.slash3rss.slashclient.hud.ui.Season.CHRISTMAS);
		context.setScreen(GameLoadingScreens::levelLoading);
		context.waitTicks(2);
		if (context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Ui.ACCENT) != 0xFFDC2626) throw new AssertionError("Christmas' red is not the accent");
		context.takeScreenshot("loading-christmas");
		context.setScreen(dev.slash3rss.slashclient.hud.ui.SlashTitleScreen::new);
		context.waitTicks(4);
		context.takeScreenshot("menu-christmas");
		// today's clock moves the snow, the confetti and the bats: 12 pixels in a second, going round
		long now = System.currentTimeMillis();
		for (int i = 0; i < 100; i++) {
			int from = dev.slash3rss.slashclient.hud.ui.Season.moved(now + i * 1000L, 12, 380), to = dev.slash3rss.slashclient.hud.ui.Season.moved(now + i * 1000L + 1000, 12, 380);
			int went = Math.floorMod(to - from, 380);
			if (went != 12) throw new AssertionError("The snow went " + went + " pixels in a second");
		}
		long fallen = System.currentTimeMillis() + 1500;
		while (System.currentTimeMillis() < fallen) context.waitTick();
		context.takeScreenshot("menu-christmas-later");
		// the New Year: night blue with gold and silver, fireworks, gold sparkles on the logo and the wish with the year
		context.runOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Season.forTest = dev.slash3rss.slashclient.hud.ui.Season.NEW_YEAR);
		context.setScreen(GameLoadingScreens::levelLoading);
		context.waitTicks(2);
		if (context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Ui.ACCENT) != 0xFFFACC15) throw new AssertionError("The New Year's gold is not the accent");
		context.takeScreenshot("loading-newyear");
		context.setScreen(dev.slash3rss.slashclient.hud.ui.SlashTitleScreen::new);
		context.waitTicks(4);
		String wish = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Season.greeting("Gracz").getString());
		if (!wish.matches(".*\\d{4}!")) throw new AssertionError("The New Year's wish has no year: " + wish);
		context.takeScreenshot("menu-newyear");
		context.runOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Season.forTest = "");
		size(context, 854, 480, 2);
		// the player's own accent (HUD look settings): violet buttons and frames instead of the blue
		context.runOnClient(mc -> SlashHud.config.accentColor = 0xFFA855F7);
		context.setScreen(dev.slash3rss.slashclient.hud.ui.SlashTitleScreen::new);
		context.waitTicks(4);
		if (context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.ui.Ui.ACCENT) != 0xFFA855F7) throw new AssertionError("The own accent is not used");
		context.takeScreenshot("menu-accent");
		context.setScreen(() -> new dev.slash3rss.slashclient.hud.ui.HudEditScreen("appearance"));
		context.waitTicks(6);
		context.takeScreenshot("hud-accent");
		context.runOnClient(mc -> SlashHud.config.accentColor = dev.slash3rss.slashclient.hud.ui.Season.BLUE);
		context.setScreen(GameLoadingScreens::levelLoading);
		context.waitTicks(2);
		context.runOnClient(mc -> {
			SlashLoading.progressForTest = null;
			SlashLoading.worldForTest = null;
		});
		context.setScreen(() -> message(Component.translatable("menu.savingLevel")));
		context.waitTicks(4);
		context.takeScreenshot("loading-saving");
		// a server's pack being applied: the game's reload screen over a loading screen shows ours, with its progress
		float[] reload = { 0.6f };
		context.runOnClient(mc -> {
			SlashLoading.drawnForTest.clear();
			overlay(mc, new net.minecraft.client.gui.screens.LoadingOverlay(mc, new net.minecraft.server.packs.resources.ReloadInstance() {
				@Override
				public java.util.concurrent.CompletableFuture<?> done() {
					return new java.util.concurrent.CompletableFuture<>();
				}

				@Override
				public float getActualProgress() {
					return reload[0];
				}
			}, e -> {}, true));
		});
		context.waitTicks(20);
		context.takeScreenshot("loading-pack-apply");
		// the game finds more to load and its progress falls: the bar waits instead of going back
		float before = context.computeOnClient(mc -> {
			reload[0] = 0;
			return SlashLoading.shownForTest();
		});
		context.waitTicks(20);
		float later = context.computeOnClient(mc -> SlashLoading.shownForTest());
		boolean applied = context.computeOnClient(mc -> SlashLoading.drawnForTest.stream().anyMatch(d -> d.startsWith("apply:")));
		context.runOnClient(mc -> overlay(mc, null));
		if (before <= 0 || later < before) throw new AssertionError("The bar of the pack reload went back: " + before + " -> " + later);
		if (!applied) throw new AssertionError("The pack reload was not drawn in our look: " + context.computeOnClient(mc -> new ArrayList<>(SlashLoading.drawnForTest)));
		context.setScreen(() -> {
			ProgressScreen p = new ProgressScreen(false);
			// the game's own texts (a Realms download), so they are in the game's language like the hint under them
			p.progressStartNoAbort(Component.translatable("mco.download.title"));
			p.progressStage(Component.translatable("mco.download.extracting"));
			p.progressStagePercentage(66);
			return p;
		});
		context.waitTicks(4);
		context.takeScreenshot("loading-progress");

		// a join to a server that takes the connection and never answers
		List<Socket> held = new CopyOnWriteArrayList<>();
		try (ServerSocket server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))) {
			Thread accept = new Thread(() -> {
				while (!server.isClosed()) {
					try {
						held.add(server.accept());
					} catch (IOException e) {
						return;
					}
				}
			}, "SlashClient test: silent server");
			accept.setDaemon(true);
			accept.start();
			String address = "127.0.0.1:" + server.getLocalPort();
			join(context, address);
			context.waitTicks(20);
			if (!context.computeOnClient(mc -> SlashLoading.drawnForTest.stream().anyMatch(d -> d.startsWith("connect:"))))
				throw new AssertionError("The join was not drawn in our look: " + SlashLoading.drawnForTest);
			context.takeScreenshot("loading-connect");

			// window sizes, with the layout audit
			int[][] sizes = { { 640, 480, 2 }, { 1920, 1080, 3 }, { 1920, 1080, 1 }, { 1280, 720, 2 }, { 854, 480, 3 } };
			for (int[] s : sizes) {
				size(context, s[0], s[1], s[2]);
				context.takeScreenshot("loading-connect-" + s[0] + "x" + s[1] + "-gui" + s[2]);
			}
			size(context, 854, 480, 2);

			// motion off (the game's distortion effects at 0): a calm bar
			context.runOnClient(mc -> {
				SlashLoading.frozenForTest = false;
				mc.options.screenEffectScale().set(0.0);
			});
			context.waitTicks(4);
			context.takeScreenshot("loading-connect-still");
			context.runOnClient(mc -> mc.options.screenEffectScale().set(1.0));

			String problems = context.computeOnClient(mc -> String.join("\n", Ui.PROBLEMS));
			context.runOnClient(mc -> TestHooks.audit(false));
			if (!problems.isEmpty()) throw new AssertionError("Loading screen layout:\n" + problems);

			// our Cancel button is the game's: a click on it stops the join
			clickCancel(context);
			context.waitFor(mc -> !(Compat.screen(mc) instanceof ConnectScreen), 100);

			// a world made after that join: its loading does not show the server
			if (!context.computeOnClient(mc -> SlashLoading.drawnForTest.stream().anyMatch(d -> d.startsWith("connect:") && d.endsWith("@ Testowy serwer"))))
				throw new AssertionError("The join does not name its server: " + SlashLoading.drawnForTest);
			context.runOnClient(mc -> SlashLoading.drawnForTest.clear());
			context.setScreen(() -> message(Component.translatable("createWorld.preparing")));
			context.waitTicks(4);
			context.takeScreenshot("loading-world-after-join");
			List<String> after = context.computeOnClient(mc -> new ArrayList<>(SlashLoading.drawnForTest));
			if (after.isEmpty() || after.stream().anyMatch(d -> d.contains("Testowy serwer")))
				throw new AssertionError("Making a world after a join shows: " + after);

			// switched off: the game's own screen, its button where the game puts it, nothing of ours
			context.runOnClient(mc -> {
				SlashHud.config.customLoading = false;
				SlashLoading.drawnForTest.clear();
			});
			join(context, address);
			context.waitTicks(20);
			context.takeScreenshot("loading-connect-vanilla");
			if (!context.computeOnClient(mc -> SlashLoading.drawnForTest.isEmpty()))
				throw new AssertionError("With the setting off our look still showed: " + SlashLoading.drawnForTest);
			int[] box = context.computeOnClient(mc -> {
				Button b = cancelButton(mc);
				return new int[] { b.getX(), b.getWidth(), Compat.screen(mc).width };
			});
			if (box[0] != box[2] / 2 - 100 || box[1] != 200) throw new AssertionError("The game's Cancel button is not where the game puts it: x " + box[0] + " w " + box[1]);
			// the game's own Cancel stops this join
			context.clickScreenButton("gui.cancel");
			context.waitFor(mc -> !(Compat.screen(mc) instanceof ConnectScreen), 100);
			context.setScreen(() -> message(Component.translatable("menu.savingLevel")));
			context.waitTicks(4);
			context.takeScreenshot("loading-saving-vanilla");
			if (!context.computeOnClient(mc -> SlashLoading.drawnForTest.isEmpty()))
				throw new AssertionError("With the setting off our look still showed: " + SlashLoading.drawnForTest);
		} catch (IOException e) {
			throw new AssertionError("No test server", e);
		} finally {
			for (Socket s : held) {
				try {
					s.close();
				} catch (IOException ignored) {
				}
			}
		}
		context.setScreen(TitleScreen::new);
		context.waitTicks(2);
	}

	private static net.minecraft.client.gui.screens.Screen message(Component text) {
		//#if MC >= 1.20.5
		return new net.minecraft.client.gui.screens.GenericMessageScreen(text);
		//#else
		//$ return new net.minecraft.client.gui.screens.GenericDirtMessageScreen(text);
		//#endif
	}

	private static LevelLoadingScreen levelLoading() {
		//#if MC >= 1.21.9
		return new LevelLoadingScreen(new net.minecraft.client.multiplayer.LevelLoadTracker(), LevelLoadingScreen.Reason.OTHER);
		//#elif MC >= 1.20.5
		//$ return new LevelLoadingScreen(net.minecraft.server.level.progress.StoringChunkProgressListener.createCompleted());
		//#else
		//$ return new LevelLoadingScreen(new net.minecraft.server.level.progress.StoringChunkProgressListener(11));
		//#endif
	}

	private static void join(ClientGameTestContext context, String address) {
		context.runOnClient(mc -> {
			ServerData data = new ServerData("Testowy serwer", address, ServerData.Type.OTHER);
			data.setIconBytes(icon());
			//#if MC >= 1.20.5
			ConnectScreen.startConnecting(new TitleScreen(), mc, ServerAddress.parseString(address), data, false, null);
			//#else
			//$ ConnectScreen.startConnecting(new TitleScreen(), mc, ServerAddress.parseString(address), data, false);
			//#endif
		});
		context.waitFor(mc -> Compat.screen(mc) instanceof ConnectScreen, 200);
	}

	private static Button cancelButton(Minecraft mc) {
		for (var child : Compat.screen(mc).children()) if (child instanceof Button b) return b;
		throw new AssertionError("No Cancel button on " + Compat.screen(mc));
	}

	/** Our Cancel button is drawn exactly over the game's (moved there), so the game's click on it is a click on ours. */
	private static void clickCancel(ClientGameTestContext context) {
		int[] box = context.computeOnClient(mc -> SlashLoading.cancelForTest);
		if (box == null) throw new AssertionError("Our Cancel button was not drawn");
		int[] game = context.computeOnClient(mc -> {
			Button b = cancelButton(mc);
			return new int[] { b.getX(), b.getY(), b.getWidth(), b.getHeight() };
		});
		if (!java.util.Arrays.equals(box, game)) throw new AssertionError("Our Cancel " + java.util.Arrays.toString(box) + " is not over the game's " + java.util.Arrays.toString(game));
		context.clickScreenButton("gui.cancel");
		context.waitTicks(3);
	}

	/** A made-up 64×64 server icon. */
	private static byte[] icon() {
		try {
			java.awt.image.BufferedImage img = new java.awt.image.BufferedImage(64, 64, java.awt.image.BufferedImage.TYPE_INT_ARGB);
			for (int x = 0; x < 64; x++) for (int y = 0; y < 64; y++) {
				float f = (x + y) / 128f;
				img.setRGB(x, y, java.awt.Color.HSBtoRGB((150 + f * 60) / 360f, 0.6f, 0.45f + f * 0.45f));
			}
			var out = new java.io.ByteArrayOutputStream();
			javax.imageio.ImageIO.write(img, "png", out);
			return out.toByteArray();
		} catch (IOException e) {
			return null;
		}
	}

	private static void overlay(net.minecraft.client.Minecraft mc, net.minecraft.client.gui.screens.Overlay o) {
		//#if MC >= 26.2
		mc.gui.setOverlay(o);
		//#else
		//$ mc.setOverlay(o);
		//#endif
	}
}

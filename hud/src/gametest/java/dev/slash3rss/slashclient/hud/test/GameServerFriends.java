package dev.slash3rss.slashclient.hud.test;

import dev.slash3rss.slashclient.hud.Compat;
import dev.slash3rss.slashclient.hud.servers.PartnerServers;
import dev.slash3rss.slashclient.hud.servers.Reconnect;
import dev.slash3rss.slashclient.hud.servers.ServerFriends;
import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.map.WaypointKeys;
import dev.slash3rss.slashclient.hud.testing.TestHooks;
import dev.slash3rss.slashclient.hud.social.LanScreen;
import dev.slash3rss.slashclient.hud.social.LanWorlds;
import dev.slash3rss.slashclient.hud.social.Social;
import dev.slash3rss.slashclient.hud.ui.SlashServerScreen;
import dev.slash3rss.slashclient.hud.ui.Ui;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.DisconnectedScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.ServerList;

import java.util.List;

/**
 * Friends next to servers in the server list (ServerFriends), with made-up friends and presence:
 * the faces show on the server each friend plays on however the address was typed (case, :25565,
 * a trailing dot) and under a partner's other address, not on another port; a friend who hides
 * where they play, a muted one and an offline one never show; the names come on hover; the setting
 * hides it all. Friends' worlds open to LAN in the same list, the window with who may join, and a
 * friend asking to join over the game. Both lists, ours and the game's, with screenshots. Other tests may leave servers in
 * the list, so ours are found by name (a search narrows the list to them), never by position.
 */
public class GameServerFriends implements FabricClientGameTest {
	private static final String[][] SERVERS = {
		{ "Znajomi Alfa", "alpha.test" }, { "Znajomi Beta", "beta.test" }, { "Znajomi SkyUp", "play.skyup.pl" },
	};

	private static ServerData server(String name, String ip) {
		//#if MC >= 1.20.2
		return new ServerData(name, ip, ServerData.Type.OTHER);
		//#else
		//$ return new ServerData(name, ip, false);
		//#endif
	}

	private static SlashServerScreen screen() {
		if (Compat.screen(Minecraft.getInstance()) instanceof SlashServerScreen s) return s;
		throw new AssertionError("Not our server list: " + Compat.screen(Minecraft.getInstance()));
	}

	private static Social.Friend friend(String id, String name, String status, String server, boolean muted) {
		return new Social.Friend(id, name, name.toLowerCase(), status, "server", server, 0, 0, muted);
	}

	private static void open(ClientGameTestContext context) {
		context.setScreen(() -> new JoinMultiplayerScreen(new TitleScreen()));
		context.waitTicks(10);
	}

	/** The window opened from the main menu has its own colour near its left edge: no background was drawn over it. */
	private static void uncovered(java.nio.file.Path shot) {
		try {
			int got = javax.imageio.ImageIO.read(shot.toFile()).getRGB(116, 400);
			for (int bits = 0; bits <= 16; bits += 8) {
				if (Math.abs((got >> bits & 255) - (Ui.PANEL >> bits & 255)) > 3) throw new AssertionError("The window is covered: " + shot.getFileName() + " " + Integer.toHexString(got));
			}
		} catch (java.io.IOException e) {
			throw new java.io.UncheckedIOException(e);
		}
	}

	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		if (Boolean.getBoolean("slashclient.test.friendsOnly")) return;
		context.getInput().resizeWindow(854, 480);
		context.runOnClient(mc -> {
			TestHooks.guiScale(2);
			SlashHud.config.customServerList = true;
			SlashHud.config.serverFriends = true;
			SlashServerScreen.sampleStatusForTest = true;
			PartnerServers.sampleForTest("skyup.pl", "skyup.eu", "51.38.10.20");
			ServerList list = new ServerList(mc);
			list.load();
			for (String[] s : SERVERS) if (list.get(s[1]) == null) list.add(server(s[0], s[1]), false);
			list.save();
			Social.sampleForTest(List.of(
				friend("ala", "Ala", "online", "Alpha.TEST.:25565", false),
				friend("bartek", "Bartek", "online", "alpha.test", false),
				friend("celina", "Celina", "online", "", false),
				friend("darek", "Darek", "online", "alpha.test", true),
				friend("ewa", "Ewa", "online", "51.38.10.20", false),
				friend("franek", "Franek", "offline", "beta.test", false),
				friend("gosia", "Gosia", "online", "beta.test:25566", false),
				friend("hania", "Hania", "online", "alpha.test", false),
				friend("igor", "Igor", "online", "ALPHA.test", false)), List.of(), "me");
			ServerFriends.sampleFaceForTest("ala", 0xE0A060);
			ServerFriends.sampleFaceForTest("ewa", 0x6FA8DC);
			ServerFriends.sampleFaceForTest("hania", 0xC27BA0);
		});
		try {
			run(context);
		} finally {
			context.runOnClient(mc -> {
				SlashServerScreen.sampleStatusForTest = false;
				SlashHud.config.customServerList = true;
				SlashHud.config.serverFriends = true;
				TestHooks.audit(false);
				Social.friendsForTest(List.of());
				LanWorlds.sampleForTest(List.of(), null, null, null);
				ServerList list = new ServerList(mc);
				list.load();
				for (String[] s : SERVERS) {
					ServerData d = list.get(s[1]);
					if (d != null) list.remove(d);
				}
				list.save();
			});
		}
		context.setScreen(() -> null);
		context.runOnClient(mc -> TestHooks.vanillaMenu());
	}

	private void run(ClientGameTestContext context) {
		// the friends window: the friends with a Minecraft face show it (Ala, Ewa, Hania), the others their first letter
		context.setScreen(() -> new dev.slash3rss.slashclient.hud.social.FriendsScreen(null));
		context.waitTicks(5);
		context.takeScreenshot("friends-faces");
		context.setScreen(() -> null);
		// the same server however it was typed, a partner's other address, never another port
		String places = context.computeOnClient(mc -> ServerFriends.samePlace("Alpha.TEST.:25565", "alpha.test") + " " + ServerFriends.samePlace("51.38.10.20", "play.skyup.pl")
			+ " " + ServerFriends.samePlace("beta.test:25566", "beta.test") + " " + ServerFriends.samePlace("", ""));
		if (!places.equals("true true false false")) throw new AssertionError("Same server: " + places);

		context.runOnClient(mc -> TestHooks.audit(true));
		open(context);
		context.runOnClient(mc -> screen().searchForTest("Znajomi"));
		context.getInput().setCursorPos(10, 10);
		context.waitTicks(5);
		String alpha = context.computeOnClient(mc -> String.join(",", screen().friendsForTest("Znajomi Alfa")));
		String beta = context.computeOnClient(mc -> String.join(",", screen().friendsForTest("Znajomi Beta")));
		String skyup = context.computeOnClient(mc -> String.join(",", screen().friendsForTest("Znajomi SkyUp")));
		// Celina hides where she plays, Darek is muted, Franek offline, Gosia on another port
		if (!alpha.equals("Ala,Bartek,Hania,Igor")) throw new AssertionError("Friends on alpha.test: " + alpha);
		if (!beta.isEmpty()) throw new AssertionError("Friends on beta.test: " + beta);
		if (!skyup.equals("Ewa")) throw new AssertionError("Friends on play.skyup.pl: " + skyup);
		if (context.computeOnClient(mc -> screen().facesForTest("Znajomi Alfa")) == null) throw new AssertionError("No faces drawn on alpha.test's card");
		if (context.computeOnClient(mc -> screen().facesForTest("Znajomi Beta")) != null) throw new AssertionError("Faces drawn on beta.test's card");

		// on hover: who they are
		int[] at = context.computeOnClient(mc -> screen().facesForTest("Znajomi Alfa"));
		context.getInput().setCursorPos(2 * (at[0] + 3), 2 * (at[1] + 3));
		context.waitTicks(3);
		List<String> tip = context.computeOnClient(mc -> screen().tipForTest());
		if (tip.size() != 5 || !tip.get(1).contains("Ala") || !tip.get(4).contains("Igor")) throw new AssertionError("Tooltip over the faces: " + tip);
		context.takeScreenshot("server-friends");
		context.getInput().setCursorPos(10, 10);

		String problems = context.computeOnClient(mc -> String.join("\n", Ui.PROBLEMS));
		context.runOnClient(mc -> TestHooks.audit(false));
		if (!problems.isEmpty()) throw new AssertionError("Server list layout:\n" + problems);

		worlds(context);

		// switched off: no faces anywhere
		context.runOnClient(mc -> SlashHud.config.serverFriends = false);
		context.waitTicks(3);
		if (!context.computeOnClient(mc -> screen().friendsForTest("Znajomi Alfa")).isEmpty() || context.computeOnClient(mc -> screen().facesForTest("Znajomi Alfa")) != null)
			throw new AssertionError("Faces still show with the setting off");
		context.takeScreenshot("server-friends-off");
		context.runOnClient(mc -> SlashHud.config.serverFriends = true);

		// the game's own list: the faces after the server's name
		context.runOnClient(mc -> SlashHud.config.customServerList = false);
		open(context);
		String vanilla = context.computeOnClient(mc -> Compat.screen(mc).getClass().getName());
		if (!vanilla.equals(JoinMultiplayerScreen.class.getName())) throw new AssertionError("With the setting off the game's list should show, not " + vanilla);
		context.waitTicks(10);
		context.takeScreenshot("server-friends-vanilla");
	}

	/** In a friend's world (a real connection): a LAN world for the game, its points and map kept by the friend, and "Join" again stays there. */
	private void insideFriendWorld(ClientGameTestContext context) {
		int port;
		try (var free = new java.net.ServerSocket(0)) {
			port = free.getLocalPort();
		} catch (java.io.IOException e) {
			throw new AssertionError(e);
		}
		java.util.Properties properties = new java.util.Properties();
		properties.setProperty("server-port", String.valueOf(port));
		try (var server = context.worldBuilder().createServer(properties)) {
			// as the launcher starts the game right into the world: only the address is known to the game's own join
			context.runOnClient(mc -> LanWorlds.way("localhost:" + port, "ala", "Wyspa #Ali"));
			try (var connection = server.connect()) {
				context.waitTicks(20);
				String in = context.computeOnClient(mc -> mc.getCurrentServer().isLan() + " " + WaypointKeys.baseKey(mc) + " " + WaypointKeys.terrainKey(mc) + " " + WaypointKeys.describe(WaypointKeys.baseKey(mc)));
				if (!in.equals("true lan:ala/Wyspa  Ali lan:ala/Wyspa  Ali Wyspa  Ali · Ala")) throw new AssertionError("In a friend's world: " + in);
				var level = context.computeOnClient(mc -> mc.level);
				context.runOnClient(mc -> Social.joinLan("localhost:" + port, "ala", "Wyspa #Ali"));
				context.waitTicks(20);
				if (!context.computeOnClient(mc -> mc.level == level)) throw new AssertionError("Joining the world the player is in left it");
			}
		}
	}

	private void worlds(ClientGameTestContext context) {
		String version = context.computeOnClient(mc -> net.minecraft.SharedConstants.getCurrentVersion().name());
		context.runOnClient(mc -> {
			TestHooks.audit(true);
			LanWorlds.sampleForTest(List.of(new LanWorlds.World("me", "", "Mój drugi świat", 1, 8, version, false, true)),
				new LanWorlds.Rules("some", List.of("ala", "ewa"), true, 3), null, null);
			LanWorlds.presenceForTest("ala", "{\"lan\":true,\"world\":{\"name\":\"Wyspa Ali\",\"players\":2,\"max\":8,\"version\":\"" + version + " · Fabric\",\"ask\":true}}");
			LanWorlds.presenceForTest("bartek", "{\"lan\":true,\"world\":{\"name\":\"Stary świat Bartka\",\"players\":1,\"max\":8,\"version\":\"1.8.9\",\"ask\":false}}");
			// an older launcher says only that the world is open
			LanWorlds.presenceForTest("hania", "{\"lan\":true}");
			// offline, and closed again
			LanWorlds.presenceForTest("franek", "{\"lan\":true}");
			LanWorlds.presenceForTest("igor", "{\"lan\":true}");
			LanWorlds.presenceForTest("igor", "{\"lan\":false}");
		});
		open(context);
		String listed = context.computeOnClient(mc -> LanWorlds.list().stream().map(w -> w.id() + (w.joinable() ? "+" : "-")).sorted().toList().toString());
		if (!listed.equals("[ala+, bartek-, hania+, me+]")) throw new AssertionError("Worlds to join: " + listed);
		// a search finds a world by its name or its owner's
		for (String[] q : new String[][] { { "wyspa", "Wyspa Ali" }, { "Bartek", "Stary świat Bartka" } }) {
			context.runOnClient(mc -> screen().searchForTest(q[0]));
			context.waitTicks(3);
			List<String> shown = context.computeOnClient(mc -> screen().shownForTest());
			if (!shown.contains(q[1])) throw new AssertionError("Searching \"" + q[0] + "\" shows " + shown);
			if (q[0].equals("wyspa")) context.takeScreenshot("server-worlds-search");
		}
		context.runOnClient(mc -> screen().searchForTest("świat"));
		context.waitTicks(3);
		context.takeScreenshot("server-worlds");
		context.runOnClient(mc -> screen().searchForTest(""));
		context.waitTicks(3);
		context.runOnClient(mc -> screen().scrollToEndForTest());
		context.waitTicks(3);
		context.takeScreenshot("server-worlds-all");

		// joined as a LAN world, or the game turns away a player without a Microsoft account; a server typed by hand is not one
		ServerData before = context.computeOnClient(mc -> Reconnect.lastForTest());
		context.runOnClient(mc -> Social.joinLan("127.0.0.1:1", "ala", "Wyspa Ali"));
		context.waitFor(mc -> Compat.screen(mc) instanceof DisconnectedScreen);
		if (!context.computeOnClient(mc -> Reconnect.lastForTest().isLan())) throw new AssertionError("A friend's world is not joined as a LAN world");
		context.runOnClient(mc -> Social.join("127.0.0.1:2"));
		context.waitFor(mc -> Compat.screen(mc) instanceof DisconnectedScreen && !Reconnect.lastForTest().isLan());
		context.runOnClient(mc -> Reconnect.lastForTest(before));

		context.setScreen(() -> new LanScreen(null));
		context.waitTicks(5);
		uncovered(context.takeScreenshot("lan-rules"));
		context.setScreen(() -> dev.slash3rss.slashclient.hud.social.PickFriendsScreen.newGroup(null));
		context.waitTicks(5);
		uncovered(context.takeScreenshot("pick-friends-menu"));
		context.runOnClient(mc -> LanWorlds.sampleForTest(List.of(), new LanWorlds.Rules("all", List.of(), false, 0), "ala", "Ala"));
		context.setScreen(() -> new LanScreen(null));
		context.waitTicks(5);
		context.takeScreenshot("lan-rules-asking");
		// a click on "Nikt" is kept once the window closes
		int[] off = context.computeOnClient(mc -> ((LanScreen) Compat.screen(mc)).buttonForTest("off"));
		context.getInput().setCursorPos(2 * off[0], 2 * off[1]);
		context.waitTicks(2);
		context.getInput().pressMouse(com.mojang.blaze3d.platform.InputConstants.MOUSE_BUTTON_LEFT);
		context.waitTicks(2);
		context.setScreen(() -> null);
		context.waitTicks(2);
		String mode = context.computeOnClient(mc -> LanWorlds.rules().mode());
		if (!mode.equals("off")) throw new AssertionError("Who may join after a click on nobody: " + mode);
		String problems = context.computeOnClient(mc -> String.join("\n", Ui.PROBLEMS));
		context.runOnClient(mc -> TestHooks.audit(false));
		if (!problems.isEmpty()) throw new AssertionError("Worlds' layout:\n" + problems);

		// over the game: who asks, and the key that opens the answer
		try (var world = context.worldBuilder().create()) {
			context.waitTicks(20);
			// the game's own friends key (also O) unbound, as it is for a player
			context.computeOnClient(mc -> TestHooks.openGameControls(0));
			context.setScreen(() -> null);
			context.runOnClient(mc -> LanWorlds.sampleForTest(List.of(), new LanWorlds.Rules("all", List.of(), true, 0), "ala", "Ala"));
			context.waitTicks(3);
			context.takeScreenshot("lan-ask-hud");
			context.getInput().pressKey(SlashHud.friendsKey);
			context.waitTicks(3);
			if (!context.computeOnClient(mc -> Compat.screen(mc) instanceof LanScreen)) throw new AssertionError("The friends key does not open the answer");
			int[] yes = context.computeOnClient(mc -> ((LanScreen) Compat.screen(mc)).buttonForTest("yes"));
			context.getInput().setCursorPos(2 * yes[0], 2 * yes[1]);
			context.waitTicks(2);
			context.getInput().pressMouse(com.mojang.blaze3d.platform.InputConstants.MOUSE_BUTTON_LEFT);
			context.waitTicks(3);
			if (context.computeOnClient(mc -> Compat.screen(mc) != null || !LanWorlds.asking().isEmpty())) throw new AssertionError("The answer did not close the window");
			context.setScreen(() -> new dev.slash3rss.slashclient.hud.ui.SlashPauseScreen());
			context.waitTicks(5);
			context.takeScreenshot("lan-pause");
			context.setScreen(() -> null);
		}
		insideFriendWorld(context);
		context.runOnClient(mc -> LanWorlds.sampleForTest(List.of(), null, null, null));
		// the main menu's figure asks what we wear: without an answer it waits a while, it does not ask every frame
		if (!context.computeOnClient(mc -> Social.available())) throw new AssertionError("No launcher to ask what we wear");
		context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.cosmetics.CosmeticsScreen.loadOwn(mc));
		context.waitTicks(10);
		if (context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.cosmetics.CosmeticsScreen.loadOwn(mc))) throw new AssertionError("The menu asks again right after a failure");
		open(context);
		context.runOnClient(mc -> screen().searchForTest("Znajomi"));
		context.waitTicks(3);
	}
}

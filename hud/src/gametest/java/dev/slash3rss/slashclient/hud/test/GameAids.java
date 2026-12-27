package dev.slash3rss.slashclient.hud.test;

import dev.slash3rss.slashclient.hud.testing.TestHooks;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;

/** The helpers in a world: the TNT timer, damage numbers, the nick hider and drop protection. */
public class GameAids implements FabricClientGameTest {
	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(40);
			world.getServer().runCommand("time set 6000");
			// lit TNT in front of us: its seconds above it
			world.getServer().runCommand("execute as @p at @s run summon tnt ^ ^ ^5 {fuse:80,Fuse:80}");
			context.waitTicks(10);
			String label = context.computeOnClient(mc -> TestHooks.tntLabel());
			if (!label.endsWith(" s")) throw new AssertionError("No timer above the TNT: " + label);
			context.takeScreenshot("aids-tnt");
			world.getServer().runCommand("kill @e[type=tnt]");
			// a zombie hit: the damage rises from it
			world.getServer().runCommand("execute as @p at @s run summon zombie ^ ^ ^4 {NoAI:1b}");
			context.waitTicks(10);
			world.getServer().runCommand("damage @e[type=zombie,limit=1] 5");
			context.waitTicks(3);
			if (context.computeOnClient(mc -> TestHooks.damagePops()) < 1) throw new AssertionError("No damage number for the hit");
			context.takeScreenshot("aids-damage");
			// as big as set: two and a half times
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.damageNumbersScale = 2.5f);
			world.getServer().runCommand("damage @e[type=zombie,limit=1] 5");
			context.waitTicks(3);
			context.takeScreenshot("aids-damage-big");
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.damageNumbersScale = 1f);
			world.getServer().runCommand("kill @e[type=zombie]");
			// our nick written as "Ty" (the test plays in Polish or English: either word)
			String hidden = context.computeOnClient(mc -> TestHooks.hiddenNick(true));
			String shown = context.computeOnClient(mc -> TestHooks.hiddenNick(false));
			if (!hidden.matches("<(Ty|You)> hej") || shown.equals(hidden)) throw new AssertionError("Nick not hidden: " + hidden + " / " + shown);
			// a sword needs a second Q, dirt does not
			String guarded = context.computeOnClient(mc -> TestHooks.dropGuarded());
			if (!guarded.equals("true,false")) throw new AssertionError("Drop protection picked wrong items: " + guarded);
			// Q held: its repeats (also one that came just before it was let go) do not drop the sword; let go and pressed again does
			world.getServer().runCommand("item replace entity @p weapon.mainhand with minecraft:diamond_sword");
			context.waitTicks(5);
			var dropKey = com.mojang.blaze3d.platform.InputConstants.getKey("key.keyboard.q");
			context.getInput().holdKey(o -> o.keyDrop);
			for (int i = 0; i < 5; i++) {
				context.waitTicks(2);
				context.runOnClient(mc -> net.minecraft.client.KeyMapping.click(dropKey));
			}
			context.getInput().releaseKey(o -> o.keyDrop);
			context.waitTicks(5);
			String held = context.computeOnClient(mc -> TestHooks.handItem());
			if (!held.equals("minecraft:diamond_sword x1")) throw new AssertionError("Holding Q dropped the sword: " + held);
			context.getInput().pressKey(o -> o.keyDrop);
			context.waitTicks(5);
			held = context.computeOnClient(mc -> TestHooks.handItem());
			if (!held.equals("minecraft:air x0")) throw new AssertionError("Q pressed again did not drop the sword: " + held);
			// and by two quick presses
			world.getServer().runCommand("item replace entity @p weapon.mainhand with minecraft:diamond_sword");
			context.waitTicks(35);
			for (String want : new String[] { "minecraft:diamond_sword x1", "minecraft:air x0" }) {
				context.getInput().pressKey(o -> o.keyDrop);
				context.waitTicks(3);
				held = context.computeOnClient(mc -> TestHooks.handItem());
				if (!held.equals(want)) throw new AssertionError("Q pressed twice: " + held + " instead of " + want);
			}
			world.getServer().runCommand("kill @e[type=item]");
			// a scrollbar follows the mouse: dragged 70 of 133 px of track, then clicked at its very end
			String bar = context.computeOnClient(mc -> TestHooks.scrollbarDrag());
			String[] parts = bar.split(",");
			if (!parts[0].equals("true") || Integer.parseInt(parts[1]) < 150 || Integer.parseInt(parts[2]) < 390) throw new AssertionError("The scrollbar does not follow the mouse: " + bar);
			// the creative inventory's search: Polish names (without Polish letters) in a game in English, and English ones
			world.getServer().runCommand("gamemode creative @a");
			context.waitTicks(5);
			for (String q : new String[] { "miecz diament", "diamond sword", "diamentowy miecz" }) {
				String found = context.computeOnClient(mc -> TestHooks.creativeSearch(q));
				if (!found.startsWith("true ")) throw new AssertionError("The creative search for '" + q + "' misses the diamond sword: " + found);
			}
			context.waitTicks(3);
			context.takeScreenshot("aids-creative-search");
			context.setScreen(() -> null);
			// "Ciemne okna gry": the inventory and the creative inventory dark, their labels light; then back
			var dark = context.computeOnClient(mc -> TestHooks.darkGui(true, "dark"));
			context.waitFor(mc -> dark.isDone(), 1200);
			// past the reload screen fading out
			context.waitTicks(80);
			int darkLabel = context.computeOnClient(mc -> TestHooks.darkLabel());
			if (darkLabel != 0xE0E0E0) throw new AssertionError("A window's label with the dark windows: " + Integer.toHexString(darkLabel));
			context.computeOnClient(mc -> TestHooks.creativeSearch("diamond sword"));
			context.waitTicks(3);
			context.takeScreenshot("aids-dark-creative");
			world.getServer().runCommand("gamemode survival @a");
			context.waitTicks(5);
			context.runOnClient(mc -> TestHooks.openInventory());
			context.waitTicks(3);
			context.takeScreenshot("aids-dark-inventory");
			for (String kind : new String[] { "chest", "furnace", "crafting", "anvil", "enchanting", "brewing", "advancements" }) {
				context.runOnClient(mc -> TestHooks.openWindow(kind));
				context.waitTicks(3);
				context.takeScreenshot("aids-dark-" + kind);
			}
			context.setScreen(() -> null);
			var darker = context.computeOnClient(mc -> TestHooks.darkGui(true, "darker"));
			context.waitFor(mc -> darker.isDone(), 1200);
			context.waitTicks(80);
			context.runOnClient(mc -> TestHooks.openInventory());
			context.waitTicks(3);
			context.takeScreenshot("aids-darker-inventory");
			context.setScreen(() -> null);
			var light = context.computeOnClient(mc -> TestHooks.darkGui(false, "dark"));
			context.waitFor(mc -> light.isDone(), 1200);
			context.waitTicks(20);
			// "Okna w wyglądzie bloków": the crafting table's top over its grid, the furnace's front, the enchanting table's cloth…
			// (past the light windows' reload fading out first)
			context.waitTicks(60);
			var blocks = context.computeOnClient(mc -> TestHooks.blockWindows(true));
			context.waitFor(mc -> blocks.isDone(), 1200);
			// other players' cosmetics switched off: theirs gone, ours still on (also under the id a server without premium accounts gives us)
			String theirsOn = context.computeOnClient(mc -> TestHooks.othersCosmetics(true)), theirsOff = context.computeOnClient(mc -> TestHooks.othersCosmetics(false));
			if (!theirsOn.equals("aurora | aurora | aurora") || !theirsOff.equals("null | aurora | aurora")) throw new AssertionError("Other players' cosmetics: " + theirsOn + " / " + theirsOff);
			// the launcher's saving mode for slower computers: other players' cosmetics and the season gone, ours still on
			boolean seasonSaving = context.computeOnClient(mc -> TestHooks.lowSpec("pi"));
			String saving = context.computeOnClient(mc -> TestHooks.othersCosmetics(true));
			// and a new config with only the game's own parts on
			String savingModules = context.computeOnClient(mc -> TestHooks.defaultModulesOn());
			if (!savingModules.equals("actionbar,bossbar,chat,scoreboard,tablist,titles,toasts")) throw new AssertionError("The saving mode's modules: " + savingModules);
			context.runOnClient(mc -> TestHooks.lowSpec(null));
			if (seasonSaving || !saving.equals("null | aurora | aurora")) throw new AssertionError("The saving mode: season " + seasonSaving + ", cosmetics " + saving);
			// switched at once: the game's resources are not reloaded
			context.waitTicks(2);
			if (context.computeOnClient(mc -> TestHooks.reloading())) throw new AssertionError("The block windows' switch reloaded the resources");
			context.runOnClient(mc -> TestHooks.openInventory());
			context.waitTicks(3);
			context.takeScreenshot("aids-block-inventory");
			for (String kind : new String[] { "chest", "furnace", "crafting", "anvil", "enchanting", "brewing", "dispenser", "hopper", "shulker", "smithing", "beacon", "villager" }) {
				context.runOnClient(mc -> TestHooks.openWindow(kind));
				context.waitTicks(3);
				context.takeScreenshot("aids-block-" + kind);
			}
			int blockLabel = context.computeOnClient(mc -> TestHooks.darkLabel());
			if (blockLabel != 0xFFFFFF) throw new AssertionError("A window's label on its block: " + Integer.toHexString(blockLabel));
			// a red shulker box in front of the player: its window red
			context.setScreen(() -> null);
			world.getServer().runCommand("execute as @p at @s anchored eyes run setblock ^ ^ ^2 red_shulker_box");
			context.waitTicks(10);
			context.runOnClient(mc -> TestHooks.openWindow("shulker"));
			context.waitTicks(10);
			context.takeScreenshot("aids-block-shulker-red");
			context.setScreen(() -> null);
			world.getServer().runCommand("execute as @p at @s anchored eyes run setblock ^ ^ ^2 air");
			var plain = context.computeOnClient(mc -> TestHooks.blockWindows(false));
			context.waitFor(mc -> plain.isDone(), 1200);
			context.waitTicks(20);
			world.getServer().runCommand("gamemode survival @a");
			// SlashClient's keys in its own window
			context.runOnClient(mc -> TestHooks.audit(true));
			int keys = context.computeOnClient(mc -> TestHooks.openKeybinds());
			if (keys < 5) throw new AssertionError("The keys window lists only " + keys + " keys");
			context.waitTicks(5);
			context.takeScreenshot("aids-keybinds");
			context.runOnClient(mc -> TestHooks.reportAudit());
			// the game's Controls: SlashClient's keys in their groups, no name under a key's button, and the game's
			// Friends Screen key unbound (SlashClient's friends are on O)
			String friendsKey = context.computeOnClient(mc -> TestHooks.openGameControls(0));
			if (!friendsKey.equals("skip")) {
				if (!friendsKey.equals("key.keyboard.unknown")) throw new AssertionError("The game's Friends Screen key: " + friendsKey);
				context.waitTicks(5);
				context.runOnClient(mc -> TestHooks.openGameControls(0.72));
				context.waitTicks(5);
				context.takeScreenshot("aids-controls-groups");
				context.runOnClient(mc -> TestHooks.openGameControls(1));
				context.waitTicks(5);
				context.takeScreenshot("aids-controls-groups-end");
				context.setScreen(() -> null);
			}
			// a key preset saved, the key changed, the preset loaded (read back from its file)
			String presets = context.computeOnClient(mc -> TestHooks.keyPresetsRoundTrip());
			String[] p = presets.split("\\|");
			if (!p[0].equals("key.keyboard.space") || !p[1].equals("key.keyboard.k,1,PvP") || !p[2].equals("1")) throw new AssertionError("Key presets: " + presets);
			context.waitTicks(5);
			context.takeScreenshot("aids-key-presets");
			// the bin clicked once: the question is written in red in the preset's row
			context.runOnClient(mc -> {
				var s = dev.slash3rss.slashclient.hud.Compat.screen(mc);
				TestHooks.mouse("press", new double[] { (s.width + Math.min(s.width - 24, 340)) / 2.0 - 20, (s.height - 150) / 2.0 + 86 });
			});
			context.waitTicks(3);
			int[] at = context.computeOnClient(mc -> {
				var s = dev.slash3rss.slashclient.hud.Compat.screen(mc);
				return new int[] { s.width, (s.width - Math.min(s.width - 24, 340)) / 2 + 12, (s.height - 150) / 2 + 80 };
			});
			redText(context.takeScreenshot("aids-key-presets-delete"), at);
			context.runOnClient(mc -> TestHooks.reportAudit());
			context.runOnClient(mc -> TestHooks.keyPresetsCleanUp(p[3]));
			context.runOnClient(mc -> TestHooks.audit(false));
			context.setScreen(() -> null);
		}
	}

	/** Red letters in the 100×12 GUI pixels from `at` (the screen's width, x, y). */
	private static void redText(java.nio.file.Path shot, int[] at) {
		try {
			var img = javax.imageio.ImageIO.read(shot.toFile());
			double scale = img.getWidth() / (double) at[0];
			int red = 0;
			for (int x = (int) (at[1] * scale); x < (at[1] + 100) * scale; x++) {
				for (int y = (int) (at[2] * scale); y < (at[2] + 12) * scale; y++) {
					var c = new java.awt.Color(img.getRGB(x, y));
					if (c.getRed() > 200 && c.getGreen() < 130 && c.getBlue() < 130) red++;
				}
			}
			if (red < 50) throw new AssertionError("The question before deleting a key preset is not to be seen: " + red + " red pixels");
		} catch (java.io.IOException e) {
			throw new java.io.UncheckedIOException(e);
		}
	}
}

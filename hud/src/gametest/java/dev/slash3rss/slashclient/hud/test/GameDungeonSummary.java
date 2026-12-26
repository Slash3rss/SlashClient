package dev.slash3rss.slashclient.hud.test;

import dev.slash3rss.slashclient.hud.skyup.DungeonHistoryScreen;
import dev.slash3rss.slashclient.hud.skyup.DungeonRun;
import dev.slash3rss.slashclient.hud.testing.TestHooks;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;

/**
 * The summary of a dungeon trip: the boss bar "Dungeon poz. 2" up, items picked up from the ground (one a
 * server's own, paper with a model, and the mystic ore, put first), cobblestone given by a command and cobblestone thrown away and picked up
 * again (neither is loot), and kills: a normal mob, an elite and a mini boss; the boss bar gone, the card with the summary, and the list of trips kept.
 * A trip ended by leaving the world keeps the server's model on its items too.
 */
public class GameDungeonSummary implements FabricClientGameTest {
	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			var server = world.getServer();
			context.waitTicks(40);
			server.runCommand("time set 6000");
			server.runCommand("gamemode survival @a");
			server.runCommand("clear @a");
			context.runOnClient(mc -> DungeonRun.quickForTest());
			server.runCommand("bossbar add dungeon \"Dungeon poz. 2\"");
			server.runCommand("bossbar set dungeon players @a");
			context.waitTicks(40);
			if (!context.computeOnClient(mc -> DungeonRun.running())) throw new AssertionError("No trip began with the boss bar");
			// the bar 40% full: of level 2's 225 xp (130·2 − 9·4 + 8/5), 90
			server.runCommand("bossbar set dungeon max 100");
			server.runCommand("bossbar set dungeon value 40");
			context.waitTicks(20);
			String bar = context.computeOnClient(mc -> {
				var overlay = dev.slash3rss.slashclient.hud.Compat.bossOverlay(mc);
				var event = ((dev.slash3rss.slashclient.hud.mixin.BossHealthOverlayAccessor) overlay).slashclient$events().values().iterator().next();
				return dev.slash3rss.slashclient.hud.skyup.DungeonMap.withXp(event.getName(), 0.4f).getString();
			});
			if (!bar.equals("Dungeon poz. 2 · 90/225 xp")) throw new AssertionError("The dungeon's boss bar: " + bar);
			context.takeScreenshot("dungeon-xp");

			// given by a command: not the dungeon's
			server.runCommand("item replace entity @a hotbar.0 with cobblestone 5");
			// on the ground: the dungeon's
			server.runCommand("execute at @p run summon item ~ ~ ~ {Item:{id:\"minecraft:diamond\",count:3}}");
			server.runCommand("execute at @p run summon item ~ ~ ~ {Item:{id:\"minecraft:paper\",count:2,components:{\"minecraft:custom_model_data\":{floats:[5f]}}}}");
			// the mystic ore (a head with the dungeon plugin's mark): fewer than the diamonds, yet first
			server.runCommand("execute at @p run summon item ~ ~ ~ {Item:{id:\"minecraft:player_head\",count:1,components:{\"minecraft:custom_model_data\":{floats:[10306f]},"
				+ "\"minecraft:custom_data\":{PublicBukkitValues:{\"kdungeons:mistyczna_ruda\":1}}}}}");
			context.waitTicks(30);
			// thrown away and picked up again: not loot
			context.runOnClient(mc -> {
				TestHooks.selectSlot(0);
				//#if MC >= 26.3
				mc.gameMode.dropItem(mc.player, true);
				//#else
				//$ mc.player.drop(true);
				//#endif
			});
			context.waitTicks(15);
			// to where it fell, to pick it up again
			server.runCommand("execute as @p at @e[type=item,limit=1,sort=nearest] run tp @s ~ ~ ~");
			context.waitTicks(60);
			int back = context.computeOnClient(mc -> mc.player.getInventory().countItem(net.minecraft.world.item.Items.COBBLESTONE));
			if (back != 5) throw new AssertionError("The cobblestone did not come back: " + back);

			// kills, by the mob's class: a normal one, an elite and two mini bosses
			context.runOnClient(mc -> {
				DungeonRun.killed(1, 1);
				DungeonRun.killed(1, 2);
				DungeonRun.killed(2, 3);
			});
			// the player's own XP (spent XP does not count) and a job's boss bar, its XP growing and a level going up
			server.runCommand("xp add @p 7 points");
			server.runCommand("bossbar add job \"Górnik (poziom 2) 744/3 599 xp (+3 xp)\"");
			server.runCommand("bossbar set job players @a");
			context.waitTicks(15);
			server.runCommand("bossbar set job name \"Górnik (poziom 2) 3 590/3 599 xp (+3 xp)\"");
			context.waitTicks(15);
			server.runCommand("bossbar set job name \"Górnik (poziom 3) 3/5 000 xp (+12 xp)\"");
			server.runCommand("xp add @p -3 points");
			context.waitTicks(15);
			// the miner's XP came in: its line is there at once ("…" until a second gain gives a pace)
			String eta = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.LevelEta.linesForTest());
			if (eta.lines().noneMatch(l -> l.contains("Górnik"))) throw new AssertionError("The miner's time to the next level: " + eta);
			// the pace: 300 XP after the first gain in 30 s, 600 to go, so 60 s at the last gain and 55 s five seconds on;
			// 25 s after the last gain still counting down (35 s); stopped (no XP for over three of its 10 s gaps): none
			String times = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.LevelEta.etaForTest(600, 30, "0:100", "10:100", "20:100", "30:100")
				+ " " + dev.slash3rss.slashclient.hud.skyup.LevelEta.etaForTest(600, 35, "0:100", "10:100", "20:100", "30:100")
				+ " " + dev.slash3rss.slashclient.hud.skyup.LevelEta.etaForTest(600, 55, "0:100", "10:100", "20:100", "30:100")
				+ " " + dev.slash3rss.slashclient.hud.skyup.LevelEta.etaForTest(600, 65, "0:100", "10:100", "20:100", "30:100")
				+ " " + dev.slash3rss.slashclient.hud.skyup.LevelEta.etaForTest(600, 1, "0:100")
				+ " " + dev.slash3rss.slashclient.hud.skyup.LevelEta.duration(55) + "|" + dev.slash3rss.slashclient.hud.skyup.LevelEta.duration(252));
			if (!times.equals("60 55 35 -1 -1 ~55 s|~4 min 12 s")) throw new AssertionError("The time to the next level: " + times);
			// the jobs' and the player's show no time in the dungeon's module
			String live = context.computeOnClient(mc -> DungeonRun.liveForTest());
			if (live.lines().anyMatch(l -> l.contains("Górnik") && l.contains("~"))) throw new AssertionError("The dungeon's module: " + live);
			context.takeScreenshot("dungeon-xp-live");
			// with the chat open a click on the module's top folds it to its name, its top staying put; a click again unfolds it
			context.setScreen(dev.slash3rss.slashclient.hud.Compat::chatScreen);
			context.waitTicks(5);
			String whole = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.foldTargetForTest("dungeonxp"));
			String[] r = whole.split(" ");
			if (r.length != 4) throw new AssertionError("No top to click on the dungeon's XP: " + whole);
			int cx = Integer.parseInt(r[0]) + 4, cy = Integer.parseInt(r[1]) + 4;
			if (!context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.clickFold(mc, cx, cy))) throw new AssertionError("The click did not fold it");
			context.waitTicks(3);
			String folded = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.foldTargetForTest("dungeonxp"));
			String[] f = folded.split(" ");
			if (f.length != 4 || !f[1].equals(r[1]) || Integer.parseInt(f[3]) >= 30 || !context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.placement("dungeonxp").folded))
				throw new AssertionError("Folded: " + whole + " -> " + folded);
			context.takeScreenshot("dungeon-xp-folded");
			// the folded name is narrower (kept by the right edge): clicked where it is now
			int fx = Integer.parseInt(f[0]) + 4, fy = Integer.parseInt(f[1]) + 4;
			if (!context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.clickFold(mc, fx, fy))) throw new AssertionError("The click did not unfold it");
			context.waitTicks(3);
			String unfolded = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.foldTargetForTest("dungeonxp"));
			if (!unfolded.equals(whole) || context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.placement("dungeonxp").folded)) throw new AssertionError("Unfolded: " + whole + " -> " + unfolded);
			context.setScreen(() -> null);
			server.runCommand("bossbar remove job");
			// a server's bar with a very long name (reading one could take seconds each tick) is left out
			String spaces = " ".repeat(300);
			server.runCommand("bossbar add long \"Rybak (poziom 1) 1/9 xp" + spaces + "\"");
			server.runCommand("bossbar set long players @a");
			context.waitTicks(15);
			server.runCommand("bossbar set long name \"Rybak (poziom 1) 5/9 xp" + spaces + "\"");
			context.waitTicks(15);
			server.runCommand("bossbar remove long");
			eta = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.LevelEta.linesForTest());
			if (eta.contains("Rybak")) throw new AssertionError("A very long boss bar was read: " + eta);
			// a level up on the way: all of level 2 (225, from an empty bar) and a tenth of level 3's 314 (130·3 − 81 + 27/5)
			server.runCommand("bossbar set dungeon name \"Dungeon poz. 3\"");
			server.runCommand("bossbar set dungeon value 10");
			context.waitTicks(30);
			server.runCommand("bossbar remove dungeon");
			context.waitTicks(25);
			String last = context.computeOnClient(mc -> DungeonRun.lastForTest());
			if (!last.equals("poz. 3, loot 0, kills 4/1/2, xp 256, got player_head* 1 diamond 3 paper* 2")) throw new AssertionError("The trip kept: " + last);
			if (!context.computeOnClient(mc -> DungeonRun.showing())) throw new AssertionError("No summary card");
			// 7 of the player's own; the miner's 2 846 to 3 590, then 9 to its level's end and 3 into the next
			String xp = context.computeOnClient(mc -> DungeonRun.xpForTest());
			// levels gone up: the dungeon 2 → 3, the player 0 → 1 (7 points, then 3 spent: still counted), the miner 2 → 3
			if (!xp.equals("player 7, Górnik 2858 | levels [2, 3] [0, 1] Górnik[2, 3]")) throw new AssertionError("The trip's XP: " + xp);
			// the list keeps the server's model on its items
			String kept = context.computeOnClient(mc -> DungeonRun.keptLooksForTest());
			if (!kept.equals("player_head* diamond paper*")) throw new AssertionError("The list's items: " + kept);
			context.takeScreenshot("dungeon-summary");

			context.setScreen(() -> new DungeonHistoryScreen(null));
			context.waitTicks(10);
			context.takeScreenshot("dungeon-history");
			context.runOnClient(mc -> ((DungeonHistoryScreen) dev.slash3rss.slashclient.hud.Compat.screen(mc)).openNewestForTest());
			context.waitTicks(5);
			context.takeScreenshot("dungeon-history-whole");
			context.setScreen(() -> null);

			// the XP a level takes, learned from the damage dealt: a server whose level 2 takes 300, not the formula's 225
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.DungeonXp.clearForTest());
			server.runCommand("bossbar add dungeon \"Dungeon poz. 2\"");
			server.runCommand("bossbar set dungeon players @a");
			server.runCommand("bossbar set dungeon max 300");
			server.runCommand("bossbar set dungeon value 120");
			server.runCommand("execute at @p run summon husk ^ ^ ^3 {NoAI:1b,PersistenceRequired:1b,Tags:[\"xp\"],attributes:[{id:\"minecraft:max_health\",base:100}],Health:100f}");
			context.waitTicks(40);
			for (int hit = 1; hit <= 3; hit++) {
				context.runOnClient(mc -> {
					var husk = mc.level.getEntitiesOfClass(net.minecraft.world.entity.Mob.class, mc.player.getBoundingBox().inflate(8)).get(0);
					dev.slash3rss.slashclient.hud.skyup.DungeonXp.attacked(mc.player, husk);
				});
				server.runCommand("damage @e[type=husk,tag=xp,limit=1] 10");
				context.waitTicks(3);
				server.runCommand("bossbar set dungeon value " + (120 + hit * 10));
				context.waitTicks(30);
			}
			String learned = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.DungeonXp.learnedForTest(2));
			if (!learned.startsWith("30/0.1/3")) throw new AssertionError("Learned of level 2: " + learned);
			String learnedBar = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.DungeonMap.withXp(net.minecraft.network.chat.Component.literal("Dungeon poz. 2"), 0.5f).getString());
			if (!learnedBar.equals("Dungeon poz. 2 · 150/300 xp")) throw new AssertionError("The bar with the learned XP: " + learnedBar);
			// a level not measured: the formula, scaled as level 2 was (300/225): level 3 314 → 419
			int three = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.DungeonMap.xpNeeded(3));
			if (three != 419) throw new AssertionError("Level 3 scaled: " + three);
			//#if MC >= 26.3
			// how far the player got in SkyUp's dungeons is kept for its task: another server's bar of the same words does not raise it
			boolean onSkyUp = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.SkyTasks.testWorld);
			long levelBefore = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.SkyTasks.data().dungeonLevel);
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.SkyTasks.testWorld = false);
			server.runCommand("bossbar set dungeon name \"Dungeon poz. 99\"");
			context.waitTicks(30);
			long elsewhere = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.SkyTasks.data().dungeonLevel);
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.SkyTasks.testWorld = true);
			context.waitTicks(30);
			long onIt = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.SkyTasks.data().dungeonLevel);
			context.runOnClient(mc -> {
				dev.slash3rss.slashclient.hud.skyup.SkyTasks.testWorld = onSkyUp;
				dev.slash3rss.slashclient.hud.skyup.SkyTasks.data().dungeonLevel = levelBefore;
			});
			if (elsewhere != levelBefore || onIt != 99) throw new AssertionError("The dungeon's level kept: before " + levelBefore + ", off SkyUp " + elsewhere + ", on it " + onIt);
			//#endif
			server.runCommand("bossbar remove dungeon");
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.skyup.DungeonXp.clearForTest());
			context.waitTicks(25);

			// the next trip, and the world left in the middle of it
			server.runCommand("bossbar add dungeon \"Dungeon poz. 2\"");
			server.runCommand("bossbar set dungeon players @a");
			context.waitTicks(40);
			server.runCommand("execute at @p run summon item ~ ~ ~ {Item:{id:\"minecraft:paper\",count:2,components:{\"minecraft:custom_model_data\":{floats:[5f]}}}}");
			context.waitTicks(40);
			if (!context.computeOnClient(mc -> DungeonRun.running())) throw new AssertionError("No second trip");
		}
		context.waitTicks(5);
		String left = context.computeOnClient(mc -> DungeonRun.running() + " " + DungeonRun.lastForTest() + " " + DungeonRun.history().get(0).gains().get(0).stack());
		if (!left.startsWith("false ") || !left.contains("got paper* 2") || !left.contains("custom_model_data")) throw new AssertionError("The trip ended by leaving the world: " + left);
	}
}

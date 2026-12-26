package dev.slash3rss.slashclient.hud.test;

import dev.slash3rss.slashclient.hud.testing.TestHooks;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;

/**
 * A potion running out: an effect given by a command says nothing when it ends; a potion really drunk does (a toast
 * in the corner); with a warning five seconds early it says so once, on the banner at the top, and not again at the end.
 * A portal or another sector on the way changes nothing; dying or an effect left in the other world is no end.
 */
public class GamePotionEnd implements FabricClientGameTest {
	//#if MC >= 1.21.11
	private static final String RESPAWN = "immediate_respawn";
	//#else
	//$ private static final String RESPAWN = "doImmediateRespawn";
	//#endif

	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		int told;
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(40);
			world.getServer().runCommand("time set 6000");
			world.getServer().runCommand("gamemode survival @a");
			context.runOnClient(mc -> { TestHooks.firstPerson(); TestHooks.lookSouth(); TestHooks.potionEnd("toast", 0); });

			// not from a potion: nothing
			int before = context.computeOnClient(mc -> TestHooks.potionNotifications());
			world.getServer().runCommand("effect give @a minecraft:jump_boost 2");
			context.waitTicks(60);
			int afterCommand = context.computeOnClient(mc -> TestHooks.potionNotifications());
			if (afterCommand != before) throw new AssertionError("A notification for an effect given by a command");

			// a potion of 3 s drunk: told when it ends
			drink(context, world, 60);
			int toast = waitFor(context, before + 1, 100);
			if (toast != before + 1) throw new AssertionError("No notification when the drunk potion ran out: " + toast);
			context.waitTicks(10);
			context.takeScreenshot("potion-end-toast");

			// 10 s with a warning 5 s early, on the banner: once, not again at the end
			context.runOnClient(mc -> TestHooks.potionEnd("banner", 5));
			drink(context, world, 200);
			int warned = waitFor(context, toast + 1, 160);
			if (warned != toast + 1) throw new AssertionError("No warning before the potion ran out: " + warned);
			context.waitTicks(10);
			if (!context.computeOnClient(mc -> TestHooks.potionBanner())) throw new AssertionError("No banner for the warning");
			context.takeScreenshot("potion-end-banner");
			context.waitTicks(140);
			int end = context.computeOnClient(mc -> TestHooks.potionNotifications());
			if (end != warned) throw new AssertionError("Told again at the end after the warning: " + end);

			// through a portal: the game makes a new player, the potion still runs out there
			context.runOnClient(mc -> TestHooks.potionEnd("toast", 0));
			world.getServer().runCommand("difficulty peaceful");
			world.getServer().runCommand("effect give @a minecraft:jump_boost 14");
			context.waitTicks(5);
			drink(context, world, 200);
			context.waitTicks(40);
			var overworld = context.computeOnClient(mc -> mc.player);
			world.getServer().runCommand("execute in minecraft:the_nether run tp @a 0 100 0");
			context.waitFor(mc -> mc.player != overworld && mc.player != null, 200);
			// a room in the Nether's rock
			world.getServer().runCommand("execute in minecraft:the_nether run fill -3 99 -3 3 104 3 stone");
			world.getServer().runCommand("execute in minecraft:the_nether run fill -2 100 -2 2 103 2 air");
			world.getServer().runCommand("execute in minecraft:the_nether run tp @a 0 100 0");
			int early = context.computeOnClient(mc -> TestHooks.potionNotifications());
			if (early != end) throw new AssertionError("The portal was told as the potion's end: " + early);
			int portal = waitFor(context, end + 1, 260);
			if (portal != end + 1) throw new AssertionError("No notification for a potion that ran out after a portal: " + portal);
			// the command's effect ended there too, nothing said
			context.waitTicks(100);
			expect(context, portal, "an effect given by a command, after a portal");
			told = portal;

			//#if MC >= 1.20.2
			// another sector: a moment without a player; the server sends the potion again, then it runs out
			drink(context, world, 600);
			context.waitTicks(20);
			SectorChange.run(context, world, () -> {});
			world.getServer().runOnServer(s -> {
				var p = s.getPlayerList().getPlayers().get(0);
				p.removeAllEffects();
				//#if MC >= 1.21.5
				var speed = net.minecraft.world.effect.MobEffects.SPEED;
				//#else
				//$ var speed = net.minecraft.world.effect.MobEffects.MOVEMENT_SPEED;
				//#endif
				p.addEffect(new net.minecraft.world.effect.MobEffectInstance(speed, 100, 1));
			});
			portal = waitFor(context, ++told, 200);
			if (portal != told) throw new AssertionError("No notification for a potion that ran out after a sector change: " + portal);

			// a sector without the potion's effect: it did not run out
			drink(context, world, 600);
			context.waitTicks(20);
			SectorChange.run(context, world, () -> {});
			world.getServer().runOnServer(s -> s.getPlayerList().getPlayers().get(0).removeAllEffects());
			context.waitTicks(80);
			expect(context, told, "an effect the other sector does not have");
			//#endif

			// dying takes it away, and so does leaving the world
			drink(context, world, 600);
			world.getServer().runCommand("gamerule " + RESPAWN + " true");
			world.getServer().runCommand("kill @a");
			context.waitTicks(80);
			expect(context, told, "a potion lost by dying");
			drink(context, world, 600);
		}
		context.waitTicks(60);
		expect(context, told, "a potion of a world left");
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(80);
			expect(context, told, "a potion of the world before");
		}
	}

	/** The player drinks a potion of speed II lasting `ticks`, holding the use key as a player would. */
	private static void drink(ClientGameTestContext context, TestSingleplayerContext world, int ticks) {
		world.getServer().runCommand("item replace entity @p weapon.mainhand with minecraft:potion[potion_contents={custom_effects:[{id:\"minecraft:speed\",duration:" + ticks + ",amplifier:1}]}]");
		context.waitTicks(5);
		context.getInput().holdKey(o -> o.keyUse);
		context.waitTicks(40);
		context.getInput().releaseKey(o -> o.keyUse);
		if (context.computeOnClient(mc -> mc.player.getActiveEffects().isEmpty())) {
			context.takeScreenshot("potion-not-drunk");
			throw new AssertionError("The potion was not drunk");
		}
	}

	private static void expect(ClientGameTestContext context, int want, String what) {
		int n = context.computeOnClient(mc -> TestHooks.potionNotifications());
		if (n != want) throw new AssertionError("A notification for " + what);
	}

	/** Waits up to `ticks` for `want` notifications: how many there are then. */
	private static int waitFor(ClientGameTestContext context, int want, int ticks) {
		int n = 0;
		for (int i = 0; i < ticks; i++) {
			context.waitTicks(1);
			n = context.computeOnClient(mc -> TestHooks.potionNotifications());
			if (n >= want) return n;
		}
		return n;
	}
}

package dev.slash3rss.slashclient.hud.test;

import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;

/**
 * What a proxy does when it moves the player to another of its servers (SkyUp's sectors): the connection stays, the
 * game goes back to its configuration for a moment (no player, no level) and joins a world again (from 1.20.2).
 */
//#if MC >= 1.20.2
final class SectorChange {
	private SectorChange() {}

	/** `between` runs while the player is in neither world. */
	static void run(ClientGameTestContext context, TestSingleplayerContext world, Runnable between) {
		world.getServer().runOnServer(s -> s.getPlayerList().getPlayers().get(0).connection.switchToConfig());
		context.waitFor(mc -> mc.player == null && mc.level == null, 200);
		context.waitTicks(10);
		between.run();
		world.getServer().runOnServer(s -> ((net.minecraft.server.network.ServerConfigurationPacketListenerImpl) s.getConnection().getConnections().get(0).getPacketListener()).returnToWorld());
		context.waitFor(mc -> mc.player != null && mc.level != null, 400);
	}
}
//#endif

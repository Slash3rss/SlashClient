package net.fabricmc.fabric.api.client.gametest.v1.context;

import dev.slash3rss.slashclient.hud.testing.TestHooks;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.server.MinecraftServer;

/** An open world of the test's own; closing it ends on the title screen. */
public final class TestSingleplayerContext implements AutoCloseable {
	private final ClientGameTestContext context;
	private final MinecraftServer server;

	public TestSingleplayerContext(ClientGameTestContext context, MinecraftServer server) {
		this.context = context;
		this.server = server;
	}

	public TestClientWorldContext getClientWorld() {
		return new TestClientWorldContext(context);
	}

	public TestServerContext getServer() {
		return new TestServerContext(server);
	}

	@Override
	public void close() {
		// the last thing a failed test saw
		context.takeScreenshot("world-closing");
		leave(context);
		context.setScreen(TitleScreen::new);
	}

	/** Out of the world, if one is open. */
	public static void leave(ClientGameTestContext context) {
		context.runOnClient(minecraft -> {
			if (minecraft.level != null) minecraft.disconnectFromWorld(ClientLevel.DEFAULT_QUIT_MESSAGE);
		});
		context.waitFor(mc -> mc.level == null && mc.getSingleplayerServer() == null, 1200);
	}
}

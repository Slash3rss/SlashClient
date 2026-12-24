package net.fabricmc.fabric.api.client.gametest.v1.world;

import dev.slash3rss.slashclient.hud.Compat;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestServerContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.LevelLoadingScreen;
import net.minecraft.client.gui.screens.worldselection.CreateWorldScreen;
import net.minecraft.client.gui.screens.worldselection.WorldCreationUiState;
import net.minecraft.core.registries.Registries;
import net.minecraft.world.level.levelgen.presets.WorldPresets;

import java.util.Properties;
import java.util.function.Consumer;

/** A new world, flat and quiet unless the test wants another. */
public final class TestWorldBuilder {
	private final ClientGameTestContext context;
	private boolean consistent = true;
	private Consumer<WorldCreationUiState> adjust = s -> {};

	public TestWorldBuilder(ClientGameTestContext context) {
		this.context = context;
	}

	public TestWorldBuilder setUseConsistentSettings(boolean on) {
		consistent = on;
		return this;
	}

	public TestWorldBuilder adjustSettings(Consumer<WorldCreationUiState> settings) {
		adjust = settings;
		return this;
	}

	public TestSingleplayerContext create() {
		context.runOnClient(mc -> {
			//#if MC >= 1.21.9
			var before = Compat.screen(mc);
			CreateWorldScreen.openFresh(mc, () -> mc.setScreenAndShow(before));
			//#else
			//$ CreateWorldScreen.openFresh(mc, Compat.screen(mc));
			//#endif
			WorldCreationUiState state = ((CreateWorldScreen) Compat.screen(mc)).getUiState();
			if (consistent) {
				//#if MC >= 1.21.2
				state.setWorldType(new WorldCreationUiState.WorldTypeEntry(state.getSettings().worldgenLoadContext().lookupOrThrow(Registries.WORLD_PRESET).getOrThrow(WorldPresets.FLAT)));
				//#else
				//$ state.setWorldType(new WorldCreationUiState.WorldTypeEntry(state.getSettings().worldgenLoadContext().registryOrThrow(Registries.WORLD_PRESET).getHolderOrThrow(WorldPresets.FLAT)));
				//#endif
				state.setSeed("1");
				state.setGenerateStructures(false);
				//#if MC >= 1.21.11
				var rules = state.getGameRules();
				rules.set(net.minecraft.world.level.gamerules.GameRules.ADVANCE_TIME, false, null);
				rules.set(net.minecraft.world.level.gamerules.GameRules.ADVANCE_WEATHER, false, null);
				rules.set(net.minecraft.world.level.gamerules.GameRules.SPAWN_MOBS, false, null);
				//#else
				//$ state.getGameRules().getRule(net.minecraft.world.level.GameRules.RULE_DAYLIGHT).set(false, null);
				//$ state.getGameRules().getRule(net.minecraft.world.level.GameRules.RULE_WEATHER_CYCLE).set(false, null);
				//$ state.getGameRules().getRule(net.minecraft.world.level.GameRules.RULE_DOMOBSPAWNING).set(false, null);
				//#endif
			}
			adjust.accept(state);
		});
		context.clickScreenButton("selectWorld.create");
		context.waitFor(TestWorldBuilder::loaded, 2400);
		return new TestSingleplayerContext(context, context.computeOnClient(Minecraft::getSingleplayerServer));
	}

	private static boolean loaded(Minecraft mc) {
		var screen = Compat.screen(mc);
		//#if MC < 1.21.9
		//$ if (screen instanceof net.minecraft.client.gui.screens.ReceivingLevelScreen) return false;
		//#endif
		return mc.level != null && mc.player != null && !(screen instanceof LevelLoadingScreen);
	}

	/** A dedicated server beside the game: not on Forge. */
	public Dedicated createServer(Properties properties) {
		throw new Unsupported("a dedicated server");
	}

	/** What this library cannot do: the test ends there, and does not count as failed. */
	public static final class Unsupported extends RuntimeException {
		Unsupported(String what) {
			super(what);
		}
	}

	public interface Dedicated extends AutoCloseable {
		Connection connect();

		void runCommand(String command);

		<E extends Throwable> void runOnServer(org.apache.commons.lang3.function.FailableConsumer<net.minecraft.server.MinecraftServer, E> what) throws E;

		@Override
		void close();
	}

	public interface Connection extends AutoCloseable {
		net.fabricmc.fabric.api.client.gametest.v1.context.TestClientWorldContext getClientWorld();

		void waitForChunksRender();

		@Override
		void close();
	}
}

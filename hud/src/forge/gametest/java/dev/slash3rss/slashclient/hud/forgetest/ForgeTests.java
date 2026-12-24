package dev.slash3rss.slashclient.hud.forgetest;

import dev.slash3rss.slashclient.hud.Compat;
import dev.slash3rss.slashclient.hud.forge.ClientTickEvents;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.TestInput;
import net.fabricmc.fabric.api.client.gametest.v1.Turns;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;
import net.fabricmc.fabric.api.client.gametest.v1.world.TestWorldBuilder;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraftforge.fml.common.Mod;
import org.spongepowered.asm.mixin.MixinEnvironment;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** Runs the mod's tests on Forge, one after another; the game closes with 1 when any failed. */
@Mod("slashclient_hud_test")
public final class ForgeTests {
	private static Thread thread;

	public ForgeTests() {
		ClientTickEvents.END_CLIENT_TICK.register(mc -> {
			if (thread == null) {
				// the game is up: its first screen, nothing loading over it
				if (Compat.screen(mc) == null) return;
				//#if MC >= 26.2
				if (mc.gui.overlay() != null) return;
				//#else
				//$ if (mc.getOverlay() != null) return;
				//#endif
				thread = new Thread(ForgeTests::run, "SlashClient tests");
				thread.setDaemon(true);
				thread.start();
			}
			Turns.tickEnd();
		});
	}

	private static void run() {
		ClientGameTestContext context = new ClientGameTestContext();
		List<String> failed = new ArrayList<>();
		// every mixin put in now, also in the classes no test happens to load
		try {
			context.runOnClient(mc -> MixinEnvironment.getCurrentEnvironment().audit());
			System.out.println("SlashClient mixins: all in place");
		} catch (Throwable e) {
			report("mixins", e, failed);
		}
		try {
			Path options = FabricLoader.getInstance().getGameDir().resolve("options.txt");
			context.runOnClient(mc -> mc.options.save());
			byte[] before = Files.readAllBytes(options);
			for (var test : FabricLoader.getInstance().getEntrypointContainers("fabric-client-gametest", FabricClientGameTest.class)) {
				String name = test.getEntrypoint().getClass().getSimpleName();
				try {
					test.getEntrypoint().runTest(context);
				} catch (TestWorldBuilder.Unsupported e) {
					System.out.println("SlashClient test " + name + ": ended early, Forge's tests have no " + e.getMessage());
				} catch (Throwable e) {
					report(name, e, failed);
					context.takeScreenshot("failed-" + name);
				}
				// the next one starts from the title screen, with the options and the keys as they were
				TestInput.releaseAll(context);
				TestSingleplayerContext.leave(context);
				Files.write(options, before);
				context.runOnClient(mc -> {
					mc.options.load();
					if (!(Compat.screen(mc) instanceof TitleScreen)) mc.setScreenAndShow(new TitleScreen());
				});
				context.waitTick();
			}
		} catch (Throwable e) {
			report("the tests themselves", e, failed);
		}
		if (failed.isEmpty()) System.out.println("SlashClient tests: all passed");
		// gametest.sh knows this line from Fabric's library
		else System.out.println("Client gametests failed with an exception: " + failed);
		System.out.flush();
		Turns.end();
		// no waiting for the game's own way out: a hung thread would keep the run open
		Thread bye = new Thread(() -> Runtime.getRuntime().halt(failed.isEmpty() ? 0 : 1));
		Runtime.getRuntime().addShutdownHook(bye);
		System.exit(failed.isEmpty() ? 0 : 1);
	}

	private static void report(String name, Throwable e, List<String> failed) {
		failed.add(name);
		System.out.println("Test " + name + " failed");
		e.printStackTrace(System.out);
	}
}

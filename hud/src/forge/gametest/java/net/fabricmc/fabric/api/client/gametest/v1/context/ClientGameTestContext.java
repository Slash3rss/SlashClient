package net.fabricmc.fabric.api.client.gametest.v1.context;

import dev.slash3rss.slashclient.hud.Compat;
import net.fabricmc.fabric.api.client.gametest.v1.TestInput;
import net.fabricmc.fabric.api.client.gametest.v1.Turns;
import net.fabricmc.fabric.api.client.gametest.v1.world.TestWorldBuilder;
import net.minecraft.util.Util;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import org.apache.commons.lang3.function.FailableConsumer;
import org.apache.commons.lang3.function.FailableFunction;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.function.Predicate;
import java.util.function.Supplier;

/** What a test does to the game. */
public final class ClientGameTestContext {
	private static int pictures;

	private final TestInput input = new TestInput(this);

	public void waitTick() {
		Turns.tick();
	}

	public void waitTicks(int ticks) {
		for (int i = 0; i < ticks; i++) Turns.tick();
	}

	public int waitFor(Predicate<Minecraft> what) {
		return waitFor(what, 200);
	}

	public int waitFor(Predicate<Minecraft> what, int timeout) {
		for (int i = 0; i < timeout; i++) {
			if (computeOnClient(what::test)) return i;
			waitTick();
		}
		if (!computeOnClient(what::test)) throw new AssertionError("Timed out waiting for predicate");
		return timeout;
	}

	public int waitForScreen(Class<? extends Screen> type) {
		return waitFor(mc -> type == null ? Compat.screen(mc) == null : type.isInstance(Compat.screen(mc)));
	}

	public void setScreen(Supplier<? extends Screen> screen) {
		runOnClient(mc -> mc.setScreenAndShow(screen.get()));
	}

	public void clickScreenButton(String key) {
		runOnClient(mc -> {
			String text = Component.translatable(key).getString();
			Screen screen = Compat.screen(mc);
			for (var child : screen == null ? java.util.List.<net.minecraft.client.gui.components.events.GuiEventListener>of() : screen.children()) {
				if (!(child instanceof Button button) || !button.getMessage().getString().equals(text)) continue;
				//#if MC >= 1.21.9
				button.onPress(new net.minecraft.client.input.KeyEvent(257, 0, 0));
				//#else
				//$ button.onPress();
				//#endif
				return;
			}
			throw new AssertionError("Could not find button '" + key + "' in screen '" + screen + "'");
		});
	}

	public <E extends Throwable> void runOnClient(FailableConsumer<Minecraft, E> what) throws E {
		computeOnClient(mc -> {
			what.accept(mc);
			return null;
		});
	}

	public <T, E extends Throwable> T computeOnClient(FailableFunction<Minecraft, T, E> what) throws E {
		Object[] out = new Object[1];
		Turns.inGame(() -> {
			try {
				out[0] = what.apply(Minecraft.getInstance());
			} catch (Throwable e) {
				throw Turns.<RuntimeException>sneaky(e);
			}
		});
		@SuppressWarnings("unchecked")
		T result = (T) out[0];
		return result;
	}

	public TestInput getInput() {
		return input;
	}

	public TestWorldBuilder worldBuilder() {
		return new TestWorldBuilder(this);
	}

	/** A frame drawn now, as things stand, kept in the game folder's screenshots. */
	public Path takeScreenshot(String name) {
		Path file = Minecraft.getInstance().gameDirectory.toPath().resolve("screenshots").resolve("%04d_%s.png".formatted(pictures++, name));
		boolean[] done = new boolean[1];
		runOnClient(mc -> {
			//#if MC >= 26.2
			mc.gameRenderer.update(net.minecraft.client.DeltaTracker.ONE);
			//#elif MC >= 26.1
			//$ mc.gameRenderer.update(net.minecraft.client.DeltaTracker.ONE, true);
			//#endif
			//#if MC >= 26.1
			mc.gameRenderer.extract(net.minecraft.client.DeltaTracker.ONE, true);
			//#endif
			//#if MC >= 26.3
			mc.gameRenderer.render();
			//#elif MC >= 1.21
			//$ mc.gameRenderer.render(net.minecraft.client.DeltaTracker.ONE, true);
			//#else
			//$ mc.gameRenderer.render(1f, Util.getNanos(), true);
			//#endif
			java.util.function.Consumer<com.mojang.blaze3d.platform.NativeImage> save = image -> {
				try (image) {
					Files.createDirectories(file.getParent());
					image.writeToFile(file);
				} catch (IOException e) {
					throw new java.io.UncheckedIOException(e);
				} finally {
					done[0] = true;
				}
			};
			//#if MC >= 1.21.6
			Screenshot.takeScreenshot(dev.slash3rss.slashclient.hud.Compat.mainTarget(mc), 1, save);
			//#elif MC >= 1.21.5
			//$ Screenshot.takeScreenshot(dev.slash3rss.slashclient.hud.Compat.mainTarget(mc), save);
			//#elif MC >= 1.21.2
			//$ save.accept(Screenshot.takeScreenshot(dev.slash3rss.slashclient.hud.Compat.mainTarget(mc)));
			//#else
			//$ Screenshot.takeScreenshot(dev.slash3rss.slashclient.hud.Compat.mainTarget(mc), 1, save);
			//#endif
		});
		for (int i = 0; i < 100 && !done[0]; i++) waitTick();
		if (!done[0]) throw new AssertionError("No picture: " + name);
		return file;
	}
}

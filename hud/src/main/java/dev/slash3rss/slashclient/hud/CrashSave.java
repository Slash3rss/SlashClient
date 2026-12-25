package dev.slash3rss.slashclient.hud;

import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents;
import net.minecraft.client.Minecraft;

/**
 * When the game crashes it ends at once, without the closing that mods save their settings on:
 * whatever the player changed in other mods since was lost. On the way out after a crash the game's
 * own options are saved and the closing is announced to every mod as on a normal close, with a
 * few seconds' limit so a crashed game never hangs on it.
 */
public final class CrashSave {
	private CrashSave() {}

	private static volatile boolean stopped;
	/** The game's own thread, for the saves when the game is stopped from outside. */
	private static volatile Thread game;

	public static void register() {
		// not here: NeoForge and Forge load mods on a thread of their own
		ClientLifecycleEvents.CLIENT_STARTED.register(mc -> game = Thread.currentThread());
		ClientLifecycleEvents.CLIENT_STOPPING.register(mc -> stopped = true);
		Runtime.getRuntime().addShutdownHook(new Thread(CrashSave::onExit, "SlashClient crash save"));
	}

	private static void onExit() {
		Minecraft mc = Minecraft.getInstance();
		if (stopped || mc == null) return;
		stopped = true;
		// done once, by whichever thread gets to it first
		AtomicBoolean claimed = new AtomicBoolean();
		Runnable work = () -> {
			if (!claimed.compareAndSet(false, true)) return;
			try {
				mc.options.save();
			} catch (Throwable e) {
				SlashHud.LOG.warn("SlashClient: saving the options after a crash: {}", e.toString());
			}
			try {
				if (SlashHud.config != null) SlashHud.config.save();
			} catch (Throwable e) {
				SlashHud.LOG.warn("SlashClient: saving our settings after a crash: {}", e.toString());
			}
			try {
				ClientLifecycleEvents.CLIENT_STOPPING.invoker().onClientStopping(mc);
			} catch (Throwable e) {
				SlashHud.LOG.warn("SlashClient: mods' closing after a crash: {}", e.toString());
			}
		};
		// stopped from outside while the game still runs (the launcher's Stop on macOS and Linux): the saves
		// and the mods' closing go to the game's own thread, as on a normal close, not alongside its frames
		Thread g = game;
		if (g != null && g.isAlive() && !exiting(g)) {
			try {
				mc.submit(work).get(3, TimeUnit.SECONDS);
			} catch (Exception e) {
				// the game is stuck: done here below
			}
		}
		Thread save = new Thread(work, "SlashClient crash save worker");
		save.setDaemon(true);
		save.start();
		try {
			save.join(5000);
		} catch (InterruptedException ignored) {
		}
		SlashHud.LOG.info("SlashClient: settings saved after a crash{}", save.isAlive() ? " (not all within 5 s)" : "");
	}

	/** Whether the thread is the one ending the game (a crash): it waits for this hook and runs nothing more. */
	private static boolean exiting(Thread t) {
		for (StackTraceElement f : t.getStackTrace()) if ("java.lang.Shutdown".equals(f.getClassName())) return true;
		return false;
	}
}

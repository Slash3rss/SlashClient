package net.fabricmc.fabric.api.client.gametest.v1;

import net.minecraft.client.Minecraft;
import net.minecraft.server.MinecraftServer;

/** The game and the test's thread taking turns: one of them always waits for the other. */
public final class Turns {
	private Turns() {}

	private static final Object LOCK = new Object();
	private static boolean test;
	private static boolean over;
	private static Runnable task;
	private static boolean running;
	private static volatile int ticks;
	private static int served;

	/** The game, at the end of each tick: the test's turn, until it asks for another tick. */
	public static void tickEnd() {
		// a task of the test may itself make the game tick (closing a world)
		if (running) return;
		ticks++;
		synchronized (LOCK) {
			if (over) return;
			test = true;
			LOCK.notifyAll();
			while (test && !over) {
				if (task == null) {
					sleep();
					continue;
				}
				running = true;
				try {
					task.run();
				} finally {
					running = false;
					task = null;
					LOCK.notifyAll();
				}
			}
		}
	}

	/** The world, at the end of its tick: waits for the player's game's next one, but never holds up what the test or the game wants of it. */
	public static void serverTicked(MinecraftServer server) {
		Minecraft mc = Minecraft.getInstance();
		for (int i = 0; i < 200 && ticks == served && !over; i++) {
			if (mc.level == null || mc.isPaused() || !server.isRunning() || server.getPendingTasksCount() > 0) break;
			try {
				Thread.sleep(5);
			} catch (InterruptedException e) {
				break;
			}
		}
		served = ticks;
	}

	/** The tests are done: the game goes on by itself. */
	public static void end() {
		synchronized (LOCK) {
			over = true;
			LOCK.notifyAll();
		}
	}

	public static void tick() {
		Minecraft mc = Minecraft.getInstance();
		MinecraftServer server = mc.isPaused() ? null : mc.getSingleplayerServer();
		int before = server == null ? 0 : server.getTickCount();
		synchronized (LOCK) {
			test = false;
			LOCK.notifyAll();
			while (!test) sleep();
		}
		// the world keeps up with the player's game, as in Fabric's tests (a busy computer would leave it behind)
		for (int i = 0; server != null && i < 100 && server.isRunning() && server.getTickCount() == before; i++) {
			try {
				Thread.sleep(5);
			} catch (InterruptedException e) {
				throw new IllegalStateException(e);
			}
		}
	}

	/** Runs it in the game's thread while the game stands. */
	public static void inGame(Runnable what) {
		Throwable[] failed = new Throwable[1];
		synchronized (LOCK) {
			while (!test) sleep();
			task = () -> {
				try {
					what.run();
				} catch (Throwable e) {
					failed[0] = e;
				}
			};
			LOCK.notifyAll();
			while (task != null) sleep();
		}
		if (failed[0] != null) throw Turns.<RuntimeException>sneaky(failed[0]);
	}

	private static void sleep() {
		try {
			LOCK.wait();
		} catch (InterruptedException e) {
			throw new IllegalStateException(e);
		}
	}

	@SuppressWarnings("unchecked")
	public static <E extends Throwable> E sneaky(Throwable e) throws E {
		throw (E) e;
	}
}

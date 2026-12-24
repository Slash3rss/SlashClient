package net.fabricmc.fabric.api.client.gametest.v1.context;

import net.fabricmc.fabric.api.client.gametest.v1.Turns;
import net.minecraft.server.MinecraftServer;
import org.apache.commons.lang3.function.FailableConsumer;
import org.apache.commons.lang3.function.FailableFunction;

import java.util.concurrent.CompletionException;

/** The world's side of the game. */
public final class TestServerContext {
	private final MinecraftServer server;

	public TestServerContext(MinecraftServer server) {
		this.server = server;
	}

	public void runCommand(String command) {
		runOnServer(s -> s.getCommands().performPrefixedCommand(s.createCommandSourceStack(), OldItems.command(command)));
	}

	public <E extends Throwable> void runOnServer(FailableConsumer<MinecraftServer, E> what) throws E {
		computeOnServer(s -> {
			what.accept(s);
			return null;
		});
	}

	public <T, E extends Throwable> T computeOnServer(FailableFunction<MinecraftServer, T, E> what) throws E {
		try {
			return server.submit(() -> {
				try {
					return what.apply(server);
				} catch (Throwable e) {
					throw Turns.<RuntimeException>sneaky(e);
				}
			}).join();
		} catch (CompletionException e) {
			throw Turns.<RuntimeException>sneaky(e.getCause());
		}
	}
}

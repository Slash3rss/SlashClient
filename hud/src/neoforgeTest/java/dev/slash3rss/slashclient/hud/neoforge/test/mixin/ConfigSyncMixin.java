package dev.slash3rss.slashclient.hud.neoforge.test.mixin;

import net.fabricmc.fabric.impl.client.gametest.threading.ThreadingImpl;
import net.neoforged.neoforge.network.ConfigSync;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** The settings of a test's own server are this game's already: taking them over again would replace the server's. */
@Mixin(ConfigSync.class)
public abstract class ConfigSyncMixin {
	@Inject(method = "receiveSyncedConfig", at = @At("HEAD"), cancellable = true)
	private static void slashclient$same(byte[] contents, String file, CallbackInfo ci) {
		if (ThreadingImpl.isServerRunning) ci.cancel();
	}
}

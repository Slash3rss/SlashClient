package dev.slash3rss.slashclient.hud.neoforge.test.mixin;

import com.llamalad7.mixinextras.injector.v2.WrapWithCondition;
import net.fabricmc.fabric.impl.client.gametest.threading.ThreadingImpl;
import net.neoforged.fml.config.ConfigTracker;
import net.neoforged.fml.config.ModConfig;
import net.neoforged.neoforge.client.ClientNeoForgeMod;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;

/** Leaving a test's own server does not take NeoForge's settings from that server, which still runs in the same game. */
@Mixin(ClientNeoForgeMod.class)
public abstract class ServerConfigsMixin {
	@WrapWithCondition(method = "*", at = @At(value = "INVOKE", target = "Lnet/neoforged/fml/config/ConfigTracker;unloadConfigs(Lnet/neoforged/fml/config/ModConfig$Type;)V"))
	private static boolean slashclient$keep(ConfigTracker tracker, ModConfig.Type type) {
		return !ThreadingImpl.isServerRunning;
	}
}

package dev.slash3rss.slashclient.hud.forgetest.mixin;

import net.fabricmc.fabric.api.client.gametest.v1.Turns;
import net.minecraft.server.MinecraftServer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** The world does not run ahead of the player's game. */
@Mixin(value = MinecraftServer.class, remap = false)
abstract class TestServerMixin {
	@Inject(method = {"tickServer", "m_5705_"}, at = @At("TAIL"))
	private void slashclient$wait(CallbackInfo ci) {
		Turns.serverTicked((MinecraftServer) (Object) this);
	}
}

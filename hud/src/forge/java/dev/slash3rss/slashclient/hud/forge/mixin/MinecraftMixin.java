package dev.slash3rss.slashclient.hud.forge.mixin;

import dev.slash3rss.slashclient.hud.forge.ClientLifecycleEvents;
import dev.slash3rss.slashclient.hud.forge.ClientTickEvents;
import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** The game's start, end and ticks: the same in every version, unlike Forge's events for them. */
@Mixin(Minecraft.class)
abstract class MinecraftMixin {
	@Inject(method = "run", at = @At("HEAD"))
	private void slashclient$started(CallbackInfo ci) {
		ClientLifecycleEvents.CLIENT_STARTED.invoker().onClientStarted((Minecraft) (Object) this);
	}

	//#if MC >= 26.2
	@Inject(method = "exitWorldAndClose", at = @At("HEAD"))
	//#else
	//$ @Inject(method = "destroy", at = @At("HEAD"))
	//#endif
	private void slashclient$stopping(CallbackInfo ci) {
		ClientLifecycleEvents.CLIENT_STOPPING.invoker().onClientStopping((Minecraft) (Object) this);
	}

	@Inject(method = "tick", at = @At("HEAD"))
	private void slashclient$tickStart(CallbackInfo ci) {
		ClientTickEvents.START_CLIENT_TICK.invoker().onTick((Minecraft) (Object) this);
	}

	@Inject(method = "tick", at = @At("RETURN"))
	private void slashclient$tickEnd(CallbackInfo ci) {
		ClientTickEvents.END_CLIENT_TICK.invoker().onTick((Minecraft) (Object) this);
	}
}

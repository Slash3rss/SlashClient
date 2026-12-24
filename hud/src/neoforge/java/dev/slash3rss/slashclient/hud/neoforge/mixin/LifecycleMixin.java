package dev.slash3rss.slashclient.hud.neoforge.mixin;

import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.21.5
//$ import dev.slash3rss.slashclient.hud.neoforge.ClientLifecycleEvents;
//$ import org.spongepowered.asm.mixin.injection.At;
//$ import org.spongepowered.asm.mixin.injection.Inject;
//$ import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
//#endif

/** The game being ready and closing: NeoForge has events for it only from 1.21.5 on, where this mixin is empty. */
@Mixin(Minecraft.class)
public abstract class LifecycleMixin {
	//#if MC < 1.21.5
	//$ @Inject(method = "run", at = @At("HEAD"))
	//$ private void slashclient$started(CallbackInfo ci) {
	//$ 	ClientLifecycleEvents.CLIENT_STARTED.invoker().onClientStarted((Minecraft) (Object) this);
	//$ }
	//$
	//$ @Inject(method = "destroy", at = @At("HEAD"))
	//$ private void slashclient$stopping(CallbackInfo ci) {
	//$ 	ClientLifecycleEvents.CLIENT_STOPPING.invoker().onClientStopping((Minecraft) (Object) this);
	//$ }
	//#endif
}

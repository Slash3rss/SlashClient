package dev.slash3rss.slashclient.hud.neoforge.test.mixin;

import com.llamalad7.mixinextras.injector.v2.WrapWithCondition;
import net.minecraft.server.Main;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;

/** A test's own server starts inside the game, where the mods are already loaded. */
@Mixin(Main.class)
public abstract class ServerMainMixin {
	//#if MC >= 1.21.9
	@WrapWithCondition(method = "main", at = @At(value = "INVOKE", target = "Lnet/neoforged/neoforge/server/loading/ServerModLoader;load(Z)V"))
	private static boolean slashclient$alreadyLoaded(boolean gameTest) {
		return false;
	}
	//#else
	//$ @WrapWithCondition(method = "main", at = @At(value = "INVOKE", target = "Lnet/neoforged/neoforge/server/loading/ServerModLoader;load()V"))
	//$ private static boolean slashclient$alreadyLoaded() {
	//$ 	return false;
	//$ }
	//#endif
}

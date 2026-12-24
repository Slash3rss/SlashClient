package dev.slash3rss.slashclient.hud.forgetest.mixin;

import com.mojang.blaze3d.platform.InputConstants;
import net.fabricmc.fabric.api.client.gametest.v1.TestInput;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** The keyboard and the mouse are the test's: the real ones are not asked, and the real pointer stays where it is. */
@Mixin(value = InputConstants.class, remap = false)
abstract class TestKeysMixin {
	// both names: the game's, and the one it runs with on Forge up to 1.20.4
	@Inject(method = {"isKeyDown", "m_84830_"}, at = @At("HEAD"), cancellable = true)
	//#if MC >= 26.3
	private static void slashclient$held(int key, CallbackInfoReturnable<Boolean> cir) {
	//#elif MC >= 1.21.9
	//$ private static void slashclient$held(com.mojang.blaze3d.platform.Window window, int key, CallbackInfoReturnable<Boolean> cir) {
	//#else
	//$ private static void slashclient$held(long window, int key, CallbackInfoReturnable<Boolean> cir) {
	//#endif
		cir.setReturnValue(TestInput.isDown(key));
	}

	@Inject(method = {"grabOrReleaseMouse", "m_84833_", "grabMouse", "releaseMouse"}, at = @At("HEAD"), cancellable = true)
	private static void slashclient$pointer(CallbackInfo ci) {
		ci.cancel();
	}
}

package dev.slash3rss.slashclient.hud.mixin;

import dev.slash3rss.slashclient.hud.camera.Freelook;
import net.minecraft.client.Camera;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

/** Freelook: the camera takes its own angles instead of the player's. */
@Mixin(Camera.class)
abstract class FreelookCameraMixin {
	// NeoForge from 1.21 on turns the camera through a method of its own, with the roll
	//#if MC >= 1.21 && NEOFORGE
	//$ @ModifyVariable(method = "setRotation(FFF)V", at = @At("HEAD"), argsOnly = true, ordinal = 0)
	//#else
	@ModifyVariable(method = "setRotation", at = @At("HEAD"), argsOnly = true, ordinal = 0)
	//#endif
	private float slashclient$yaw(float yaw) {
		return Freelook.yaw(yaw);
	}

	//#if MC >= 1.21 && NEOFORGE
	//$ @ModifyVariable(method = "setRotation(FFF)V", at = @At("HEAD"), argsOnly = true, ordinal = 1)
	//#else
	@ModifyVariable(method = "setRotation", at = @At("HEAD"), argsOnly = true, ordinal = 1)
	//#endif
	private float slashclient$pitch(float pitch) {
		return Freelook.pitch(pitch);
	}
}

package dev.slash3rss.slashclient.hud.forge.mixin;

import net.minecraft.client.renderer.LevelRenderer;
import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.20.5
//$ import com.mojang.blaze3d.vertex.PoseStack;
//$ import dev.slash3rss.slashclient.hud.forge.WorldRenderEvents;
//$ import net.minecraft.client.renderer.RenderBuffers;
//$ import org.spongepowered.asm.mixin.Final;
//$ import org.spongepowered.asm.mixin.Shadow;
//$ import org.spongepowered.asm.mixin.injection.At;
//$ import org.spongepowered.asm.mixin.injection.Inject;
//$ import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
//$ import com.llamalad7.mixinextras.sugar.Local;
//#endif

/** The moments of the frame when Fabric lets mods draw in the world (WorldRenderEvents). */
@Mixin(LevelRenderer.class)
abstract class LevelRendererMixin {
	//#if MC < 1.20.5
	//$ @Shadow
	//$ @Final
	//$ private RenderBuffers renderBuffers;
	//$
	//$ @Inject(method = "renderLevel", at = @At(value = "CONSTANT", args = "stringValue=blockentities", ordinal = 0))
	//$ private void slashclient$afterEntities(CallbackInfo ci, @Local(argsOnly = true) PoseStack pose) {
	//$ 	WorldRenderEvents.AFTER_ENTITIES.invoker().draw(new WorldRenderEvents.Context(pose, renderBuffers.bufferSource()));
	//$ }
	//$
	//$ @Inject(method = "renderLevel", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/renderer/debug/DebugRenderer;render(Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/renderer/MultiBufferSource$BufferSource;DDD)V", ordinal = 0))
	//$ private void slashclient$beforeDebug(CallbackInfo ci, @Local(argsOnly = true) PoseStack pose) {
	//$ 	WorldRenderEvents.BEFORE_DEBUG_RENDER.invoker().draw(new WorldRenderEvents.Context(pose, renderBuffers.bufferSource()));
	//$ }
	//#endif
}

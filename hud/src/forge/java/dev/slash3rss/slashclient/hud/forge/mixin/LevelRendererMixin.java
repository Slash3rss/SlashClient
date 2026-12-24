package dev.slash3rss.slashclient.hud.forge.mixin;

import com.llamalad7.mixinextras.sugar.Local;
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.renderer.LevelRenderer;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
//#if MC >= 26.1
import dev.slash3rss.slashclient.hud.forge.LevelRenderEvents;
import net.minecraft.client.renderer.SubmitNodeStorage;
//#else
//$ import dev.slash3rss.slashclient.hud.forge.WorldRenderEvents;
//$ import net.minecraft.client.renderer.RenderBuffers;
//#endif

/**
 * The moments of the frame when Fabric lets mods draw in the world. From 1.21.2 to 26.1 the game draws the world in
 * a lambda of addMainPass, whose number is not the same in every version.
 */
@Mixin(LevelRenderer.class)
abstract class LevelRendererMixin {
	//#if MC >= 26.1
	@Shadow
	@Final
	private SubmitNodeStorage submitNodeStorage;

	//#if MC >= 26.2
	@Inject(method = "submitFeatures", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/renderer/LevelRenderer;finalizeGizmoCollection()V"))
	//#else
	//$ @Inject(method = "/^lambda\\$addMainPass\\$\\d+$/", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/renderer/feature/FeatureRenderDispatcher;renderSolidFeatures()V"))
	//#endif
	private void slashclient$submits(CallbackInfo ci, @Local(ordinal = 0) PoseStack pose) {
		LevelRenderEvents.COLLECT_SUBMITS.invoker().collectSubmits(new LevelRenderEvents.Context(pose, submitNodeStorage));
	}
	//#else
	//$ @Shadow
	//$ @Final
	//$ private RenderBuffers renderBuffers;
	//$
	//#if MC >= 1.21.9
	//$ // the entities and the block entities are both drawn by now, so what waits for either fits here
	//$ @Inject(method = "/^lambda\\$addMainPass\\$\\d+$/", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/renderer/OutlineBufferSource;endOutlineBatch()V", shift = At.Shift.AFTER))
	//$ private void slashclient$afterEntities(CallbackInfo ci, @Local(ordinal = 0) PoseStack pose) {
	//$ 	var context = new WorldRenderEvents.Context(pose, renderBuffers.bufferSource());
	//$ 	WorldRenderEvents.AFTER_ENTITIES.invoker().draw(context);
	//$ 	WorldRenderEvents.BEFORE_DEBUG_RENDER.invoker().draw(context);
	//$ }
	//#else
	//#if MC >= 1.21.2
	//$ @Inject(method = "/^lambda\\$addMainPass\\$\\d+$/", at = @At(value = "CONSTANT", args = "stringValue=blockentities", ordinal = 0))
	//$ private void slashclient$afterEntities(CallbackInfo ci, @Local(ordinal = 0) PoseStack pose) {
	//#elif MC >= 1.20.5
	//$ @Inject(method = "renderLevel", at = @At(value = "CONSTANT", args = "stringValue=blockentities", ordinal = 0))
	//$ private void slashclient$afterEntities(CallbackInfo ci, @Local(ordinal = 0) PoseStack pose) {
	//#else
	//$ @Inject(method = "renderLevel", at = @At(value = "CONSTANT", args = "stringValue=blockentities", ordinal = 0))
	//$ private void slashclient$afterEntities(CallbackInfo ci, @Local(argsOnly = true) PoseStack pose) {
	//#endif
	//$ 	WorldRenderEvents.AFTER_ENTITIES.invoker().draw(new WorldRenderEvents.Context(pose, renderBuffers.bufferSource()));
	//$ }
	//$
	//#if MC >= 1.21.2
	//$ @Inject(method = "/^lambda\\$addMainPass\\$\\d+$/", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/renderer/debug/DebugRenderer;render(Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/renderer/culling/Frustum;Lnet/minecraft/client/renderer/MultiBufferSource$BufferSource;DDD)V", ordinal = 0))
	//$ private void slashclient$beforeDebug(CallbackInfo ci, @Local(ordinal = 0) PoseStack pose) {
	//#elif MC >= 1.20.5
	//$ @Inject(method = "renderLevel", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/renderer/debug/DebugRenderer;render(Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/renderer/MultiBufferSource$BufferSource;DDD)V", ordinal = 0))
	//$ private void slashclient$beforeDebug(CallbackInfo ci, @Local(ordinal = 0) PoseStack pose) {
	//#else
	//$ @Inject(method = "renderLevel", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/renderer/debug/DebugRenderer;render(Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/renderer/MultiBufferSource$BufferSource;DDD)V", ordinal = 0))
	//$ private void slashclient$beforeDebug(CallbackInfo ci, @Local(argsOnly = true) PoseStack pose) {
	//#endif
	//$ 	WorldRenderEvents.BEFORE_DEBUG_RENDER.invoker().draw(new WorldRenderEvents.Context(pose, renderBuffers.bufferSource()));
	//$ }
	//#endif
	//#endif
}

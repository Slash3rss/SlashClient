package dev.slash3rss.slashclient.hud.forge;

//#if MC < 26.1
//$ import com.mojang.blaze3d.vertex.PoseStack;
//$ import net.minecraft.client.renderer.MultiBufferSource;
//$
//$ /** Drawing in the world (called from mixin.LevelRendererMixin at the same moments as Fabric's events). */
//$ public final class WorldRenderEvents {
//$ 	private WorldRenderEvents() {}
//$
//$ 	public static final Event<Draw> AFTER_ENTITIES = new Event<>(all -> context -> all.forEach(l -> l.draw(context)));
//$ 	public static final Event<Draw> BEFORE_DEBUG_RENDER = new Event<>(all -> context -> all.forEach(l -> l.draw(context)));
//$
//$ 	public interface Draw {
//$ 		void draw(Context context);
//$ 	}
//$
//#if MC >= 1.21.9
//$ 	public record Context(PoseStack matrices, MultiBufferSource consumers) {}
//#else
//$ 	public record Context(PoseStack matrixStack, MultiBufferSource consumers) {}
//#endif
//$ }
//#endif

package dev.slash3rss.slashclient.hud.neoforge;

import com.mojang.blaze3d.vertex.PoseStack;
//#if MC >= 26.1
import net.minecraft.client.renderer.SubmitNodeCollector;
//#else
//$ import net.minecraft.client.renderer.MultiBufferSource;
//#endif

public final class LevelRenderEvents {
	private LevelRenderEvents() {}

	//#if MC >= 26.1
	public static final Event<CollectSubmits> COLLECT_SUBMITS = new Event<>(all -> context -> all.forEach(l -> l.collectSubmits(context)));

	public interface CollectSubmits {
		void collectSubmits(Context context);
	}

	public record Context(PoseStack poseStack, SubmitNodeCollector submitNodeCollector) {}
	//#else
	//$ public static final Event<Draw> AFTER_ENTITIES = new Event<>(all -> context -> all.forEach(l -> l.draw(context)));
	//$ public static final Event<Draw> BEFORE_DEBUG_RENDER = new Event<>(all -> context -> all.forEach(l -> l.draw(context)));
	//$
	//$ public interface Draw {
	//$ 	void draw(Context context);
	//$ }
	//$
	//#if MC >= 1.21.9
	//$ public record Context(PoseStack matrices, MultiBufferSource consumers) {}
	//#else
	//$ public record Context(PoseStack matrixStack, MultiBufferSource consumers) {}
	//#endif
	//#endif
}

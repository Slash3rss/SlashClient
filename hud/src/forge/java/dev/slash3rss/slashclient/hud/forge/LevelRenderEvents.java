package dev.slash3rss.slashclient.hud.forge;

//#if MC >= 26.1
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.renderer.SubmitNodeCollector;

/** Drawing in the world (called from mixin.LevelRendererMixin at the same moment as Fabric's event). */
public final class LevelRenderEvents {
	private LevelRenderEvents() {}

	public static final Event<CollectSubmits> COLLECT_SUBMITS = new Event<>(all -> context -> all.forEach(l -> l.collectSubmits(context)));

	public interface CollectSubmits {
		void collectSubmits(Context context);
	}

	public record Context(PoseStack poseStack, SubmitNodeCollector submitNodeCollector) {}
}
//#endif

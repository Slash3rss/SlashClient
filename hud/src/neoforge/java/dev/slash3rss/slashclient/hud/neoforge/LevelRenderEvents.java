package dev.slash3rss.slashclient.hud.neoforge;

import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.renderer.SubmitNodeCollector;

public final class LevelRenderEvents {
	private LevelRenderEvents() {}

	public static final Event<CollectSubmits> COLLECT_SUBMITS = new Event<>(all -> context -> all.forEach(l -> l.collectSubmits(context)));

	public interface CollectSubmits {
		void collectSubmits(Context context);
	}

	public record Context(PoseStack poseStack, SubmitNodeCollector submitNodeCollector) {}
}

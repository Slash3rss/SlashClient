package dev.slash3rss.slashclient.hud.forge;

//#if MC >= 1.21.6
import net.minecraft.client.gui.render.pip.PictureInPictureRenderer;
//#if MC < 26.2
//$ import net.minecraft.client.renderer.MultiBufferSource;
//#endif
import net.minecraftforge.client.event.RegisterPictureInPictureRendererEvent;

import java.util.ArrayList;
import java.util.List;

public final class PictureInPictureRendererRegistry {
	private PictureInPictureRendererRegistry() {}

	private static final List<Factory> FACTORIES = new ArrayList<>();

	public static void register(Factory factory) {
		FACTORIES.add(factory);
	}

	static void register(RegisterPictureInPictureRendererEvent e) {
		//#if MC >= 26.2
		for (Factory f : FACTORIES) e.register(f.createRenderer(null));
		//#else
		//$ for (Factory f : FACTORIES) e.register(f.createRenderer(new Context(e.getBufferSource(), e.getBufferSource())));
		//#endif
	}

	public interface Factory {
		PictureInPictureRenderer<?> createRenderer(Context context);
	}

	//#if MC >= 26.2
	/** Fabric's context, which SlashClient does not use from 26.2 on: always null here. */
	public record Context() {}
	//#else
	//$ /** The same buffers under the names Fabric gives them in turn. */
	//$ public record Context(MultiBufferSource.BufferSource bufferSource, MultiBufferSource.BufferSource vertexConsumers) {}
	//#endif
}
//#endif

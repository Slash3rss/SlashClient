package dev.slash3rss.slashclient.hud.neoforge;

//#if MC >= 1.21.6
import net.minecraft.client.gui.render.pip.PictureInPictureRenderer;
//#if MC < 26.2
//$ import net.minecraft.client.renderer.MultiBufferSource;
//#endif
//#if MC >= 26.1
import net.minecraft.client.renderer.state.gui.pip.PictureInPictureRenderState;
//#else
//$ import net.minecraft.client.gui.render.state.pip.PictureInPictureRenderState;
//#endif
import net.neoforged.neoforge.client.event.RegisterPictureInPictureRenderersEvent;

import java.util.ArrayList;
import java.util.List;

public final class PictureInPictureRendererRegistry {
	private PictureInPictureRendererRegistry() {}

	private static final List<Factory> FACTORIES = new ArrayList<>();

	public static void register(Factory factory) {
		FACTORIES.add(factory);
	}

	static void register(RegisterPictureInPictureRenderersEvent e) {
		for (Factory f : FACTORIES) add(e, f);
	}

	@SuppressWarnings("unchecked")
	private static <T extends PictureInPictureRenderState> void add(RegisterPictureInPictureRenderersEvent e, Factory factory) {
		// NeoForge wants to know what it draws before the first one is made
		var one = (PictureInPictureRenderer<T>) factory.createRenderer(new Context(null));
		//#if MC >= 26.2
		e.register(one.getRenderStateClass(), () -> (PictureInPictureRenderer<T>) factory.createRenderer(new Context(null)));
		//#else
		//$ e.register(one.getRenderStateClass(), buffers -> (PictureInPictureRenderer<T>) factory.createRenderer(new Context(buffers)));
		//#endif
	}

	public interface Factory {
		PictureInPictureRenderer<?> createRenderer(Context context);
	}

	//#if MC >= 26.2
	/** Fabric's context, which SlashClient does not use from 26.2 on. */
	public record Context(Object nothing) {}
	//#elif MC >= 26.1
	//$ public record Context(MultiBufferSource.BufferSource bufferSource) {}
	//#else
	//$ public record Context(MultiBufferSource.BufferSource vertexConsumers) {}
	//#endif
}
//#endif

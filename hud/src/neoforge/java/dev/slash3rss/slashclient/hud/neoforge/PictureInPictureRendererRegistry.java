package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.gui.render.pip.PictureInPictureRenderer;
import net.minecraft.client.renderer.state.gui.pip.PictureInPictureRenderState;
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
		var one = (PictureInPictureRenderer<T>) factory.createRenderer(null);
		e.register(one.getRenderStateClass(), () -> (PictureInPictureRenderer<T>) factory.createRenderer(null));
	}

	public interface Factory {
		/** @param context Fabric's context, which SlashClient does not use from 26.2 on: always null here */
		PictureInPictureRenderer<?> createRenderer(Object context);
	}
}

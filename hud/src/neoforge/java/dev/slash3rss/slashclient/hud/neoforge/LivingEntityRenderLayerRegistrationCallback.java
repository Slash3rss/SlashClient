package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.client.renderer.entity.layers.RenderLayer;
import net.minecraft.world.entity.EntityType;

public interface LivingEntityRenderLayerRegistrationCallback {
	Event<LivingEntityRenderLayerRegistrationCallback> EVENT = new Event<>(all -> (type, renderer, helper, context) -> all.forEach(l -> l.registerLayers(type, renderer, helper, context)));

	void registerLayers(EntityType<?> type, LivingEntityRenderer<?, ?, ?> renderer, Helper helper, EntityRendererProvider.Context context);

	interface Helper {
		void register(RenderLayer<?, ?> layer);
	}
}

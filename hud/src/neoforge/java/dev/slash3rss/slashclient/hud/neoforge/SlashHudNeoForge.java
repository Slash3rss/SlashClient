package dev.slash3rss.slashclient.hud.neoforge;

import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.EntityType;
//#if MC >= 26.2
import net.minecraft.world.entity.EntityTypes;
//#endif
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.EventPriority;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent;
//#if MC >= 1.20.5
import net.neoforged.neoforge.client.event.ClientTickEvent;
//#else
//$ import net.neoforged.neoforge.event.TickEvent;
//#endif
import net.neoforged.neoforge.client.event.EntityRenderersEvent;
//#if MC >= 1.21.2
import net.neoforged.neoforge.client.event.RegisterGuiLayersEvent;
//#endif
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;
//#if MC >= 1.21.6
import net.neoforged.neoforge.client.event.RegisterPictureInPictureRenderersEvent;
//#endif
import net.neoforged.neoforge.client.event.ScreenEvent;
//#if MC >= 26.1
import net.neoforged.neoforge.client.event.SubmitCustomGeometryEvent;
//#else
//$ import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
//#endif
//#if MC >= 1.21.5
import net.neoforged.neoforge.client.event.lifecycle.ClientStartedEvent;
import net.neoforged.neoforge.client.event.lifecycle.ClientStoppingEvent;
//#endif
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.entity.player.AttackEntityEvent;
import net.neoforged.neoforge.event.entity.player.ItemTooltipEvent;

/** Starts SlashClient on NeoForge and passes NeoForge's events on to the shared code's listeners. */
//#if MC >= 1.20.5
@Mod(value = SlashHudNeoForge.ID, dist = Dist.CLIENT)
//#else
//$ @Mod(SlashHudNeoForge.ID)
//#endif
public final class SlashHudNeoForge {
	/** NeoForge allows no "-" in a mod's id; the textures and texts stay under Fabric's "slashclient-hud". */
	public static final String ID = "slashclient_hud";

	public SlashHudNeoForge(IEventBus modBus) {
		//#if MC < 1.20.5
		//$ // the mod cannot say there that it is for the player's game only: on a server it does nothing
		//$ if (net.neoforged.fml.loading.FMLEnvironment.dist != Dist.CLIENT) return;
		//#endif
		new SlashHud().onInitializeClient();

		modBus.addListener(RegisterKeyMappingsEvent.class, KeyMappingHelper::register);
		//#if MC >= 1.21.2
		// last, so the layers of other mods are already there
		modBus.addListener(EventPriority.LOWEST, RegisterGuiLayersEvent.class, HudElementRegistry::register);
		//#endif
		//#if MC < 1.21.4
		//$ modBus.addListener(net.neoforged.neoforge.client.event.ModelEvent.RegisterAdditional.class, ModelLoadingPlugin::models);
		//#endif
		//#if MC >= 1.21.6
		modBus.addListener(RegisterPictureInPictureRenderersEvent.class, PictureInPictureRendererRegistry::register);
		//#endif
		modBus.addListener(EntityRenderersEvent.AddLayers.class, SlashHudNeoForge::layers);

		var game = NeoForge.EVENT_BUS;
		//#if MC >= 1.21.5
		game.addListener(ClientStartedEvent.class, e -> ClientLifecycleEvents.CLIENT_STARTED.invoker().onClientStarted(Minecraft.getInstance()));
		game.addListener(ClientStoppingEvent.class, e -> ClientLifecycleEvents.CLIENT_STOPPING.invoker().onClientStopping(Minecraft.getInstance()));
		//#endif
		//#if MC >= 1.20.5
		game.addListener(ClientTickEvent.Pre.class, e -> ClientTickEvents.START_CLIENT_TICK.invoker().onTick(Minecraft.getInstance()));
		game.addListener(ClientTickEvent.Post.class, e -> ClientTickEvents.END_CLIENT_TICK.invoker().onTick(Minecraft.getInstance()));
		//#else
		//$ game.addListener(TickEvent.ClientTickEvent.class, e ->
		//$ 	(e.phase == TickEvent.Phase.START ? ClientTickEvents.START_CLIENT_TICK : ClientTickEvents.END_CLIENT_TICK).invoker().onTick(Minecraft.getInstance()));
		//#endif
		game.addListener(ClientPlayerNetworkEvent.LoggingIn.class, e -> ClientPlayConnectionEvents.JOIN.invoker().onPlayReady(e.getPlayer().connection, null, Minecraft.getInstance()));
		game.addListener(ClientPlayerNetworkEvent.LoggingOut.class, e -> {
			// also comes when the game only clears its state, with nobody in a world
			if (e.getPlayer() != null) ClientPlayConnectionEvents.DISCONNECT.invoker().onPlayDisconnect(e.getPlayer().connection, Minecraft.getInstance());
		});
		//#if MC >= 26.1
		game.addListener(SubmitCustomGeometryEvent.class, e ->
			LevelRenderEvents.COLLECT_SUBMITS.invoker().collectSubmits(new LevelRenderEvents.Context(e.getPoseStack(), e.getSubmitNodeCollector())));
		//#elif MC >= 1.21.9
		//$ // the block entities are already drawn here too
		//$ game.addListener(RenderLevelStageEvent.AfterEntities.class, e -> {
		//$ 	var context = new LevelRenderEvents.Context(e.getPoseStack(), Minecraft.getInstance().renderBuffers().bufferSource());
		//$ 	LevelRenderEvents.AFTER_ENTITIES.invoker().draw(context);
		//$ 	LevelRenderEvents.BEFORE_DEBUG_RENDER.invoker().draw(context);
		//$ });
		//#elif MC >= 1.21.6
		//$ game.addListener(RenderLevelStageEvent.AfterEntities.class, e ->
		//$ 	LevelRenderEvents.AFTER_ENTITIES.invoker().draw(new LevelRenderEvents.Context(e.getPoseStack(), Minecraft.getInstance().renderBuffers().bufferSource())));
		//$ game.addListener(RenderLevelStageEvent.AfterBlockEntities.class, e ->
		//$ 	LevelRenderEvents.BEFORE_DEBUG_RENDER.invoker().draw(new LevelRenderEvents.Context(e.getPoseStack(), Minecraft.getInstance().renderBuffers().bufferSource())));
		//#else
		//$ game.addListener(RenderLevelStageEvent.class, e -> {
		//$ 	var context = new LevelRenderEvents.Context(e.getPoseStack(), Minecraft.getInstance().renderBuffers().bufferSource());
		//$ 	if (e.getStage() == RenderLevelStageEvent.Stage.AFTER_ENTITIES) LevelRenderEvents.AFTER_ENTITIES.invoker().draw(context);
		//$ 	else if (e.getStage() == RenderLevelStageEvent.Stage.AFTER_BLOCK_ENTITIES) LevelRenderEvents.BEFORE_DEBUG_RENDER.invoker().draw(context);
		//$ });
		//#endif
		//#if MC >= 1.20.5
		game.addListener(ItemTooltipEvent.class, e -> ItemTooltipCallback.EVENT.invoker().getTooltip(e.getItemStack(), e.getContext(), e.getFlags(), e.getToolTip()));
		//#else
		//$ game.addListener(ItemTooltipEvent.class, e -> ItemTooltipCallback.EVENT.invoker().getTooltip(e.getItemStack(), e.getFlags(), e.getToolTip()));
		//#endif
		game.addListener(AttackEntityEvent.class, e ->
			AttackEntityCallback.EVENT.invoker().interact(e.getEntity(), e.getEntity().level(), InteractionHand.MAIN_HAND, e.getTarget(), null));
		screens(game);
	}

	private static void screens(IEventBus game) {
		game.addListener(ScreenEvent.Init.Pre.class, e -> {
			Screen s = e.getScreen();
			ScreenEvents.reset(s);
			ScreenEvents.BEFORE_INIT.invoker().onInit(Minecraft.getInstance(), s, s.width, s.height);
		});
		game.addListener(ScreenEvent.Init.Post.class, e -> {
			Screen s = e.getScreen();
			ScreenEvents.AFTER_INIT.invoker().onInit(Minecraft.getInstance(), s, s.width, s.height);
		});
		game.addListener(ScreenEvent.Closing.class, e -> ScreenEvents.of(e.getScreen()).remove.invoker().onRemove(e.getScreen()));
		//#if MC >= 26.4
		game.addListener(ScreenEvent.Render.Pre.class, e -> ScreenEvents.of(e.getScreen()).beforeExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics()));
		game.addListener(ScreenEvent.Render.Post.class, e -> ScreenEvents.of(e.getScreen()).afterExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics()));
		//#else
		//$ game.addListener(ScreenEvent.Render.Pre.class, e ->
		//$ 	ScreenEvents.of(e.getScreen()).beforeExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics(), e.getMouseX(), e.getMouseY(), e.getPartialTick()));
		//$ game.addListener(ScreenEvent.Render.Post.class, e ->
		//$ 	ScreenEvents.of(e.getScreen()).afterExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics(), e.getMouseX(), e.getMouseY(), e.getPartialTick()));
		//#endif
		//#if MC >= 1.21.9
		game.addListener(ScreenEvent.KeyPressed.Pre.class, e -> {
			if (!ScreenEvents.of(e.getScreen()).allowKeyPress.invoker().allowKeyPress(e.getScreen(), e.getKeyEvent())) e.setCanceled(true);
		});
		game.addListener(ScreenEvent.MouseButtonPressed.Pre.class, e -> {
			var events = ScreenEvents.of(e.getScreen());
			if (!events.allowClick.invoker().allow(e.getScreen(), e.getMouseButtonEvent())) e.setCanceled(true);
			else events.beforeClick.invoker().before(e.getScreen(), e.getMouseButtonEvent());
		});
		game.addListener(ScreenEvent.MouseButtonReleased.Pre.class, e -> {
			var events = ScreenEvents.of(e.getScreen());
			if (!events.allowRelease.invoker().allow(e.getScreen(), e.getMouseButtonEvent())) e.setCanceled(true);
			else events.beforeRelease.invoker().before(e.getScreen(), e.getMouseButtonEvent());
		});
		//#else
		//$ game.addListener(ScreenEvent.KeyPressed.Pre.class, e -> {
		//$ 	if (!ScreenEvents.of(e.getScreen()).allowKeyPress.invoker().allowKeyPress(e.getScreen(), e.getKeyCode(), e.getScanCode(), e.getModifiers())) e.setCanceled(true);
		//$ });
		//$ game.addListener(ScreenEvent.MouseButtonPressed.Pre.class, e -> {
		//$ 	var events = ScreenEvents.of(e.getScreen());
		//$ 	if (!events.allowClick.invoker().allow(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getButton())) e.setCanceled(true);
		//$ 	else events.beforeClick.invoker().before(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getButton());
		//$ });
		//$ game.addListener(ScreenEvent.MouseButtonReleased.Pre.class, e -> {
		//$ 	var events = ScreenEvents.of(e.getScreen());
		//$ 	if (!events.allowRelease.invoker().allow(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getButton())) e.setCanceled(true);
		//$ 	else events.beforeRelease.invoker().before(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getButton());
		//$ });
		//#endif
		game.addListener(ScreenEvent.MouseScrolled.Pre.class, e -> {
			if (!ScreenEvents.of(e.getScreen()).allowScroll.invoker().allowScroll(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getScrollDeltaX(), e.getScrollDeltaY())) e.setCanceled(true);
		});
	}

	/** The players' models (and the mannequins', which wear players' skins). */
	private static void layers(EntityRenderersEvent.AddLayers e) {
		for (var skin : e.getSkins()) {
			//#if MC >= 26.2
			layers(EntityTypes.PLAYER, e.getPlayerRenderer(skin), e);
			layers(EntityTypes.MANNEQUIN, e.getMannequinRenderer(skin), e);
			//#elif MC >= 1.21.9
			//$ layers(EntityType.PLAYER, e.getPlayerRenderer(skin), e);
			//$ layers(EntityType.MANNEQUIN, e.getMannequinRenderer(skin), e);
			//#else
			//$ layers(EntityType.PLAYER, e.getSkin(skin), e);
			//#endif
		}
	}

	@SuppressWarnings({"unchecked", "rawtypes"})
	private static void layers(EntityType<?> type, LivingEntityRenderer renderer, EntityRenderersEvent.AddLayers e) {
		if (renderer == null) return;
		LivingEntityRenderLayerRegistrationCallback.EVENT.invoker().registerLayers(type, renderer, layer -> renderer.addLayer(layer), e.getContext());
	}
}

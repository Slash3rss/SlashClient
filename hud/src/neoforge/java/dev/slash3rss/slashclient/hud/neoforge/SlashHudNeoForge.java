package dev.slash3rss.slashclient.hud.neoforge;

import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.EntityTypes;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.EventPriority;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.event.EntityRenderersEvent;
import net.neoforged.neoforge.client.event.RegisterGuiLayersEvent;
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;
import net.neoforged.neoforge.client.event.RegisterPictureInPictureRenderersEvent;
import net.neoforged.neoforge.client.event.ScreenEvent;
import net.neoforged.neoforge.client.event.SubmitCustomGeometryEvent;
import net.neoforged.neoforge.client.event.lifecycle.ClientStartedEvent;
import net.neoforged.neoforge.client.event.lifecycle.ClientStoppingEvent;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.entity.player.AttackEntityEvent;
import net.neoforged.neoforge.event.entity.player.ItemTooltipEvent;

/** Starts SlashClient on NeoForge and passes NeoForge's events on to the shared code's listeners. */
@Mod(value = SlashHudNeoForge.ID, dist = Dist.CLIENT)
public final class SlashHudNeoForge {
	/** NeoForge allows no "-" in a mod's id; the textures and texts stay under Fabric's "slashclient-hud". */
	public static final String ID = "slashclient_hud";

	public SlashHudNeoForge(IEventBus modBus) {
		new SlashHud().onInitializeClient();

		modBus.addListener(RegisterKeyMappingsEvent.class, KeyMappingHelper::register);
		// last, so the layers of other mods are already there
		modBus.addListener(EventPriority.LOWEST, RegisterGuiLayersEvent.class, HudElementRegistry::register);
		modBus.addListener(RegisterPictureInPictureRenderersEvent.class, PictureInPictureRendererRegistry::register);
		modBus.addListener(EntityRenderersEvent.AddLayers.class, SlashHudNeoForge::layers);

		var game = NeoForge.EVENT_BUS;
		game.addListener(ClientStartedEvent.class, e -> ClientLifecycleEvents.CLIENT_STARTED.invoker().onClientStarted(Minecraft.getInstance()));
		game.addListener(ClientStoppingEvent.class, e -> ClientLifecycleEvents.CLIENT_STOPPING.invoker().onClientStopping(Minecraft.getInstance()));
		game.addListener(ClientTickEvent.Pre.class, e -> ClientTickEvents.START_CLIENT_TICK.invoker().onTick(Minecraft.getInstance()));
		game.addListener(ClientTickEvent.Post.class, e -> ClientTickEvents.END_CLIENT_TICK.invoker().onTick(Minecraft.getInstance()));
		game.addListener(ClientPlayerNetworkEvent.LoggingIn.class, e -> ClientPlayConnectionEvents.JOIN.invoker().onPlayReady(e.getPlayer().connection, null, Minecraft.getInstance()));
		game.addListener(ClientPlayerNetworkEvent.LoggingOut.class, e -> {
			// also comes when the game only clears its state, with nobody in a world
			if (e.getPlayer() != null) ClientPlayConnectionEvents.DISCONNECT.invoker().onPlayDisconnect(e.getPlayer().connection, Minecraft.getInstance());
		});
		game.addListener(SubmitCustomGeometryEvent.class, e ->
			LevelRenderEvents.COLLECT_SUBMITS.invoker().collectSubmits(new LevelRenderEvents.Context(e.getPoseStack(), e.getSubmitNodeCollector())));
		game.addListener(ItemTooltipEvent.class, e -> ItemTooltipCallback.EVENT.invoker().getTooltip(e.getItemStack(), e.getContext(), e.getFlags(), e.getToolTip()));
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
		game.addListener(ScreenEvent.Render.Pre.class, e ->
			ScreenEvents.of(e.getScreen()).beforeExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics(), e.getMouseX(), e.getMouseY(), e.getPartialTick()));
		game.addListener(ScreenEvent.Render.Post.class, e ->
			ScreenEvents.of(e.getScreen()).afterExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics(), e.getMouseX(), e.getMouseY(), e.getPartialTick()));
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
		game.addListener(ScreenEvent.MouseScrolled.Pre.class, e -> {
			if (!ScreenEvents.of(e.getScreen()).allowScroll.invoker().allowScroll(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getScrollDeltaX(), e.getScrollDeltaY())) e.setCanceled(true);
		});
	}

	/** The players' models (and the mannequins', which wear players' skins). */
	private static void layers(EntityRenderersEvent.AddLayers e) {
		for (var skin : e.getSkins()) {
			layers(EntityTypes.PLAYER, e.getPlayerRenderer(skin), e);
			layers(EntityTypes.MANNEQUIN, e.getMannequinRenderer(skin), e);
		}
	}

	@SuppressWarnings({"unchecked", "rawtypes"})
	private static void layers(EntityType<?> type, LivingEntityRenderer renderer, EntityRenderersEvent.AddLayers e) {
		if (renderer == null) return;
		LivingEntityRenderLayerRegistrationCallback.EVENT.invoker().registerLayers(type, renderer, layer -> renderer.addLayer(layer), e.getContext());
	}
}

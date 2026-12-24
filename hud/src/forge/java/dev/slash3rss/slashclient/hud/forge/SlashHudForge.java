package dev.slash3rss.slashclient.hud.forge;

import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.input.MouseButtonInfo;
import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.EntityType;
//#if MC >= 26.2
import net.minecraft.world.entity.EntityTypes;
//#endif
import net.minecraftforge.client.event.ClientPlayerNetworkEvent;
import net.minecraftforge.client.event.EntityRenderersEvent;
//#if MC < 1.21.4
//$ import net.minecraftforge.client.event.ModelEvent;
//#endif
import net.minecraftforge.client.event.RegisterKeyMappingsEvent;
//#if MC >= 1.21.6
import net.minecraftforge.client.event.RegisterPictureInPictureRendererEvent;
//#endif
import net.minecraftforge.client.event.ScreenEvent;
//#if MC < 1.21.6
//$ import net.minecraftforge.common.MinecraftForge;
//#endif
import net.minecraftforge.event.entity.player.AttackEntityEvent;
import net.minecraftforge.event.entity.player.ItemTooltipEvent;
//#if MC >= 1.21.6
import net.minecraftforge.eventbus.api.bus.BusGroup;
import net.minecraftforge.eventbus.api.bus.CancellableEventBus;
import net.minecraftforge.eventbus.api.bus.EventBus;
//#else
//$ import net.minecraftforge.eventbus.api.EventPriority;
//$ import net.minecraftforge.eventbus.api.IEventBus;
//#endif
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.javafmlmod.FMLJavaModLoadingContext;

import java.util.function.Consumer;
import java.util.function.Predicate;

/** Starts SlashClient on Forge and passes Forge's events on to the shared code's listeners. */
@Mod(SlashHudForge.ID)
public final class SlashHudForge {
	/** Forge allows no "-" in a mod's id; the textures and texts stay under Fabric's "slashclient-hud". */
	public static final String ID = "slashclient_hud";

	//#if MC >= 1.21.6
	private static BusGroup mods;
	//#else
	//$ private static IEventBus mods;
	//#endif

	//#if MC >= 26.4
	public SlashHudForge(FMLJavaModLoadingContext context) {
		mods = context.getModBusGroup();
	//#else
	//$ public SlashHudForge() {
	//#endif
		//#if MC >= 1.21.6 && MC < 26.4
		//$ mods = FMLJavaModLoadingContext.get().getModBusGroup();
		//#endif
		//#if MC < 1.21.6
		//$ mods = FMLJavaModLoadingContext.get().getModEventBus();
		//#endif
		new SlashHud().onInitializeClient();

		onLoading(RegisterKeyMappingsEvent.class, KeyMappingHelper::register);
		//#if MC < 1.21.4
		//$ onLoading(ModelEvent.RegisterAdditional.class, ModelLoadingPlugin::register);
		//#endif
		//#if MC >= 1.21.6
		on(RegisterPictureInPictureRendererEvent.class, PictureInPictureRendererRegistry::register);
		//#endif
		onLoading(EntityRenderersEvent.AddLayers.class, SlashHudForge::layers);

		on(ClientPlayerNetworkEvent.LoggingIn.class, e -> ClientPlayConnectionEvents.JOIN.invoker().onPlayReady(e.getPlayer().connection, null, Minecraft.getInstance()));
		on(ClientPlayerNetworkEvent.LoggingOut.class, e -> {
			// also comes when the game only clears its state, with nobody in a world
			if (e.getPlayer() != null) ClientPlayConnectionEvents.DISCONNECT.invoker().onPlayDisconnect(e.getPlayer().connection, Minecraft.getInstance());
		});
		//#if MC >= 1.20.5
		// the shared code asks nothing of the context, which Forge does not have in every version
		on(ItemTooltipEvent.class, e -> ItemTooltipCallback.EVENT.invoker().getTooltip(e.getItemStack(), null, e.getFlags(), e.getToolTip()));
		//#else
		//$ on(ItemTooltipEvent.class, e -> ItemTooltipCallback.EVENT.invoker().getTooltip(e.getItemStack(), e.getFlags(), e.getToolTip()));
		//#endif
		on(AttackEntityEvent.class, e -> AttackEntityCallback.EVENT.invoker().interact(e.getEntity(), e.getEntity().level(), InteractionHand.MAIN_HAND, e.getTarget(), null));
		screens();
	}

	//#if MC >= 1.21.6
	/** Every event has a bus of its own there; a few of those for loading the game are still asked for by the mod until 1.21.9. */
	private static EventBus<?> bus(Class<?> type) {
		try {
			return (EventBus<?>) type.getField("BUS").get(null);
		} catch (NoSuchFieldException none) {
			try {
				return (EventBus<?>) type.getMethod("getBus", BusGroup.class).invoke(null, mods);
			} catch (ReflectiveOperationException e) {
				throw new IllegalStateException(type.getName(), e);
			}
		} catch (IllegalAccessException e) {
			throw new IllegalStateException(type.getName(), e);
		}
	}

	@SuppressWarnings({"unchecked", "rawtypes"})
	private static <T> void on(Class<T> type, Consumer<T> listener) {
		((EventBus) bus(type)).addListener(listener);
	}

	private static <T> void onLoading(Class<T> type, Consumer<T> listener) {
		on(type, listener);
	}

	/** An event of the player's hand on a window: `allow` says whether the window may still see it. */
	@SuppressWarnings({"unchecked", "rawtypes"})
	private static <T> void allow(Class<T> type, Predicate<T> allow) {
		((CancellableEventBus) bus(type)).addListener((Predicate<T>) e -> !allow.test(e));
	}
	//#else
	//$ private static <T extends net.minecraftforge.eventbus.api.Event> void on(Class<T> type, Consumer<T> listener) {
	//$ 	MinecraftForge.EVENT_BUS.addListener(EventPriority.NORMAL, false, type, listener);
	//$ }
	//$
	//$ private static <T extends net.minecraftforge.eventbus.api.Event> void onLoading(Class<T> type, Consumer<T> listener) {
	//$ 	mods.addListener(EventPriority.NORMAL, false, type, listener);
	//$ }
	//$
	//$ /** An event of the player's hand on a window: `allow` says whether the window may still see it. */
	//$ private static <T extends net.minecraftforge.eventbus.api.Event> void allow(Class<T> type, Predicate<T> allow) {
	//$ 	on(type, e -> {
	//$ 		if (!allow.test(e)) e.setCanceled(true);
	//$ 	});
	//$ }
	//#endif

	private static void screens() {
		on(ScreenEvent.Init.Pre.class, e -> {
			Screen s = e.getScreen();
			ScreenEvents.reset(s);
			ScreenEvents.BEFORE_INIT.invoker().onInit(Minecraft.getInstance(), s, s.width, s.height);
		});
		on(ScreenEvent.Init.Post.class, e -> {
			Screen s = e.getScreen();
			ScreenEvents.AFTER_INIT.invoker().onInit(Minecraft.getInstance(), s, s.width, s.height);
		});
		on(ScreenEvent.Closing.class, e -> ScreenEvents.of(e.getScreen()).remove.invoker().onRemove(e.getScreen()));
		on(ScreenEvent.Render.Pre.class, e ->
			//#if MC >= 26.4
			ScreenEvents.of(e.getScreen()).beforeExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics()));
			//#else
			//$ ScreenEvents.of(e.getScreen()).beforeExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics(), e.getMouseX(), e.getMouseY(), e.getPartialTick()));
			//#endif
		on(ScreenEvent.Render.Post.class, e ->
			//#if MC >= 26.4
			ScreenEvents.of(e.getScreen()).afterExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics()));
			//#else
			//$ ScreenEvents.of(e.getScreen()).afterExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics(), e.getMouseX(), e.getMouseY(), e.getPartialTick()));
			//#endif
		//#if MC >= 1.21.9
		allow(ScreenEvent.KeyPressed.Pre.class, e -> ScreenEvents.of(e.getScreen()).allowKeyPress.invoker().allowKeyPress(e.getScreen(), e.getInfo()));
		allow(ScreenEvent.MouseButtonPressed.Pre.class, e -> {
			var events = ScreenEvents.of(e.getScreen());
			if (!events.allowClick.invoker().allow(e.getScreen(), e.getInfo())) return false;
			events.beforeClick.invoker().before(e.getScreen(), e.getInfo());
			return true;
		});
		allow(ScreenEvent.MouseButtonReleased.Pre.class, e -> {
			var events = ScreenEvents.of(e.getScreen());
			// Forge keeps only the button's number here
			var click = new MouseButtonEvent(e.getMouseX(), e.getMouseY(), new MouseButtonInfo(e.getButton(), 0));
			if (!events.allowRelease.invoker().allow(e.getScreen(), click)) return false;
			events.beforeRelease.invoker().before(e.getScreen(), click);
			return true;
		});
		//#else
		//$ allow(ScreenEvent.KeyPressed.Pre.class, e -> ScreenEvents.of(e.getScreen()).allowKeyPress.invoker().allowKeyPress(e.getScreen(), e.getKeyCode(), e.getScanCode(), e.getModifiers()));
		//$ allow(ScreenEvent.MouseButtonPressed.Pre.class, e -> {
		//$ 	var events = ScreenEvents.of(e.getScreen());
		//$ 	if (!events.allowClick.invoker().allow(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getButton())) return false;
		//$ 	events.beforeClick.invoker().before(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getButton());
		//$ 	return true;
		//$ });
		//$ allow(ScreenEvent.MouseButtonReleased.Pre.class, e -> {
		//$ 	var events = ScreenEvents.of(e.getScreen());
		//$ 	if (!events.allowRelease.invoker().allow(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getButton())) return false;
		//$ 	events.beforeRelease.invoker().before(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getButton());
		//$ 	return true;
		//$ });
		//#endif
		//#if MC >= 1.20.2
		allow(ScreenEvent.MouseScrolled.Pre.class, e -> ScreenEvents.of(e.getScreen()).allowScroll.invoker().allowScroll(e.getScreen(), e.getMouseX(), e.getMouseY(), e.getDeltaX(), e.getDeltaY()));
		//#else
		//$ allow(ScreenEvent.MouseScrolled.Pre.class, e -> ScreenEvents.of(e.getScreen()).allowScroll.invoker().allowScroll(e.getScreen(), e.getMouseX(), e.getMouseY(), 0, e.getScrollDelta()));
		//#endif
	}

	/** The players' models (and the mannequins', which wear players' skins). */
	private static void layers(EntityRenderersEvent.AddLayers e) {
		//#if MC >= 26.2
		for (var skin : e.getModelTypes()) {
			layers(EntityTypes.PLAYER, e.getPlayerRenderer(skin), e);
			layers(EntityTypes.MANNEQUIN, e.getMannequinRenderer(skin), e);
		}
		//#elif MC >= 1.21.9
		//$ for (var skin : e.getModelTypes()) {
		//$ 	layers(EntityType.PLAYER, e.getPlayerRenderer(skin), e);
		//$ 	layers(EntityType.MANNEQUIN, e.getMannequinRenderer(skin), e);
		//$ }
		//#elif MC >= 1.20.5
		//$ for (var skin : e.getSkins()) layers(EntityType.PLAYER, e.getPlayerSkin(skin), e);
		//#else
		//$ // the older name: many modpacks stay on Forge 47.2, which has no getPlayerSkin yet
		//$ for (var skin : e.getSkins()) layers(EntityType.PLAYER, e.getSkin(skin), e);
		//#endif
	}

	@SuppressWarnings({"unchecked", "rawtypes"})
	private static void layers(EntityType<?> type, Object renderer, EntityRenderersEvent.AddLayers e) {
		if (!(renderer instanceof LivingEntityRenderer living)) return;
		LivingEntityRenderLayerRegistrationCallback.EVENT.invoker().registerLayers(type, living, layer -> living.addLayer(layer), e.getContext());
	}
}

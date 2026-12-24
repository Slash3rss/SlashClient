package dev.slash3rss.slashclient.hud.forge;

import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.EntityType;
import net.minecraftforge.client.event.ClientPlayerNetworkEvent;
import net.minecraftforge.client.event.EntityRenderersEvent;
import net.minecraftforge.client.event.ModelEvent;
import net.minecraftforge.client.event.RegisterKeyMappingsEvent;
import net.minecraftforge.client.event.ScreenEvent;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.entity.player.AttackEntityEvent;
import net.minecraftforge.event.entity.player.ItemTooltipEvent;
import net.minecraftforge.eventbus.api.EventPriority;
import net.minecraftforge.eventbus.api.IEventBus;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.javafmlmod.FMLJavaModLoadingContext;

import java.util.function.Consumer;
import java.util.function.Predicate;

/** Starts SlashClient on Forge and passes Forge's events on to the shared code's listeners. */
@Mod(SlashHudForge.ID)
public final class SlashHudForge {
	/** Forge allows no "-" in a mod's id; the textures and texts stay under Fabric's "slashclient-hud". */
	public static final String ID = "slashclient_hud";

	private static IEventBus mods;

	public SlashHudForge() {
		mods = FMLJavaModLoadingContext.get().getModEventBus();
		new SlashHud().onInitializeClient();

		onLoading(RegisterKeyMappingsEvent.class, KeyMappingHelper::register);
		//#if MC < 1.21.4
		//$ onLoading(ModelEvent.RegisterAdditional.class, ModelLoadingPlugin::register);
		//#endif
		onLoading(EntityRenderersEvent.AddLayers.class, SlashHudForge::layers);

		on(ClientPlayerNetworkEvent.LoggingIn.class, e -> ClientPlayConnectionEvents.JOIN.invoker().onPlayReady(e.getPlayer().connection, null, Minecraft.getInstance()));
		on(ClientPlayerNetworkEvent.LoggingOut.class, e -> {
			// also comes when the game only clears its state, with nobody in a world
			if (e.getPlayer() != null) ClientPlayConnectionEvents.DISCONNECT.invoker().onPlayDisconnect(e.getPlayer().connection, Minecraft.getInstance());
		});
		//#if MC >= 1.20.5
		on(ItemTooltipEvent.class, e -> ItemTooltipCallback.EVENT.invoker().getTooltip(e.getItemStack(), e.getContext(), e.getFlags(), e.getToolTip()));
		//#else
		//$ on(ItemTooltipEvent.class, e -> ItemTooltipCallback.EVENT.invoker().getTooltip(e.getItemStack(), e.getFlags(), e.getToolTip()));
		//#endif
		on(AttackEntityEvent.class, e -> AttackEntityCallback.EVENT.invoker().interact(e.getEntity(), e.getEntity().level(), InteractionHand.MAIN_HAND, e.getTarget(), null));
		screens();
	}

	private static <T extends net.minecraftforge.eventbus.api.Event> void on(Class<T> type, Consumer<T> listener) {
		MinecraftForge.EVENT_BUS.addListener(EventPriority.NORMAL, false, type, listener);
	}

	private static <T extends net.minecraftforge.eventbus.api.Event> void onLoading(Class<T> type, Consumer<T> listener) {
		mods.addListener(EventPriority.NORMAL, false, type, listener);
	}

	/** An event of the player's hand on a window: `allow` says whether the window may still see it. */
	private static <T extends net.minecraftforge.eventbus.api.Event> void allow(Class<T> type, Predicate<T> allow) {
		on(type, e -> {
			if (!allow.test(e)) e.setCanceled(true);
		});
	}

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
			ScreenEvents.of(e.getScreen()).beforeExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics(), e.getMouseX(), e.getMouseY(), e.getPartialTick()));
		on(ScreenEvent.Render.Post.class, e ->
			ScreenEvents.of(e.getScreen()).afterExtract.invoker().onExtract(e.getScreen(), e.getGuiGraphics(), e.getMouseX(), e.getMouseY(), e.getPartialTick()));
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
			if (!events.allowRelease.invoker().allow(e.getScreen(), e.getInfo())) return false;
			events.beforeRelease.invoker().before(e.getScreen(), e.getInfo());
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

	/** The players' models. */
	private static void layers(EntityRenderersEvent.AddLayers e) {
		//#if MC >= 1.20.2
		for (var skin : e.getSkins()) layers(EntityType.PLAYER, e.getPlayerSkin(skin), e);
		//#else
		//$ for (String skin : e.getSkins()) layers(EntityType.PLAYER, e.getPlayerSkin(skin), e);
		//#endif
	}

	@SuppressWarnings({"unchecked", "rawtypes"})
	private static void layers(EntityType<?> type, Object renderer, EntityRenderersEvent.AddLayers e) {
		if (!(renderer instanceof LivingEntityRenderer living)) return;
		LivingEntityRenderLayerRegistrationCallback.EVENT.invoker().registerLayers(type, living, layer -> living.addLayer(layer), e.getContext());
	}
}

package dev.slash3rss.slashclient.hud;

import dev.slash3rss.slashclient.hud.assist.Assist;
import dev.slash3rss.slashclient.hud.players.Badges;
import dev.slash3rss.slashclient.hud.camera.CameraDistance;
import dev.slash3rss.slashclient.hud.gamehud.DamageNumbers;
import dev.slash3rss.slashclient.hud.world.DeathInfo;
import dev.slash3rss.slashclient.hud.ui.DialogEnter;
import dev.slash3rss.slashclient.hud.modules.ExtraModules;
import dev.slash3rss.slashclient.hud.gamehud.FoodPreview;
import dev.slash3rss.slashclient.hud.camera.Freelook;
import dev.slash3rss.slashclient.hud.gamehud.GameHud;
import dev.slash3rss.slashclient.hud.gamehud.GameParts;
import dev.slash3rss.slashclient.hud.gamehud.HitMarker;
import dev.slash3rss.slashclient.hud.config.HudConfig;
import dev.slash3rss.slashclient.hud.ui.HudEditScreen;
import dev.slash3rss.slashclient.hud.modules.HudModule;
import dev.slash3rss.slashclient.hud.config.KeyPresets;
import dev.slash3rss.slashclient.hud.modules.Latency;
import dev.slash3rss.slashclient.hud.world.LightOverlay;
import dev.slash3rss.slashclient.hud.modules.Modules;
import dev.slash3rss.slashclient.hud.modules.MoreModules;
import dev.slash3rss.slashclient.hud.modules.NetCounter;
import dev.slash3rss.slashclient.hud.modules.NowPlayingModule;
import dev.slash3rss.slashclient.hud.modules.SessionStats;
import dev.slash3rss.slashclient.hud.modules.StreamChatModule;
import dev.slash3rss.slashclient.hud.players.TabStatus;
import dev.slash3rss.slashclient.hud.world.TntTimer;

import com.mojang.blaze3d.platform.InputConstants;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.fabricmc.fabric.api.client.rendering.v1.hud.VanillaHudElements;
import net.fabricmc.fabric.api.event.player.AttackEntityCallback;
import net.minecraft.world.InteractionResult;
import dev.slash3rss.slashclient.hud.ui.SlashTitleScreen;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.resources.Identifier;
import net.minecraft.world.phys.Vec3;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import dev.slash3rss.slashclient.hud.benchmark.BenchDisplay;
import dev.slash3rss.slashclient.hud.benchmark.Benchmark;
import dev.slash3rss.slashclient.hud.chat.ChatLook;
import dev.slash3rss.slashclient.hud.chat.ChatTabs;
import dev.slash3rss.slashclient.hud.chat.ChatWindows;
import dev.slash3rss.slashclient.hud.cosmetics.CosmeticEffects;
//#if MC >= 1.21.2
import dev.slash3rss.slashclient.hud.cosmetics.CosmeticLayer;
//#endif
import dev.slash3rss.slashclient.hud.cosmetics.Cosmetics;
import dev.slash3rss.slashclient.hud.cosmetics.EmoteLayer;
import dev.slash3rss.slashclient.hud.cosmetics.Emotes;
import dev.slash3rss.slashclient.hud.cosmetics.GearLayer;
import dev.slash3rss.slashclient.hud.cosmetics.HeldSkins;
import dev.slash3rss.slashclient.hud.cosmetics.KillEffects;
import dev.slash3rss.slashclient.hud.cosmetics.LimbWear;
import dev.slash3rss.slashclient.hud.cosmetics.MoveEffects;
import dev.slash3rss.slashclient.hud.cosmetics.PropLayer;
import dev.slash3rss.slashclient.hud.cosmetics.RingEffects;
import dev.slash3rss.slashclient.hud.cosmetics.RingLayer;
import dev.slash3rss.slashclient.hud.cosmetics.SprayRender;
import dev.slash3rss.slashclient.hud.cosmetics.Sprays;
import dev.slash3rss.slashclient.hud.cosmetics.SuitLayer;
import dev.slash3rss.slashclient.hud.inventory.ContainerLayer;
import dev.slash3rss.slashclient.hud.inventory.CraftFit;
import dev.slash3rss.slashclient.hud.inventory.DropGuard;
import dev.slash3rss.slashclient.hud.inventory.InventorySearch;
import dev.slash3rss.slashclient.hud.inventory.InventorySort;
import dev.slash3rss.slashclient.hud.inventory.MouseTweaks;
import dev.slash3rss.slashclient.hud.inventory.ShulkerPreview;
import dev.slash3rss.slashclient.hud.inventory.SlotLock;
import dev.slash3rss.slashclient.hud.map.DeathPoint;
import dev.slash3rss.slashclient.hud.map.Minimap;
import dev.slash3rss.slashclient.hud.map.WaypointKeys;
import dev.slash3rss.slashclient.hud.map.Waypoints;
import dev.slash3rss.slashclient.hud.map.WaypointsScreen;
import dev.slash3rss.slashclient.hud.replay.Clips;
import dev.slash3rss.slashclient.hud.replay.Replay;
import dev.slash3rss.slashclient.hud.replay.Shots;
import dev.slash3rss.slashclient.hud.servers.KeptPacks;
import dev.slash3rss.slashclient.hud.servers.PackForGood;
import dev.slash3rss.slashclient.hud.servers.PartnerIcons;
import dev.slash3rss.slashclient.hud.servers.PartnerServers;
import dev.slash3rss.slashclient.hud.servers.Reconnect;
import dev.slash3rss.slashclient.hud.servers.ServerLayouts;
import dev.slash3rss.slashclient.hud.servers.SessionRenew;
import dev.slash3rss.slashclient.hud.skyup.DungeonMap;
import dev.slash3rss.slashclient.hud.skyup.LootHighlight;
//#if MC >= 26.3
import dev.slash3rss.slashclient.hud.skyup.SkyCase;
import dev.slash3rss.slashclient.hud.skyup.SkyCounters;
import dev.slash3rss.slashclient.hud.skyup.SkyDump;
import dev.slash3rss.slashclient.hud.skyup.SkyFish;
import dev.slash3rss.slashclient.hud.skyup.SkyTasks;
import dev.slash3rss.slashclient.hud.skyup.SkyWardrobe;
import dev.slash3rss.slashclient.hud.skyup.SkyXp;
//#endif

/**
 * SlashClient HUD: FPS, ping, CPS, coordinates, armour, effects, keystrokes and more
 * drawn over the game. Right Shift (changeable in Controls) opens the editor.
 */
public class SlashHud implements ClientModInitializer {
	public static final String ID = "slashclient-hud";
	public static final Logger LOG = LoggerFactory.getLogger(ID);

	public static HudConfig config;

	/**
	 * The launcher's "Tryb dla słabszych komputerów" with its saving part on (-Dslashclient.lowSpec=<preset>):
	 * no other players' cosmetics, no seasonal effects, a still menu background.
	 */
	public static boolean saver() {
		String s = System.getProperty("slashclient.lowSpec");
		return s != null && !s.isEmpty() && !"off".equals(s);
	}
	/** The key that opens friends (O): named in hints, e.g. under a screenshot's preview. */
	public static KeyMapping friendsKey;
	public static final List<HudModule> MODULES = Modules.all();

	public static List<HudModule> modules() {
		return MODULES;
	}
	private static Vec3 lastPos;
	/** SlashClient's own groups of keys (categories in 1.21.9+, names before): the keys window lists them all. */
	public static final java.util.List<Object> keyCategories = new java.util.ArrayList<>();

	/** One of SlashClient's groups in the game's Controls ("SlashClient – Camera" and so on). */
	//#if MC >= 1.21.9
	private static KeyMapping.Category keyCategory(String path) {
		KeyMapping.Category category = KeyMapping.Category.register(Identifier.fromNamespaceAndPath(ID, path));
	//#else
	//$ private static String keyCategory(String path) {
	//$ 	String category = "key.category.slashclient-hud." + path;
	//#endif
		keyCategories.add(category);
		return category;
	}

	//#if MC >= 26.2
	/** The game's Friends Screen key unbound once, only while still on its default (a key the player set stays). */
	public static void unbindVanillaFriends(Minecraft mc) {
		if (config.vanillaFriendsUnbound != null) return;
		KeyMapping key = mc.options.keyFriends;
		if (key.isDefault()) {
			key.setKey(InputConstants.UNKNOWN);
			KeyMapping.resetMapping();
			mc.options.save();
		}
		config.vanillaFriendsUnbound = true;
		config.save();
	}
	//#endif

	/** Fabric API never got its event for drawing in the world on 1.21.9: there these things are not drawn, instead of the game stopping at start. */
	private static void inWorld(Runnable register) {
		try {
			register.run();
		} catch (NoClassDefFoundError e) {
			LOG.warn("Nothing is drawn in the world, Fabric API has no {}", e.getMessage());
		}
	}

	@Override
	public void onInitializeClient() {
		// our texts before the game loads its languages: the first notifications otherwise show their keys
		EarlyLang.install();
		config = HudConfig.load();
		Modules.cfg = config;

		// the game's Controls list SlashClient's keys in a few groups instead of one long list ("main" keeps its id:
		// the general keys stay where they were); a key's binding is saved by its name, so moving it loses nothing
		var category = keyCategory("main");
		var camera = keyCategory("camera");
		var recording = keyCategory("recording");
		var fun = keyCategory("fun");
		var assist = keyCategory("assist");
		var partners = keyCategory("partners");
		KeyMapping edit = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.edit", InputConstants.KEY_RSHIFT, category));

		Extras.zoomKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.zoom", InputConstants.KEY_C, camera));
		// no key by default: G and the like are taken by other mods too often
		Extras.fullbrightKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.fullbright", InputConstants.UNKNOWN.getValue(), fun));
		KeyMapping friends = friendsKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.friends", InputConstants.KEY_O, category));
		dev.slash3rss.slashclient.hud.social.Social.start();
		// Left Alt holds freelook (only once it is switched on in the HUD window); B opens the waypoints
		Freelook.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.freelook", InputConstants.KEY_LALT, camera));
		// the view locked: no key by default (set in SlashClient's keys window)
		dev.slash3rss.slashclient.hud.camera.LookLock.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.lookLock", InputConstants.UNKNOWN.getValue(), camera));
		// the mouse over a remote desktop: no key by default either
		dev.slash3rss.slashclient.hud.camera.VncMouse.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.vncMouse", InputConstants.UNKNOWN.getValue(), camera));
		KeyMapping waypointsKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.waypoints", InputConstants.KEY_B, category));
		Clips.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.clip", InputConstants.KEY_F8, recording));
		// the instant replay: F6 (F7–F9 are taken by SkyUp's dump, clips and the light overlay)
		Replay.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.replay", InputConstants.KEY_F6, recording));
		Cosmetics.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.emote", InputConstants.KEY_N, fun));
		// sprays: no key by default (set in SlashClient's keys window or the game's Controls)
		Sprays.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.spray", InputConstants.UNKNOWN.getValue(), fun));
		inWorld(SprayRender::register);
		// the light level overlay (F9) and the third person camera's distance (V + the wheel in F5)
		LightOverlay.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.lightOverlay", InputConstants.KEY_F9, fun));
		inWorld(LightOverlay::register);
		inWorld(LootHighlight::register);
		CameraDistance.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.cameraDistance", InputConstants.KEY_V, camera));
		// the dungeon map's zoom: = and - (free in the game)
		DungeonMap.zoomInKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.dungeonZoomIn", InputConstants.KEY_EQUALS, partners));
		DungeonMap.zoomOutKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.dungeonZoomOut", InputConstants.KEY_MINUS, partners));
		DungeonMap.fullKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.dungeonMap", InputConstants.KEY_M, partners));
		// H switches its view only where the partner servers' dungeons are (26.3); before, a key takes only one
		// action, and H would steal it from whatever the player set on it
		//#if MC >= 26.3
		DungeonMap.styleKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.dungeonStyle", InputConstants.KEY_H, partners));
		//#else
		//$ DungeonMap.styleKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.dungeonStyle", InputConstants.UNKNOWN.getValue(), partners));
		//#endif
		// minecraft.wiki: the window, and the article about the thing in hand (no keys by default)
		dev.slash3rss.slashclient.hud.wiki.McWiki.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.mcWiki", InputConstants.UNKNOWN.getValue(), category));
		dev.slash3rss.slashclient.hud.wiki.McWiki.lookupKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.mcWikiLookup", InputConstants.UNKNOWN.getValue(), category));
		//#if MC >= 26.3
		// SkyUp's GUIs (the island tasks): F7 on an open one saves what it holds
		SkyDump.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.skyDump", InputConstants.KEY_F7, partners));
		// and on a task in its GUI, J (or the middle button) tracks it
		SkyTasks.trackKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.skyTasksTrack", InputConstants.KEY_J, partners));
		// and the arrows move a tracked one up or down the tracker
		SkyTasks.upKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.skyTasksUp", InputConstants.KEY_UP, partners));
		SkyTasks.downKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.skyTasksDown", InputConstants.KEY_DOWN, partners));
		// SkyUp's wiki: no key by default (set in SlashClient's keys window or the game's Controls)
		dev.slash3rss.slashclient.hud.skyup.SkyWiki.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.skyWiki", InputConstants.UNKNOWN.getValue(), partners));
		//#endif
		ChatTabs.register();
		dev.slash3rss.slashclient.hud.ui.SlashServerScreen.registerSwitchBack();
		Assist.register(assist);
		dev.slash3rss.slashclient.hud.inventory.QuickCraft.register(assist);
		// R over a chest or the inventory sorts it (InventorySort; the window's small button does too)
		InventorySort.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.sort", InputConstants.KEY_R, assist));
		// K locks the hotbar slot in hand (or the one under the mouse in an inventory)
		SlotLock.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.slotLock", InputConstants.KEY_K, assist));
		// the next saved set of keys (KeyPresets): no key by default
		KeyPresets.key = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.slashclient-hud.keyPresetNext", InputConstants.UNKNOWN.getValue(), category));
		// shulker boxes show what is inside in their tooltips
		ShulkerPreview.register();
		//#if MC >= 26.3
		dev.slash3rss.slashclient.hud.skyup.SkyHats.register();
		//#endif
		FoodPreview.register();
		// wings, pets and clothing: a layer more on every player's model (drawn from render states, which 1.21.1 does not have)
		//#if MC >= 1.21.2
		net.fabricmc.fabric.api.client.rendering.v1.LivingEntityRenderLayerRegistrationCallback.EVENT.register((type, renderer, helper, context) -> {
			if (renderer instanceof net.minecraft.client.renderer.entity.player.AvatarRenderer<?> avatar) {
				helper.register(new CosmeticLayer(avatar, context));
				helper.register(new GearLayer(avatar));
				// a ring under the feet
				helper.register(new RingLayer(avatar));
				// a prop pushed in front (Props)
				helper.register(new PropLayer(avatar));
				// an emote's picture in front of the face
				helper.register(new EmoteLayer(avatar));
			}
		});
		//#else
		//$ // there only the clothing, suits, back items, tails, rings and props, drawn straight from the player
		//$ net.fabricmc.fabric.api.client.rendering.v1.LivingEntityFeatureRendererRegistrationCallback.EVENT.register((type, renderer, helper, context) -> {
		//$ 	if (renderer instanceof net.minecraft.client.renderer.entity.player.PlayerRenderer player) {
		//$ 		helper.register(new dev.slash3rss.slashclient.hud.cosmetics.ClothingLayer(player));
		//$ 		helper.register(new SuitLayer(player));
		//$ 		helper.register(new GearLayer(player));
		//$ 		helper.register(new RingLayer(player));
		//$ 		helper.register(new PropLayer(player));
		//$ 		helper.register(new EmoteLayer(player));
		//$ 	}
		//$ });
		//#endif
		// held item skins before item models: their models are loaded with the game's (HeldSkins)
		//#if MC < 1.21.4
		//$ net.fabricmc.fabric.api.client.model.loading.v1.ModelLoadingPlugin.register(ctx -> ctx.addModels(HeldSkins.legacyModels()));
		//#endif
		// the menu figure with everything on it, drawn as one picture with depth
		//#if MC >= 1.21.6
		dev.slash3rss.slashclient.hud.ui.FigureRender.register();
		//#endif
		Badges.load();
		// the session in numbers for the launcher's summary after the game (SessionStats)
		SessionStats.register();
		// the partners (and which are pinned on top of the server list) before the list is first opened
		PartnerServers.refresh();
		// a crash still saves the game's and other mods' settings
		CrashSave.register();
		// a server's kept pack downloaded while the old copy was in use: in its place before the packs load
		KeptPacks.applyWaiting();
		// another server or world: what we knew about its players is gone
		//#if MC >= 26.3
		// SkyUp's task progress counted in the last moments is not lost on leaving the server or closing the game
		net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents.DISCONNECT.register((handler, mc) -> SkyTasks.flush());
		net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents.CLIENT_STOPPING.register(mc -> SkyTasks.flush());
		//#endif
		//#if MC >= 26.2
		// the game's own Friends Screen key is unbound once (only while still on its default): SlashClient's
		// friends window has its own key, and the player would otherwise get two friends windows
		net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents.CLIENT_STARTED.register(SlashHud::unbindVanillaFriends);
		//#endif
		// the map seen kept on disk when the game closes (on leaving a world, by MapStore.tick in the menus)
		net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents.CLIENT_STOPPING.register(mc -> dev.slash3rss.slashclient.hud.map.MapStore.flush());
		net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents.JOIN.register((handler, sender, mc) -> {
			// back on the same server within a minute (a network's lobby to a game): the logos and capes stay
			boolean kept = Badges.joined(dev.slash3rss.slashclient.hud.social.Social.currentServer());
			dev.slash3rss.slashclient.hud.map.MapEntities.forget();
			// the chat filter is not saved: set again, or after a restart "All" shows pulled-out tabs' lines
			ChatTabs.reapply();
			Cosmetics.reset(kept);
			dev.slash3rss.slashclient.hud.social.FriendPositions.joined();
			CosmeticEffects.reset();
			KillEffects.reset();
			MoveEffects.reset();
			Sprays.reset();
			NetCounter.attach(handler.getConnection());
			Reconnect.joined(mc);
			// the narrator left on reads the chat out and stalls the game: said once a run
			NarratorNotice.joined(mc);
			DungeonMap.stop();
			//#if MC >= 26.3
			SkyTasks.joined(mc);
			dev.slash3rss.slashclient.hud.skyup.SkyPlan.joined(mc);
			SkyFish.joined();
			SkyCase.joined();
			//#endif
		});
		// the game's own menu gets a way back to ours
		ScreenEvents.AFTER_INIT.register((mc, screen, w, h) -> {
			// the game's question about a server's pack: "Ustaw na stałe" under it
			PackForGood.attach(mc, screen);
			// servers' windows (a login): Enter in the text field presses the button under it
			DialogEnter.attach(screen);
			// inventories: Shift-drag and the wheel move items (MouseTweaks)
			if (screen instanceof net.minecraft.client.gui.screens.inventory.AbstractContainerScreen<?> container) {
				MouseTweaks.attach(container);
				// shift-crafting only what fits, with room for the grid's leftovers
				CraftFit.attach(container);
				// a search box over the slots, and the locks of hotbar slots
				InventorySearch.attach(mc, container);
				SlotLock.attach(container);
				// sorting with a key or the window's button
				InventorySort.attach(mc, container);
				// the helpers' keys (holding a button, the autoclicker) also over the window
				Assist.attach(mc, container);
				// the wiki's lookup key over an item
				dev.slash3rss.slashclient.hud.wiki.McWiki.attach(mc, container);
				//#if MC >= 26.3
				net.fabricmc.fabric.api.client.screen.v1.ScreenKeyboardEvents.allowKeyPress(screen).register((s, e) -> dev.slash3rss.slashclient.hud.inventory.InventorySearch.typing(container) || !SkyDump.key(container, e) && !SkyTasks.key(container, e)
					&& !dev.slash3rss.slashclient.hud.skyup.SkyShaman.key(container, e));
				net.fabricmc.fabric.api.client.screen.v1.ScreenMouseEvents.allowMouseClick(screen).register((s, e) -> !SkyTasks.click(container, e)
					&& !dev.slash3rss.slashclient.hud.skyup.SkyShaman.click(container, e));
				ContainerLayer.under(container, (g, mx, my) -> {
					SkyTasks.drawOver(container, g);
					dev.slash3rss.slashclient.hud.skyup.SkyShaman.drawOver(container, g);
				});
				//#endif
			}
			// dropped by a server: a way straight back to it
			if (screen instanceof net.minecraft.client.gui.screens.DisconnectedScreen) {
				Reconnect.addButton(mc, screen);
				// refused for an old session: renewed at once, and the screen says to connect again
				SessionRenew.disconnected(mc, screen);
			}
			// the death screen: where it happened, how long the life was, and the place kept as a waypoint
			if (screen instanceof net.minecraft.client.gui.screens.DeathScreen death) DeathInfo.attach(mc, death);
			// the server list: partner servers' pictures, fresh enough
			if (screen instanceof net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen) PartnerServers.refresh();
			// the game's own pause menu gets a way back to ours too
			if (screen instanceof net.minecraft.client.gui.screens.PauseScreen pause && pause.showsPauseMenu()) {
				Screens.getWidgets(screen).add(Button.builder(Component.translatable("slashclient-hud.menu.oursPause"), b -> {
					config.customPause = true;
					config.save();
					mc.setScreenAndShow(new dev.slash3rss.slashclient.hud.ui.SlashPauseScreen());
				}).bounds(4, 4, 110, 20).build());
				return;
			}
			if (!(screen instanceof TitleScreen)) return;
			Screens.getWidgets(screen).add(Button.builder(Component.translatable("slashclient-hud.menu.ours"), b -> {
				config.customMenu = true;
				config.save();
				mc.setScreenAndShow(new SlashTitleScreen());
			}).bounds(4, 4, 110, 20).build());
		});

		//#if MC >= 26.3
		// SkyUp's tasks: blocks the player broke ("Zbierz")
		net.fabricmc.fabric.api.event.client.player.ClientPlayerBlockBreakEvents.AFTER.register((world, player, pos, state) -> SkyCounters.broken(player, pos, state));
		//#endif
		// before the game reads the keys of this tick: the drop key's presses on a valuable item
		ClientTickEvents.START_CLIENT_TICK.register(DropGuard::tick);
		// the exhaustion on a server, counted in the game (the food bar's strip): a block broken costs a little
		//#if MC >= 1.20.5
		net.fabricmc.fabric.api.event.client.player.ClientPlayerBlockBreakEvents.AFTER.register((world, player, pos, state) -> dev.slash3rss.slashclient.hud.gamehud.Exhaustion.broke());
		//#endif
		ClientTickEvents.END_CLIENT_TICK.register(mc -> {
			Compat.followConnection(mc);
			TntTimer.tick(mc);
			dev.slash3rss.slashclient.hud.gamehud.Exhaustion.tick(mc);
			dev.slash3rss.slashclient.hud.gamehud.PotionEnd.tick(mc);
			// a fresh Microsoft token from the launcher before the game's runs out (in the menus)
			SessionRenew.tick(mc);
			// which of two games Discord shows: the one whose window is in use
			dev.slash3rss.slashclient.hud.social.Social.windowTick(mc);
			PartnerIcons.tick(mc);
			DungeonMap.tick(mc);
			dev.slash3rss.slashclient.hud.skyup.DungeonXp.tick(mc);
			dev.slash3rss.slashclient.hud.skyup.DungeonRun.tick(mc);
			dev.slash3rss.slashclient.hud.skyup.LevelEta.tick(mc);
			LootHighlight.tick(mc);
			dev.slash3rss.slashclient.hud.skyup.BossGlow.tick(mc);
			Minimap.tick(mc);
			if (mc.level == null) dev.slash3rss.slashclient.hud.map.MapStore.tick(mc);
			dev.slash3rss.slashclient.hud.map.MapTrail.tick(mc);
			// sorting's clicks also go out between the window's frames; friends see where we are (when we share it)
			InventorySort.pump(mc);
			dev.slash3rss.slashclient.hud.social.FriendPositions.tick(mc);
			// once a minute on a server: the players in sight, for friend suggestions (only SlashClient players are kept)
			dev.slash3rss.slashclient.hud.social.FriendSuggestions.tick(mc);
			BenchDisplay.tick(mc);
			StreamChatModule.tick(mc);
			NowPlayingModule.tick(mc);
			dev.slash3rss.slashclient.hud.wiki.McWiki.tick(mc);
			//#if MC >= 26.3
			SkyTasks.tick(mc);
			SkyCase.tick(mc);
			SkyWardrobe.tick(mc);
			SkyXp.tick(mc);
			dev.slash3rss.slashclient.hud.skyup.SkyBoosts.tick(mc);
			dev.slash3rss.slashclient.hud.skyup.SkyPlan.tick(mc);
			dev.slash3rss.slashclient.hud.skyup.SkyWiki.tick(mc);
			//#endif
			dev.slash3rss.slashclient.hud.social.Social.watchLan(mc);
			// what the server's tab list says ("S3 (Wyspy)"), for friends and Discord
			TabStatus.tick(mc);
			WaypointKeys.tick(mc);
			DamageNumbers.tick(mc);
			Extras.tick(mc);
			Assist.tick(mc);
			dev.slash3rss.slashclient.hud.inventory.QuickCraft.tick(mc);
			Latency.tick(mc);
			Benchmark.tick(mc);
			Cosmetics.tick(mc);
			Emotes.tick(mc);
			CosmeticEffects.tick(mc);
			LimbWear.tick(mc);
			KillEffects.tick(mc);
			HitMarker.tick(mc);
			MoveEffects.tick(mc);
			RingEffects.tick(mc);
			Sprays.tick(mc);
			Clips.tick(mc);
			Replay.tick(mc);
			Badges.tick(mc);
			while (edit.consumeClick()) {
				if (Compat.screen(mc) == null) mc.setScreenAndShow(new HudEditScreen());
			}
			Freelook.tick(mc);
			dev.slash3rss.slashclient.hud.camera.LookLock.tick(mc);
			dev.slash3rss.slashclient.hud.camera.VncMouse.tick(mc);
			DeathPoint.tick(mc);
			DeathInfo.tick(mc);
			LightOverlay.tick(mc);
			CameraDistance.tick(mc);
			SlotLock.keyTick(mc);
			KeyPresets.tick(mc);
			dev.slash3rss.slashclient.hud.ui.Season.refresh();
			while (waypointsKey.consumeClick()) {
				if (Compat.screen(mc) == null && config.waypoints) mc.setScreenAndShow(new WaypointsScreen());
			}
			while (friends.consumeClick()) {
				if (Compat.screen(mc) != null) continue;
				// a friend asks to join the open world: the same key opens the answer
				mc.setScreenAndShow(dev.slash3rss.slashclient.hud.social.LanWorlds.asking().isEmpty() ? new dev.slash3rss.slashclient.hud.social.FriendsScreen(null)
					: new dev.slash3rss.slashclient.hud.social.LanScreen(null));
			}
			MoreModules.Combat.tick(mc);
			ExtraModules.Stats.tick(mc);
			SessionStats.tick(mc);
			if (mc.getConnection() == null) ExtraModules.Stats.disconnected();
			// a new world or server starts a new session
			if (mc.player != null && MoreModules.sessionStart == 0) MoreModules.sessionStart = System.currentTimeMillis();
			if (mc.player != null && MoreModules.gameStart == 0) MoreModules.gameStart = MoreModules.sessionStart;
			if (mc.player == null) MoreModules.sessionStart = 0;
			// speed over the last tick, ignoring height so jumping does not count
			if (mc.player != null) {
				Vec3 pos = mc.player.position();
				speed(lastPos == null ? 0 : Math.hypot(pos.x - lastPos.x, pos.z - lastPos.z) * 20);
				lastPos = pos;
			} else lastPos = null;
		});

		// reach and combo: only the local player's own hits, measured from the eyes to the hitbox
		AttackEntityCallback.EVENT.register((player, level, hand, entity, hit) -> {
			Minecraft mc = Minecraft.getInstance();
			if (level.isClientSide() && player == mc.player) {
				MoreModules.Combat.hit(Math.sqrt(entity.getBoundingBox().distanceToSqr(player.getEyePosition())));
				//#if MC >= 26.3
				SkyCounters.attacked(player, entity);
				//#endif
				// the damage dealt in a dungeon is its XP: learned from it how much a level takes
				dev.slash3rss.slashclient.hud.skyup.DungeonXp.attacked(player, entity);
				ExtraModules.Stats.attack(player, entity);
				SessionStats.attacked(entity);
				KillEffects.attacked(entity);
				HitMarker.attacked(entity);
			}
			return InteractionResult.PASS;
		});

		// with our effect list on, Minecraft's own effect icons would show the same twice
		HudElementRegistry.replaceElement(VanillaHudElements.MOB_EFFECTS, vanilla -> (g, delta) -> {
			if (!config.placement("effects").enabled) vanilla.extractRenderState(g, delta);
		});

		GameHud.register();
		// the chat's size and opacity from the editor, and a layout of its own for each server
		ChatLook.register();
		ServerLayouts.register();

		HudElementRegistry.replaceElement(VanillaHudElements.CROSSHAIR, vanilla -> (g, delta) -> {
			if (!Extras.drawCrosshair(g, Minecraft.getInstance())) vanilla.extractRenderState(g, delta);
			// over the crosshair, ours or the game's
			HitMarker.draw(g, Minecraft.getInstance());
		});

		// under the chat and the tab list, as in other clients: those stay readable over the HUD
		HudElementRegistry.attachElementBefore(VanillaHudElements.CHAT, Identifier.fromNamespaceAndPath(ID, "hud"), (g, delta) -> {
			Minecraft mc = Minecraft.getInstance();
			Benchmark.frame(g, mc);
			if (Compat.debugText(mc) || Compat.screen(mc) instanceof HudEditScreen) return;
			drawAll(g, mc, false);
			Waypoints.draw(g, mc);
			DamageNumbers.draw(g, mc);
			Sprays.drawCooldown(g, mc);
			ChatTabs.drawMentionBadge(g, mc);
			ChatWindows.draw(g, mc);
			Shots.draw(g);
			SlotLock.drawHotbar(g, mc);
			dev.slash3rss.slashclient.hud.gamehud.PotionEnd.draw(g, mc);
			dev.slash3rss.slashclient.hud.social.LanWorlds.draw(g, mc);
			dev.slash3rss.slashclient.hud.skyup.DungeonRun.draw(g, mc);
			//#if MC >= 26.3
			dev.slash3rss.slashclient.hud.skyup.SkyReminder.draw(g, mc);
			//#endif
		});
		// a tool about to break: over the chat, so its lines do not cover it
		HudElementRegistry.attachElementAfter(VanillaHudElements.CHAT, Identifier.fromNamespaceAndPath(ID, "tool_warning"), (g, delta) -> Assist.drawWarning(g));
	}

	private static void speed(double value) {
		// smoothed, so walking does not flicker between numbers
		Modules.speed = Modules.speed * 0.6 + value * 0.4;
	}

	/** Where a module goes on screen: its anchor point plus the offset, kept inside the screen. */
	public static int[] position(HudConfig.Placement p, int w, int h, int screenW, int screenH) {
		int x = Math.round(p.ax * (screenW - w)) + p.dx;
		int y = Math.round(p.ay * (screenH - h)) + p.dy;
		return new int[] { Math.max(0, Math.min(screenW - w, x)), Math.max(0, Math.min(screenH - h, y)) };
	}

	/** On-screen size of a module, with its scale. */
	public static int[] size(HudModule m, Minecraft mc, HudConfig.Placement p) {
		var font = dev.slash3rss.slashclient.hud.ui.ModuleFont.begin(mc);
		try {
			return new int[] { Math.round(m.width(mc) * p.scale()), Math.round(m.height(mc) * p.scale()) };
		} finally {
			dev.slash3rss.slashclient.hud.ui.ModuleFont.end(mc, font);
		}
	}

	public static void drawAll(GuiGraphicsExtractor g, Minecraft mc, boolean preview) {
		drawAll(g, mc, preview, null);
	}

	/** Every module, with {@code top} (the one the editor's mouse is on) drawn last, over the others. */
	public static void drawAll(GuiGraphicsExtractor g, Minecraft mc, boolean preview, HudModule top) {
		Modules.CLICKS.sample(mc);
		for (HudModule m : MODULES) if (m != top) drawOne(g, mc, preview, m);
		if (top != null) drawOne(g, mc, preview, top);
	}

	/** A module's own condition (its settings' "Pokazuj"): where it shows, and whether the chat or another window hides it. */
	public static boolean shownNow(HudConfig.Placement p, Minecraft mc) {
		var screen = Compat.screen(mc);
		boolean chat = screen instanceof net.minecraft.client.gui.screens.ChatScreen;
		if (p.hideInChat && chat || p.hideInScreens && screen != null && !chat) return false;
		boolean single = mc.hasSingleplayerServer();
		return switch (p.showWhen()) {
			case "single" -> single;
			case "multi" -> !single && mc.getConnection() != null;
			case "server" -> {
				var server = mc.getCurrentServer();
				String want = p.showServer == null ? "" : p.showServer.trim().toLowerCase(java.util.Locale.ROOT);
				yield !single && server != null && !want.isEmpty() && server.ip.toLowerCase(java.util.Locale.ROOT).contains(want);
			}
			default -> true;
		};
	}

	/** On the screen now, outside the editor: switched on, with something to show, and its own condition met. */
	private static boolean drawnNow(HudModule m, HudConfig.Placement p, Minecraft mc) {
		return p.enabled && m.visible(mc) && (dev.slash3rss.slashclient.hud.ui.Catalog.skyup(m.id()) || shownNow(p, mc));
	}

	/** A module that can be folded to its name: one with a box (not a picture, the keystrokes or the game's own parts). */
	public static boolean foldable(HudModule m) {
		return !m.bare() && !(m instanceof Modules.Keystrokes) && !(m instanceof GameParts.Part);
	}

	/** A folded module's height, and its one line: its name after an arrow. */
	private static final int FOLDED_H = 9 + Modules.PAD * 2;

	private static net.minecraft.network.chat.Component foldedName(HudModule m) {
		return net.minecraft.network.chat.Component.literal("▸ ").append(net.minecraft.network.chat.Component.translatable("slashclient-hud.module." + m.id()));
	}

	/** A module's size as drawn now (folded: its name's), unscaled. */
	private static int[] shownSize(HudModule m, Minecraft mc, HudConfig.Placement p) {
		var font = dev.slash3rss.slashclient.hud.ui.ModuleFont.begin(mc);
		try {
			if (p.folded && foldable(m)) return new int[] { mc.font.width(foldedName(m)) + Modules.PAD * 2, FOLDED_H };
			return new int[] { m.width(mc), m.height(mc) };
		} finally {
			dev.slash3rss.slashclient.hud.ui.ModuleFont.end(mc, font);
		}
	}

	/**
	 * The top of a module on screen, which a click with the chat open folds or unfolds it by: {x, y, w, h}; null when it
	 * has none now (not shown, or one line only, so nothing to fold).
	 */
	private static int[] foldTarget(HudModule m, Minecraft mc, int sw, int sh) {
		HudConfig.Placement p = config.placement(m.id());
		if (!foldable(m) || !drawnNow(m, p, mc)) return null;
		int[] s = shownSize(m, mc, p);
		if (!p.folded && s[1] < FOLDED_H + 10) return null;
		int w = Math.round(s[0] * p.scale()), h = Math.round(s[1] * p.scale());
		int[] at = position(p, w, h, sw, sh);
		return new int[] { at[0], at[1], w, Math.min(h, Math.round(FOLDED_H * p.scale())) };
	}

	/** The module whose top is under the mouse, the one drawn last (on top) first; null for none. */
	private static HudModule foldableAt(Minecraft mc, double mx, double my, int sw, int sh) {
		for (int i = MODULES.size() - 1; i >= 0; i--) {
			int[] r = foldTarget(MODULES.get(i), mc, sw, sh);
			if (r != null && mx >= r[0] && mx < r[0] + r[2] && my >= r[1] && my < r[1] + r[3]) return MODULES.get(i);
		}
		return null;
	}

	/** A left click with the chat open: on a module's top it folds or unfolds it (true), its top staying where it was. */
	public static boolean clickFold(Minecraft mc, double mx, double my) {
		if (config == null || mc.level == null) return false;
		int sw = mc.getWindow().getGuiScaledWidth(), sh = mc.getWindow().getGuiScaledHeight();
		HudModule m = foldableAt(mc, mx, my, sw, sh);
		if (m == null) return false;
		HudConfig.Placement p = config.placement(m.id());
		int before = foldTarget(m, mc, sw, sh)[1];
		p.folded = !p.folded;
		int[] s = shownSize(m, mc, p);
		int after = position(p, Math.round(s[0] * p.scale()), Math.round(s[1] * p.scale()), sw, sh)[1];
		p.dy += before - after;
		config.save();
		Sounds.play(net.minecraft.sounds.SoundEvents.UI_BUTTON_CLICK.value(), 1f, 25f);
		return true;
	}

	/** With the chat open: the top of the module under the mouse lit, to show it can be clicked. */
	public static void drawFoldHover(GuiGraphicsExtractor g, Minecraft mc, int mx, int my) {
		if (config == null || mc.level == null || Compat.debugText(mc)) return;
		HudModule m = foldableAt(mc, mx, my, g.guiWidth(), g.guiHeight());
		if (m == null) return;
		int[] r = foldTarget(m, mc, g.guiWidth(), g.guiHeight());
		dev.slash3rss.slashclient.hud.ui.Ui.round(g, r[0], r[1], r[2], r[3], 3, 0x26FFFFFF);
	}

	private static void drawOne(GuiGraphicsExtractor g, Minecraft mc, boolean preview, HudModule m) {
		HudConfig.Placement p = config.placement(m.id());
		if (!p.enabled || (!preview && !drawnNow(m, p, mc))) return;
		// measured and drawn in the modules' font (the HUD's setting)
		var font = dev.slash3rss.slashclient.hud.ui.ModuleFont.begin(mc);
		try {
			drawOne(g, mc, preview, m, p);
		} finally {
			dev.slash3rss.slashclient.hud.ui.ModuleFont.end(mc, font);
		}
	}

	private static void drawOne(GuiGraphicsExtractor g, Minecraft mc, boolean preview, HudModule m, HudConfig.Placement p) {
		// folded, only its name shows (the editor shows it whole, to set it up)
		boolean folded = !preview && p.folded && foldable(m);
		// measured once a frame (some modules work out their whole content to know their size)
		int[] size = folded ? shownSize(m, mc, p) : new int[] { m.width(mc), m.height(mc) };
		int w = size[0], h = size[1];
		int[] at = position(p, Math.round(w * p.scale()), Math.round(h * p.scale()), g.guiWidth(), g.guiHeight());
		var pose = g.pose();
		pose.pushMatrix();
		pose.translate(at[0], at[1]);
		pose.scale(p.scale(), p.scale());
		// keystrokes draw their own boxes
		int r = p.radius(config);
		if (p.background(config) && !(m instanceof Modules.Keystrokes) && !(m instanceof GameParts.Part) && m.framed()) {
			int bg = Math.round(p.opacity() * 2.55f) << 24 | (config.backgroundColor & 0xFFFFFF);
			if (r > 0) dev.slash3rss.slashclient.hud.ui.Ui.round(g, 0, 0, w, h, r, bg);
			else g.fill(0, 0, w, h, bg);
		}
		if (p.outline && !(m instanceof GameParts.Part) && m.framed()) {
			int c = 0xCC000000 | (config.outlineColor & 0xFFFFFF);
			// rounded, the frame follows the corners one pixel out
			if (r > 0) dev.slash3rss.slashclient.hud.ui.Ui.roundOutline(g, -1, -1, w + 2, h + 2, r + 1, c);
			else {
				g.fill(-1, -1, w + 1, 0, c);
				g.fill(-1, h, w + 1, h + 1, c);
				g.fill(-1, 0, 0, h, c);
				g.fill(w, 0, w + 1, h, c);
			}
		}
		// the module's own text colour and shadow, where it draws in the HUD's
		Modules.drawing = p;
		// the layout test: the module's texts must stay inside its box (on screen, after its scale); the outline is
		// one pixel out, so that pixel counts as the box too
		boolean audited = dev.slash3rss.slashclient.hud.ui.Ui.audit && m.framed() && !(m instanceof GameParts.Part);
		if (audited) dev.slash3rss.slashclient.hud.ui.Ui.begin("module " + m.id(), at[0] - 1, at[1] - 1, Math.round(w * p.scale()) + 2, Math.round(h * p.scale()) + 2);
		if (folded) Modules.text(g, mc, foldedName(m), Modules.PAD, Modules.PAD, Modules.textColor());
		else if (preview) m.drawPreview(g, mc, 0, 0);
		else m.draw(g, mc, 0, 0);
		if (audited) dev.slash3rss.slashclient.hud.ui.Ui.end();
		Modules.drawing = null;
		pose.popMatrix();
	}

	/** For the test: where a module's top is on screen ("x y w h"), or "-" when it has none to click now. */
	public static String foldTargetForTest(String id) {
		Minecraft mc = Minecraft.getInstance();
		for (HudModule m : MODULES) {
			if (!m.id().equals(id)) continue;
			int[] r = foldTarget(m, mc, mc.getWindow().getGuiScaledWidth(), mc.getWindow().getGuiScaledHeight());
			return r == null ? "-" : r[0] + " " + r[1] + " " + r[2] + " " + r[3];
		}
		return "-";
	}

	/** F3's version line with SlashClient's name and version before the game's ("SlashClient 0.9.50/1.21.4 …"). */
	public static String brandedVersion(String line) {
		if (!line.startsWith("Minecraft ")) return line;
		String v = version();
		return "SlashClient " + (v.isEmpty() ? "" : v + "/") + line.substring("Minecraft ".length());
	}

	/** The launcher's version, as it started the game ("0.9.50"); "" from an older launcher, or without one. */
	public static String version() {
		String v = System.getProperty("slashclient.version", "").strip();
		return v.matches("[0-9A-Za-z.+-]{1,32}") ? v : "";
	}

	/** The launcher profile's name ("Haze"), URL-encoded by the launcher so any letters survive Windows' command line; "" from an older launcher. */
	public static String profileName() {
		try {
			String name = java.net.URLDecoder.decode(System.getProperty("slashclient.profileName", ""), java.nio.charset.StandardCharsets.UTF_8);
			name = name.replaceAll("\\p{Cntrl}", "").strip();
			return name.length() > 48 ? name.substring(0, 48) : name;
		} catch (IllegalArgumentException e) {
			return "";
		}
	}

	/** The name the servers see (the client's brand): "slashclient", its version (when known) and the game's, no spaces ("slashclient-0.9.50/1.21.4"). */
	public static String brand() {
		String v = version();
		return "slashclient-" + (v.isEmpty() ? "" : v + "/") + net.minecraft.SharedConstants.getCurrentVersion().name();
	}
}

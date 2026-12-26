package dev.slash3rss.slashclient.hud;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.ChatComponent;
import net.minecraft.client.gui.components.toasts.ToastManager;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

/**
 * The few places where Minecraft versions differ, so the rest of the HUD reads the same for
 * all of them. Branches are chosen at build time (see build.gradle, `//#if MC …`).
 */
public final class Compat {
	private Compat() {}

	/** The open screen, or null in game. */
	public static Screen screen(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gui.screen();
		//#else
		//$ return mc.screen;
		//#endif
	}

	private static net.minecraft.network.Connection link;

	/** Every tick, before the HUD's parts: the connection the game plays on. */
	static void followConnection(Minecraft mc) {
		if (mc.getConnection() != null) link = mc.getConnection().getConnection();
	}

	/**
	 * Whether the player is still on the server they played on: while a proxy moves them to another of its servers
	 * (SkyUp's sectors) the game has no player and no level for a moment, but the connection stays the same.
	 */
	public static boolean connected() {
		return link != null && link.isConnected();
	}

	/**
	 * Whether the F3 text is on screen, for the HUD to step aside. From 1.21.9 the game counts the hitboxes (F3 + B)
	 * and the chunk borders (F3 + G) as debug entries too, though they only draw in the world: those keep the HUD.
	 */
	public static boolean debugText(Minecraft mc) {
		//#if MC >= 1.21.9
		var list = mc.debugEntries;
		//#if MC >= 1.21.11
		if (list.isOverlayVisible()) return true;
		//#else
		//$ if (list.isF3Visible()) return true;
		//#endif
		for (var id : list.getCurrentlyEnabled())
			//#if MC >= 26.4
			if (!(net.minecraft.client.core.registries.BuiltInClientRegistries.DEBUG_SCREEN_ENTRY.getValue(id) instanceof net.minecraft.client.gui.components.debug.DebugEntryNoop)) return true;
			//#else
			//$ if (!(net.minecraft.client.gui.components.debug.DebugScreenEntries.getEntry(id) instanceof net.minecraft.client.gui.components.debug.DebugEntryNoop)) return true;
			//#endif
		return false;
		//#else
		//$ return mc.getDebugOverlay().showDebugScreen();
		//#endif
	}

	//#if MC >= 26.4
	/**
	 * The inventory slot under the mouse, or null. 26.4 has no such field any more, and its own lookup answers nothing
	 * once a key was pressed (an arrow key moving a SkyUp task, say), so it is found from the mouse here.
	 */
	public static net.minecraft.world.inventory.Slot hoveredSlot(net.minecraft.client.gui.screens.Screen screen) {
		if (!(screen instanceof net.minecraft.client.gui.screens.inventory.AbstractContainerScreen<?> container)) return null;
		var at = (dev.slash3rss.slashclient.hud.mixin.ContainerScreenAccessor) container;
		Minecraft mc = Minecraft.getInstance();
		double mx = mc.mouseHandler.getScaledXPos(mc.getWindow()) - at.slashclient$leftPos();
		double my = mc.mouseHandler.getScaledYPos(mc.getWindow()) - at.slashclient$topPos();
		for (var slot : container.getMenu().slots) {
			if (slot.isActive() && mx >= slot.x - 1 && mx < slot.x + 17 && my >= slot.y - 1 && my < slot.y + 17) return slot;
		}
		return null;
	}
	//#endif

	public static ChatComponent chat(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gui.hud.getChat();
		//#else
		//$ return mc.gui.getChat();
		//#endif
	}

	public static net.minecraft.client.Camera camera(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gameRenderer.mainCamera();
		//#else
		//$ return mc.gameRenderer.getMainCamera();
		//#endif
	}

	/** What the game draws into before it reaches the screen. */
	public static com.mojang.blaze3d.pipeline.RenderTarget mainTarget(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gameRenderer.mainRenderTarget();
		//#else
		//$ return mc.getMainRenderTarget();
		//#endif
	}

	/** The HUD hidden with F1 (then no names are drawn either). */
	public static boolean hudHidden(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gui.hud.isHidden();
		//#else
		//$ return !Minecraft.renderNames();
		//#endif
	}

	/** The HUD's tick count, which chat lines are stamped with. */
	public static int guiTicks(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gui.hud.getGuiTicks();
		//#else
		//$ return mc.gui.getGuiTicks();
		//#endif
	}

	/** The on/off word that ends our own action bar messages ("Fullbright on", "Autoclicker: wyłączony"). */
	private static final java.util.regex.Pattern STATE = java.util.regex.Pattern.compile("(?<=\\s)(on|off|w\u0142\u0105czon[aey]|wy\u0142\u0105czon[aey])$", java.util.regex.Pattern.CASE_INSENSITIVE);

	/** The line above the hotbar ("Fullbright on"). */
	public static void overlay(Minecraft mc, Component text) {
		// "…: on" / "…: off" with the state in green or red
		java.util.regex.Matcher state = STATE.matcher(text.getString());
		if (state.find()) {
			String word = state.group(1);
			boolean on = !word.equalsIgnoreCase("off") && !word.toLowerCase(java.util.Locale.ROOT).startsWith("wy");
			text = Component.literal(state.replaceFirst("")).append(Component.literal(word)
				.withStyle(s -> s.withColor(net.minecraft.network.chat.TextColor.fromRgb(on ? 0x4ADE80 : 0xF87171))));
		}
		// the mod's own messages in their colour, so they stand apart from a server's
		int color = SlashHud.config == null ? 0xFFFFFF : SlashHud.config.actionBarColor & 0xFFFFFF;
		text = Component.empty().withStyle(s -> s.withColor(net.minecraft.network.chat.TextColor.fromRgb(color))).append(text);
		//#if MC >= 26.2
		mc.gui.hud.setOverlayMessage(text, false);
		//#else
		//$ mc.gui.setOverlayMessage(text, false);
		//#endif
	}

	public static ToastManager toasts(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gui.toastManager();
		//#else
		//$ return mc.getToastManager();
		//#endif
	}

	/** The game's options screen, opened from our menu. */
	public static Screen options(Minecraft mc, Screen parent) {
		//#if MC >= 26.3
		return new net.minecraft.client.gui.screens.options.OptionsScreen(parent, mc.options);
		//#elif MC >= 26.1
		//$ return new net.minecraft.client.gui.screens.options.OptionsScreen(parent, mc.options, false);
		//#elif MC >= 1.21
		//$ return new net.minecraft.client.gui.screens.options.OptionsScreen(parent, mc.options);
		//#else
		//$ return new net.minecraft.client.gui.screens.OptionsScreen(parent, mc.options);
		//#endif
	}

	/** The chat message with other content (and tick), the rest kept (from 26.1 it also keeps where it came from). */
	public static net.minecraft.client.multiplayer.chat.GuiMessage chatMessage(net.minecraft.client.multiplayer.chat.GuiMessage m, int tick, net.minecraft.network.chat.Component content) {
		//#if MC >= 26.1
		return new net.minecraft.client.multiplayer.chat.GuiMessage(tick, content, m.signature(), m.source(), m.tag());
		//#else
		//$ return new net.minecraft.client.multiplayer.chat.GuiMessage(tick, content, m.signature(), m.tag());
		//#endif
	}

	/** Lines the open chat tab shows (before 26.1 used by ChatFilterMixin; on all versions by chat stacking). */
	public static java.util.function.Predicate<net.minecraft.client.multiplayer.chat.GuiMessage> chatFilter = m -> true;

	/** Shows only the chat lines `filter` accepts, and lays the chat out again. */
	public static void setChatFilter(ChatComponent chat, java.util.function.Predicate<net.minecraft.client.multiplayer.chat.GuiMessage> filter) {
		chatFilter = filter;
		//#if MC >= 26.1
		chat.setVisibleMessageFilter(filter);
		//#else
		//$ chat.rescaleChat();
		//#endif
	}

	//#if MC >= 1.21.2
	/** A model drawn with the frame (the outline colour is for glowing players). */
	//#if MC >= 1.21.9
	public static <S> void submitModel(net.minecraft.client.renderer.SubmitNodeCollector out, net.minecraft.client.model.Model<? super S> model, S state,
	//#else
	//$ public static <S> void submitModel(net.minecraft.client.renderer.SubmitNodeCollector out, net.minecraft.client.model.EntityModel<? super S> model, S state,
	//#endif
			com.mojang.blaze3d.vertex.PoseStack pose, net.minecraft.client.renderer.rendertype.RenderType type, int light, int overlay, int outline) {
		//#if MC >= 26.3
		out.submitModel(model, state, pose, type, light, overlay, outline);
		//#elif MC >= 1.21.9
		//$ out.submitModel(model, state, pose, type, light, overlay, outline, null);
		//#else
		//$ // drawn at once (a glowing player's outline comes from the buffers themselves)
		//$ model.setupAnim(state);
		//$ model.renderToBuffer(pose, out.getBuffer(type), light, overlay);
		//#endif
	}
	//#endif

	/** Moves an inventory slot's stack into a hotbar slot (as pressing that slot's number over it would). */
	/** The clicks the mouse tweaks make in an open container. */
	public enum Click { PICKUP, QUICK_MOVE }

	/** A click in the open container, as the game makes it for a mouse click on that slot. */
	public static void containerClick(Minecraft mc, net.minecraft.world.entity.player.Player player, int containerId, int slot, int button, Click click) {
		//#if MC >= 26.1
		var kind = click == Click.PICKUP ? net.minecraft.world.inventory.ContainerInput.PICKUP : net.minecraft.world.inventory.ContainerInput.QUICK_MOVE;
		mc.gameMode.handleContainerInput(containerId, slot, button, kind, player);
		//#else
		//$ var kind = click == Click.PICKUP ? net.minecraft.world.inventory.ClickType.PICKUP : net.minecraft.world.inventory.ClickType.QUICK_MOVE;
		//$ mc.gameMode.handleInventoryMouseClick(containerId, slot, button, kind, player);
		//#endif
	}

	public static void swapIntoHotbar(Minecraft mc, net.minecraft.world.entity.player.Player player, int slot, int hotbar) {
		//#if MC >= 26.1
		mc.gameMode.handleContainerInput(player.inventoryMenu.containerId, slot, hotbar, net.minecraft.world.inventory.ContainerInput.SWAP, player);
		//#else
		//$ mc.gameMode.handleInventoryMouseClick(player.inventoryMenu.containerId, slot, hotbar, net.minecraft.world.inventory.ClickType.SWAP, player);
		//#endif
		// the game always tells the server the inventory was closed after its clicks; without that an anticheat
		// takes the inventory for open and drops the digging and the moves (the others saw the old item in hand)
		if (!(screen(mc) instanceof net.minecraft.client.gui.screens.inventory.InventoryScreen) && mc.getConnection() != null)
			mc.getConnection().send(new net.minecraft.network.protocol.game.ServerboundContainerClosePacket(player.inventoryMenu.containerId));
	}

	//#if MC >= 1.21.2 && MC < 1.21.6
	//$ /** The game's picture of a status effect (before 1.21.6 a sprite of the effect atlas). */
	//$ public static net.minecraft.client.renderer.texture.TextureAtlasSprite effectSprite(net.minecraft.core.Holder<net.minecraft.world.effect.MobEffect> effect) {
	//$ 	return Minecraft.getInstance().getMobEffectTextures().get(effect);
	//$ }
	//#elif MC >= 1.21.2
	/** The game's picture of a status effect (the one in the corner of the screen). */
	public static net.minecraft.resources.Identifier effectSprite(net.minecraft.core.Holder<net.minecraft.world.effect.MobEffect> effect) {
		//#if MC >= 26.2
		return net.minecraft.client.gui.Hud.getMobEffectSprite(effect);
		//#else
		//$ return net.minecraft.client.gui.Gui.getMobEffectSprite(effect);
		//#endif
	}
	//#endif

	/** Whether a pause screen shows its buttons (not with F3+Esc). */
	public static boolean showsPauseMenu(net.minecraft.client.gui.screens.PauseScreen pause) {
		//#if MC >= 1.20.2
		return pause.showsPauseMenu();
		//#else
		//$ return ((dev.slash3rss.slashclient.hud.mixin.PauseScreenAccessor) pause).slashclient$showPauseMenu();
		//#endif
	}

	/** Lays a screen out again at its size (its widgets made anew). */
	public static void relayout(Screen screen) {
		//#if MC >= 1.21.11
		screen.resize(screen.width, screen.height);
		//#else
		//$ screen.resize(Minecraft.getInstance(), screen.width, screen.height);
		//#endif
	}

	/** Leaves the world or server, as the pause menu's button would (`reason` shows while it goes). */
	public static void leaveWorld(Minecraft mc, Component reason) {
		//#if MC >= 1.21.9
		mc.disconnectFromWorld(reason);
		//#elif MC >= 1.21.6
		//$ boolean local = mc.isLocalServer();
		//$ var server = mc.getCurrentServer();
		//$ if (mc.level != null) mc.level.disconnect(reason);
		//$ if (local) mc.disconnectWithSavingScreen();
		//$ else mc.disconnectWithProgressScreen();
		//$ var title = new net.minecraft.client.gui.screens.TitleScreen();
		//$ if (local) mc.setScreen(title);
		//$ else if (server != null && server.isRealm()) mc.setScreen(new com.mojang.realmsclient.RealmsMainScreen(title));
		//$ else mc.setScreen(new net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen(title));
		//#elif MC >= 1.21.2
		//$ boolean local = mc.isLocalServer();
		//$ var server = mc.getCurrentServer();
		//$ if (mc.level != null) mc.level.disconnect();
		//$ if (local) mc.disconnect(new net.minecraft.client.gui.screens.GenericMessageScreen(Component.translatable("menu.savingLevel")));
		//$ else mc.disconnect();
		//$ var title = new net.minecraft.client.gui.screens.TitleScreen();
		//$ if (local) mc.setScreen(title);
		//$ else if (server != null && server.isRealm()) mc.setScreen(new com.mojang.realmsclient.RealmsMainScreen(title));
		//$ else mc.setScreen(new net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen(title));
		//#else
		//$ dev.slash3rss.slashclient.hud.compat.Legacy.disconnectFromWorld(mc);
		//#endif
	}

	/** The chat, opened empty. */
	public static net.minecraft.client.gui.screens.ChatScreen chatScreen() {
		//#if MC >= 1.21.9
		return new net.minecraft.client.gui.screens.ChatScreen("", false);
		//#else
		//$ return new net.minecraft.client.gui.screens.ChatScreen("");
		//#endif
	}

	//#if MC >= 1.21.9
	/** A font of our resources, for Style.withFont. */
	public static net.minecraft.network.chat.FontDescription font(net.minecraft.resources.Identifier id) {
		return new net.minecraft.network.chat.FontDescription.Resource(id);
	}
	//#else
	//$ /** A font of our resources, for Style.withFont (before 1.21.9 a font is just its id). */
	//$ public static net.minecraft.resources.Identifier font(net.minecraft.resources.Identifier id) {
	//$ 	return id;
	//$ }
	//#endif

	//#if MC >= 1.21.2 && MC < 1.21.5
	//$ /** The hotbar slot in hand, a plain field of the inventory before 1.21.5. */
	//$ public static void setSelectedSlot(net.minecraft.world.entity.player.Inventory inv, int slot) {
	//$ 	inv.selected = slot;
	//$ }
	//#endif

	//#if MC >= 1.21.2 && MC < 1.21.6
	//$ /** The pause menu's leave button: back to the title screen from a world, disconnect from a server. */
	//$ public static Component disconnectButtonLabel(boolean local) {
	//$ 	return local ? Component.translatable("menu.returnToMenu") : net.minecraft.network.chat.CommonComponents.GUI_DISCONNECT;
	//$ }
	//$
	//$ /**
	//$  * A player model standing in the box, as the game's PlayerSkinWidget draws it before 1.21.6
	//$  * (later versions have GuiGraphics.submitSkinRenderState with these arguments).
	//$  */
	//$ public static void skin(net.minecraft.client.gui.GuiGraphics graphics, net.minecraft.client.model.Model model, net.minecraft.resources.Identifier texture,
	//$ 		float scale, float rotX, float rotY, float pivotY, int x0, int y0, int x1, int y1) {
	//$ 	var pose = graphics.pose();
	//$ 	pose.pushPose();
	//$ 	pose.translate((x0 + x1) / 2f, y1, 100);
	//$ 	pose.scale(scale, scale, scale);
	//$ 	pose.translate(0, -0.0625f, 0);
	//$ 	pose.rotateAround(com.mojang.math.Axis.XP.rotationDegrees(rotX), 0, pivotY, 0);
	//$ 	pose.mulPose(com.mojang.math.Axis.YP.rotationDegrees(rotY));
	//$ 	graphics.flush();
	//$ 	com.mojang.blaze3d.platform.Lighting.setupForEntityInInventory(com.mojang.math.Axis.XP.rotationDegrees(rotX));
	//$ 	pose.pushPose();
	//$ 	pose.scale(1, 1, -1);
	//$ 	pose.translate(0, -1.5f, 0);
	//$ 	graphics.drawSpecial(buffers -> model.renderToBuffer(pose, buffers.getBuffer(model.renderType(texture)), 0xF000F0, net.minecraft.client.renderer.texture.OverlayTexture.NO_OVERLAY));
	//$ 	pose.popPose();
	//$ 	graphics.flush();
	//$ 	com.mojang.blaze3d.platform.Lighting.setupFor3DItems();
	//$ 	pose.popPose();
	//$ }
	//#endif

	/** A player's skin from the tab list (a friend on the minimap, out of sight). */
	public static net.minecraft.resources.Identifier skinTexture(net.minecraft.client.multiplayer.PlayerInfo info) {
		//#if MC >= 1.21.9
		return info.getSkin().body().texturePath();
		//#endif
		//#if MC >= 1.20.2 && MC < 1.21.9
		//$ return info.getSkin().texture();
		//#endif
		//#if MC < 1.20.2
		//$ return info.getSkinLocation();
		//#endif
	}

	/** A player's skin (for their face on the dungeon map). */
	public static net.minecraft.resources.Identifier skinTexture(net.minecraft.client.player.AbstractClientPlayer player) {
		//#if MC >= 1.21.9
		return player.getSkin().body().texturePath();
		//#endif
		//#if MC >= 1.20.2 && MC < 1.21.9
		//$ return player.getSkin().texture();
		//#endif
		//#if MC < 1.20.2
		//$ return player.getSkinTextureLocation();
		//#endif
	}

	/** The tab list's drawer. */
	public static net.minecraft.client.gui.components.PlayerTabOverlay tabList(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gui.hud.getTabList();
		//#else
		//$ return mc.gui.getTabList();
		//#endif
	}

	/** An action bar message is on screen. */
	public static boolean actionBarShown(Minecraft mc) {
		//#if MC >= 26.2
		Object gui = mc.gui.hud;
		//#else
		//$ Object gui = mc.gui;
		//#endif
		return ((dev.slash3rss.slashclient.hud.mixin.OverlayMessageAccessor) gui).slashclient$overlayMessageTime() > 0;
	}

	/** A title is on screen. */
	public static boolean titleShown(Minecraft mc) {
		//#if MC >= 26.2
		Object gui = mc.gui.hud;
		//#else
		//$ Object gui = mc.gui;
		//#endif
		return ((dev.slash3rss.slashclient.hud.mixin.OverlayMessageAccessor) gui).slashclient$titleTime() > 0;
	}

	/** The objective shown in the sidebar (the scoreboard) or in the tab list, or null. */
	public static net.minecraft.world.scores.Objective displayed(Minecraft mc, boolean sidebar) {
		if (mc.level == null) return null;
		var board = mc.level.getScoreboard();
		//#if MC >= 1.20.2
		return board.getDisplayObjective(sidebar ? net.minecraft.world.scores.DisplaySlot.SIDEBAR : net.minecraft.world.scores.DisplaySlot.LIST);
		//#else
		//$ return board.getDisplayObjective(sidebar ? 1 : 0);
		//#endif
	}

	/** The tab list drawn now, as if Tab were held (in the HUD editor). */
	public static void drawTabList(net.minecraft.client.gui.GuiGraphicsExtractor g, Minecraft mc) {
		var tab = tabList(mc);
		tab.setVisible(true);
		//#if MC >= 26.4
		((dev.slash3rss.slashclient.hud.mixin.PlayerTabOverlayAccessor) tab).slashclient$extractContents(g, g.guiWidth(), mc.level.getScoreboard(), displayed(mc, false));
		//#else
		//$ tab.extractRenderState(g, g.guiWidth(), mc.level.getScoreboard(), displayed(mc, false));
		//#endif
	}

	/** The boss bars on screen. */
	public static net.minecraft.client.gui.components.BossHealthOverlay bossOverlay(Minecraft mc) {
		//#if MC >= 26.2
		return mc.gui.hud.getBossOverlay();
		//#else
		//$ return mc.gui.getBossOverlay();
		//#endif
	}
}

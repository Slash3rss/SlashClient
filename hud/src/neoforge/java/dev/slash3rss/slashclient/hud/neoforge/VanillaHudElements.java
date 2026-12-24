package dev.slash3rss.slashclient.hud.neoforge;

//#if MC >= 1.21.2
import net.minecraft.resources.Identifier;
import net.neoforged.neoforge.client.gui.VanillaGuiLayers;

/** The game's HUD parts under Fabric's names. */
public final class VanillaHudElements {
	private VanillaHudElements() {}

	public static final Identifier CROSSHAIR = VanillaGuiLayers.CROSSHAIR;
	public static final Identifier MOB_EFFECTS = VanillaGuiLayers.EFFECTS;
	public static final Identifier BOSS_BAR = VanillaGuiLayers.BOSS_OVERLAY;
	public static final Identifier SCOREBOARD = VanillaGuiLayers.SCOREBOARD_SIDEBAR;
	public static final Identifier TITLE_AND_SUBTITLE = VanillaGuiLayers.TITLE;
	public static final Identifier CHAT = VanillaGuiLayers.CHAT;
	public static final Identifier PLAYER_LIST = VanillaGuiLayers.TAB_LIST;
	public static final Identifier OVERLAY_MESSAGE = VanillaGuiLayers.OVERLAY_MESSAGE;
}
//#endif

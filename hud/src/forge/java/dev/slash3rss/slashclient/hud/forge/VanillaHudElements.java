package dev.slash3rss.slashclient.hud.forge;

//#if MC >= 1.21.2
import net.minecraft.resources.Identifier;

/** The game's HUD parts under Fabric's names (each one hooked in mixin.GuiMixin). */
public final class VanillaHudElements {
	private VanillaHudElements() {}

	public static final Identifier CROSSHAIR = Identifier.withDefaultNamespace("crosshair");
	public static final Identifier MOB_EFFECTS = Identifier.withDefaultNamespace("mob_effects");
	public static final Identifier BOSS_BAR = Identifier.withDefaultNamespace("boss_bar");
	public static final Identifier SCOREBOARD = Identifier.withDefaultNamespace("scoreboard");
	public static final Identifier TITLE_AND_SUBTITLE = Identifier.withDefaultNamespace("title_and_subtitle");
	public static final Identifier CHAT = Identifier.withDefaultNamespace("chat");
	public static final Identifier PLAYER_LIST = Identifier.withDefaultNamespace("player_list");
	public static final Identifier OVERLAY_MESSAGE = Identifier.withDefaultNamespace("overlay_message");
}
//#endif

package dev.slash3rss.slashclient.hud.forge.mixin;

import org.spongepowered.asm.mixin.Mixin;
//#if MC >= 1.21.2
import com.llamalad7.mixinextras.injector.wrapmethod.WrapMethod;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import dev.slash3rss.slashclient.hud.forge.HudElementRegistry;
import dev.slash3rss.slashclient.hud.forge.VanillaHudElements;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.GuiGraphicsExtractor;
//#elif MC < 1.20.5
//$ import com.llamalad7.mixinextras.injector.wrapmethod.WrapMethod;
//$ import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
//$ import dev.slash3rss.slashclient.hud.compat.HudElementRegistry;
//$ import dev.slash3rss.slashclient.hud.compat.VanillaHudElements;
//$ import net.minecraft.client.gui.GuiGraphics;
//$ import net.minecraft.world.scores.Objective;
//#endif

/**
 * The game's HUD parts for HudElementRegistry: Forge's layers still call the game's own methods, so each is
 * wrapped there. Before 1.21.2 the shared LegacyHudMixin does it, and only the scoreboard is left for 1.20.4 and
 * older (see ForgeGuiMixin). The methods are called extract… from 26.1 on, render… before.
 */
//#if MC >= 26.2
@Mixin(net.minecraft.client.gui.Hud.class)
//#else
//$ @Mixin(net.minecraft.client.gui.Gui.class)
//#endif
abstract class GuiMixin {
	//#if MC >= 26.4
	@WrapMethod(method = "extractBossOverlay")
	private void slashclient$bossBar(GuiGraphicsExtractor g, Operation<Void> original) {
		HudElementRegistry.render(VanillaHudElements.BOSS_BAR, g, null, (gg, d) -> original.call(gg));
	}

	@WrapMethod(method = "extractCrosshair")
	private void slashclient$crosshair(GuiGraphicsExtractor g, Operation<Void> original) {
		HudElementRegistry.render(VanillaHudElements.CROSSHAIR, g, null, (gg, d) -> original.call(gg));
	}

	@WrapMethod(method = "extractEffects")
	private void slashclient$effects(GuiGraphicsExtractor g, Operation<Void> original) {
		HudElementRegistry.render(VanillaHudElements.MOB_EFFECTS, g, null, (gg, d) -> original.call(gg));
	}

	@WrapMethod(method = "extractScoreboardSidebar")
	private void slashclient$scoreboard(GuiGraphicsExtractor g, Operation<Void> original) {
		HudElementRegistry.render(VanillaHudElements.SCOREBOARD, g, null, (gg, d) -> original.call(gg));
	}

	@WrapMethod(method = "extractTitle")
	private void slashclient$title(GuiGraphicsExtractor g, Operation<Void> original) {
		HudElementRegistry.render(VanillaHudElements.TITLE_AND_SUBTITLE, g, null, (gg, d) -> original.call(gg));
	}

	@WrapMethod(method = "extractChat")
	private void slashclient$chat(GuiGraphicsExtractor g, Operation<Void> original) {
		HudElementRegistry.render(VanillaHudElements.CHAT, g, null, (gg, d) -> original.call(gg));
	}

	@WrapMethod(method = "extractOverlayMessage")
	private void slashclient$actionBar(GuiGraphicsExtractor g, Operation<Void> original) {
		HudElementRegistry.render(VanillaHudElements.OVERLAY_MESSAGE, g, null, (gg, d) -> original.call(gg));
	}
	//#elif MC >= 1.21.2
	//$ @WrapMethod(method = "/^(extract|render)Crosshair$/")
	//$ private void slashclient$crosshair(GuiGraphicsExtractor g, DeltaTracker delta, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.CROSSHAIR, g, delta, (gg, d) -> original.call(gg, d));
	//$ }
	//$
	//$ @WrapMethod(method = "/^(extract|render)Effects$/")
	//$ private void slashclient$effects(GuiGraphicsExtractor g, DeltaTracker delta, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.MOB_EFFECTS, g, delta, (gg, d) -> original.call(gg, d));
	//$ }
	//$
	//$ @WrapMethod(method = "/^(extract|render)ScoreboardSidebar$/")
	//$ private void slashclient$scoreboard(GuiGraphicsExtractor g, DeltaTracker delta, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.SCOREBOARD, g, delta, (gg, d) -> original.call(gg, d));
	//$ }
	//$
	//$ @WrapMethod(method = "/^(extract|render)Title$/")
	//$ private void slashclient$title(GuiGraphicsExtractor g, DeltaTracker delta, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.TITLE_AND_SUBTITLE, g, delta, (gg, d) -> original.call(gg, d));
	//$ }
	//$
	//$ @WrapMethod(method = "/^(extract|render)Chat$/")
	//$ private void slashclient$chat(GuiGraphicsExtractor g, DeltaTracker delta, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.CHAT, g, delta, (gg, d) -> original.call(gg, d));
	//$ }
	//$
	//$ @WrapMethod(method = "/^(extract|render)TabList$/")
	//$ private void slashclient$tabList(GuiGraphicsExtractor g, DeltaTracker delta, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.PLAYER_LIST, g, delta, (gg, d) -> original.call(gg, d));
	//$ }
	//$
	//$ @WrapMethod(method = "/^(extract|render)OverlayMessage$/")
	//$ private void slashclient$actionBar(GuiGraphicsExtractor g, DeltaTracker delta, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.OVERLAY_MESSAGE, g, delta, (gg, d) -> original.call(gg, d));
	//$ }
	//#endif
	//#if MC >= 1.21.6 && MC < 26.4
	//$ @WrapMethod(method = "/^(extract|render)BossOverlay$/")
	//$ private void slashclient$bossBar(GuiGraphicsExtractor g, DeltaTracker delta, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.BOSS_BAR, g, delta, (gg, d) -> original.call(gg, d));
	//$ }
	//#endif
	//#if MC < 1.20.5
	//$ @WrapMethod(method = "displayScoreboardSidebar")
	//$ private void slashclient$scoreboard(GuiGraphics g, Objective objective, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.SCOREBOARD, g, null, (gg, d) -> original.call(gg, objective));
	//$ }
	//#endif
}

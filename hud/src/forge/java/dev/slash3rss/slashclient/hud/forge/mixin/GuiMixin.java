package dev.slash3rss.slashclient.hud.forge.mixin;

import net.minecraft.client.gui.Gui;
import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.20.5
//$ import com.llamalad7.mixinextras.injector.wrapmethod.WrapMethod;
//$ import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
//$ import dev.slash3rss.slashclient.hud.compat.HudElementRegistry;
//$ import dev.slash3rss.slashclient.hud.compat.VanillaHudElements;
//$ import net.minecraft.client.gui.GuiGraphics;
//$ import net.minecraft.world.scores.Objective;
//#endif

/** The scoreboard, which Forge's list of overlays draws before 1.20.5: taken in the method itself (see ForgeGuiMixin). */
@Mixin(Gui.class)
abstract class GuiMixin {
	//#if MC < 1.20.5
	//$ @WrapMethod(method = "displayScoreboardSidebar")
	//$ private void slashclient$scoreboard(GuiGraphics g, Objective objective, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.SCOREBOARD, g, null, (gg, d) -> original.call(gg, objective));
	//$ }
	//#endif
}

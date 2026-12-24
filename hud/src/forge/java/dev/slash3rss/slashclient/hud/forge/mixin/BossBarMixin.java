package dev.slash3rss.slashclient.hud.forge.mixin;

import net.minecraft.client.gui.components.BossHealthOverlay;
import org.spongepowered.asm.mixin.Mixin;
//#if MC >= 1.21.2 && MC < 1.21.6
//$ import com.llamalad7.mixinextras.injector.wrapmethod.WrapMethod;
//$ import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
//$ import dev.slash3rss.slashclient.hud.forge.HudElementRegistry;
//$ import dev.slash3rss.slashclient.hud.forge.VanillaHudElements;
//$ import net.minecraft.client.gui.GuiGraphics;
//#endif

/** The boss bar, which has no method of its own in Gui before 1.21.6 (see GuiMixin). */
@Mixin(BossHealthOverlay.class)
abstract class BossBarMixin {
	//#if MC >= 1.21.2 && MC < 1.21.6
	//$ @WrapMethod(method = "render")
	//$ private void slashclient$bossBar(GuiGraphics g, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.BOSS_BAR, g, null, (gg, d) -> original.call(gg));
	//$ }
	//#endif
}

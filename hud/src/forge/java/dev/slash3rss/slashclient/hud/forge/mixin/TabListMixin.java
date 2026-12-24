package dev.slash3rss.slashclient.hud.forge.mixin;

import net.minecraft.client.gui.components.PlayerTabOverlay;
import org.spongepowered.asm.mixin.Mixin;
//#if MC >= 26.4
import com.llamalad7.mixinextras.injector.wrapmethod.WrapMethod;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import dev.slash3rss.slashclient.hud.forge.HudElementRegistry;
import dev.slash3rss.slashclient.hud.forge.VanillaHudElements;
import net.minecraft.client.gui.GuiGraphicsExtractor;
//#endif

/** The tab list, which has no method of its own in Hud from 26.4 on (see GuiMixin). */
@Mixin(PlayerTabOverlay.class)
abstract class TabListMixin {
	//#if MC >= 26.4
	@WrapMethod(method = "extractRenderState")
	private void slashclient$tabList(GuiGraphicsExtractor g, Operation<Void> original) {
		HudElementRegistry.render(VanillaHudElements.PLAYER_LIST, g, null, (gg, d) -> original.call(gg));
	}
	//#endif
}

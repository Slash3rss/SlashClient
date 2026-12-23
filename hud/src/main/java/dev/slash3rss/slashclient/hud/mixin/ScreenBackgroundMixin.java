package dev.slash3rss.slashclient.hud.mixin;

import net.minecraft.client.gui.screens.Screen;
import org.spongepowered.asm.mixin.Mixin;
//#if MC >= 1.20.2 && MC < 1.21.6
//$ import com.llamalad7.mixinextras.injector.v2.WrapWithCondition;
//$ import net.minecraft.client.gui.GuiGraphicsExtractor;
//$ import org.spongepowered.asm.mixin.injection.At;
//#endif

/**
 * From 1.20.2 to 1.21.5 the game draws a window's background again together with its buttons, which our windows
 * do last: the window came out dimmed, and from the main menu hidden behind the panorama. Ours draw their
 * background first themselves, so the second one is left out. Other versions do not draw it there.
 */
@Mixin(Screen.class)
abstract class ScreenBackgroundMixin {
	//#if MC >= 1.20.2 && MC < 1.21.6
	//$ @WrapWithCondition(method = "extractRenderState", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/screens/Screen;extractBackground(Lnet/minecraft/client/gui/GuiGraphicsExtractor;IIF)V"))
	//$ private boolean slashclient$once(Screen screen, GuiGraphicsExtractor g, int mx, int my, float delta) {
	//$ 	return !screen.getClass().getName().startsWith("dev.slash3rss.slashclient.");
	//$ }
	//#endif
}

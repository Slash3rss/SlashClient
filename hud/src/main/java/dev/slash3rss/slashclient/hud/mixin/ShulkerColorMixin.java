package dev.slash3rss.slashclient.hud.mixin;

import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
import dev.slash3rss.slashclient.hud.ui.BlockWindows;
import net.minecraft.client.gui.screens.inventory.ShulkerBoxScreen;
import net.minecraft.resources.Identifier;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;

/** "Okna w wyglądzie bloków": a shulker box's window in the colour of the box being opened (BlockWindows). */
@Mixin(ShulkerBoxScreen.class)
public abstract class ShulkerColorMixin {
	// not @Redirect: the MixinExtras of NeoForge 26.1 crashes the game on one
	//#if MC >= 26.1
	@ModifyExpressionValue(method = "extractBackground", at = @At(value = "FIELD", target = "Lnet/minecraft/client/gui/screens/inventory/ShulkerBoxScreen;CONTAINER_TEXTURE:Lnet/minecraft/resources/Identifier;"), require = 0)
	//#else
	//$ @ModifyExpressionValue(method = "renderBg", at = @At(value = "FIELD", target = "Lnet/minecraft/client/gui/screens/inventory/ShulkerBoxScreen;CONTAINER_TEXTURE:Lnet/minecraft/resources/Identifier;"), require = 0)
	//#endif
	private Identifier slashclient$colour(Identifier texture) {
		return BlockWindows.shulkerTexture(texture);
	}
}

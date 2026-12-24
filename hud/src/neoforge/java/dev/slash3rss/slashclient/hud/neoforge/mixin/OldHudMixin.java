package dev.slash3rss.slashclient.hud.neoforge.mixin;

import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.20.5
//$ import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
//$ import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
//$ import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
//$ import dev.slash3rss.slashclient.hud.SlashHud;
//$ import dev.slash3rss.slashclient.hud.compat.HudElementRegistry;
//$ import dev.slash3rss.slashclient.hud.compat.VanillaHudElements;
//$ import dev.slash3rss.slashclient.hud.gamehud.FoodPreview;
//$ import net.minecraft.client.Minecraft;
//$ import net.minecraft.client.gui.GuiGraphics;
//$ import net.minecraft.client.gui.components.ChatComponent;
//$ import net.minecraft.client.gui.components.PlayerTabOverlay;
//$ import net.minecraft.world.scores.Objective;
//$ import net.minecraft.world.scores.Scoreboard;
//$ import org.spongepowered.asm.mixin.injection.At;
//$ import org.spongepowered.asm.mixin.injection.Inject;
//$ import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
//#endif

/**
 * Before 1.20.5 NeoForge draws the HUD in a class of its own, so what LegacyHudMixin and HeartsMixin
 * change in the game's Gui.render is changed here too. Empty later.
 */
//#if MC < 1.20.5
//$ @Mixin(net.neoforged.neoforge.client.gui.overlay.ExtendedGui.class)
//#else
@Mixin(net.minecraft.client.Minecraft.class)
//#endif
public abstract class OldHudMixin {
	//#if MC < 1.20.5
	//$ @WrapOperation(method = "renderChat", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/components/ChatComponent;render(Lnet/minecraft/client/gui/GuiGraphics;III)V"))
	//$ private void slashclient$chat(ChatComponent chat, GuiGraphics g, int tick, int mouseX, int mouseY, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.CHAT, g, null, (gg, d) -> original.call(chat, gg, tick, mouseX, mouseY));
	//$ }
	//$
	//$ @WrapOperation(method = "renderPlayerList", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/components/PlayerTabOverlay;render(Lnet/minecraft/client/gui/GuiGraphics;ILnet/minecraft/world/scores/Scoreboard;Lnet/minecraft/world/scores/Objective;)V"))
	//$ private void slashclient$tabList(PlayerTabOverlay tab, GuiGraphics g, int width, Scoreboard scoreboard, Objective objective, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.PLAYER_LIST, g, null, (gg, d) -> original.call(tab, gg, width, scoreboard, objective));
	//$ }
	//$
	//$ /** One row of hearts when compact (HeartsMixin). */
	//$ @ModifyExpressionValue(method = "renderHealth", at = @At(value = "INVOKE", target = "Lnet/minecraft/util/Mth;ceil(F)I", ordinal = 2))
	//$ private int slashclient$oneRow(int rows) {
	//$ 	return SlashHud.config != null && SlashHud.config.compactHearts ? Math.min(rows, 1) : rows;
	//$ }
	//$
	//$ @Inject(method = "renderFood", at = @At("TAIL"))
	//$ private void slashclient$foodPreview(int width, int height, GuiGraphics g, CallbackInfo ci) {
	//$ 	var player = Minecraft.getInstance().player;
	//$ 	if (player != null) FoodPreview.draw(g, player);
	//$ }
	//#endif
}

package dev.slash3rss.slashclient.hud.forge.mixin;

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
//$ import net.minecraft.world.entity.player.Player;
//$ import net.minecraft.world.scores.Objective;
//$ import net.minecraft.world.scores.Scoreboard;
//$ import org.spongepowered.asm.mixin.injection.At;
//$ import org.spongepowered.asm.mixin.injection.Inject;
//$ import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
//#endif

/**
 * Before 1.20.5 Forge draws the game's HUD with a class of its own instead of Gui.render: the chat, the player
 * list, the hearts and the food are taken there (the shared mixins on Gui see none of them).
 */
//#if MC < 1.20.5
//$ @Mixin(value = net.minecraftforge.client.gui.overlay.ForgeGui.class, remap = false)
//#else
@Mixin(net.minecraft.client.gui.Gui.class)
//#endif
abstract class ForgeGuiMixin {
	//#if MC < 1.20.5
	//$ @WrapOperation(method = "renderChat", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/components/ChatComponent;render(Lnet/minecraft/client/gui/GuiGraphics;III)V", remap = true))
	//$ private void slashclient$chat(ChatComponent chat, GuiGraphics g, int tick, int mouseX, int mouseY, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.CHAT, g, null, (gg, d) -> original.call(chat, gg, tick, mouseX, mouseY));
	//$ }
	//$
	//$ @WrapOperation(method = "renderPlayerList", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/components/PlayerTabOverlay;render(Lnet/minecraft/client/gui/GuiGraphics;ILnet/minecraft/world/scores/Scoreboard;Lnet/minecraft/world/scores/Objective;)V", remap = true))
	//$ private void slashclient$tabList(PlayerTabOverlay tab, GuiGraphics g, int width, Scoreboard scoreboard, Objective objective, Operation<Void> original) {
	//$ 	HudElementRegistry.render(VanillaHudElements.PLAYER_LIST, g, null, (gg, d) -> original.call(tab, gg, width, scoreboard, objective));
	//$ }
	//$
	//$ /** The number of heart rows (the third Mth.ceil of the method): one when compact, as in HeartsMixin. */
	//$ @ModifyExpressionValue(method = "renderHealth", at = @At(value = "INVOKE", target = "Lnet/minecraft/util/Mth;ceil(F)I", ordinal = 2, remap = true))
	//$ private int slashclient$oneRow(int rows) {
	//$ 	return SlashHud.config != null && SlashHud.config.compactHearts ? Math.min(rows, 1) : rows;
	//$ }
	//$
	//$ @Inject(method = "renderFood", at = @At("TAIL"))
	//$ private void slashclient$foodPreview(int width, int height, GuiGraphics g, CallbackInfo ci) {
	//$ 	Player player = Minecraft.getInstance().player;
	//$ 	if (player != null) FoodPreview.draw(g, player);
	//$ }
	//#endif
}

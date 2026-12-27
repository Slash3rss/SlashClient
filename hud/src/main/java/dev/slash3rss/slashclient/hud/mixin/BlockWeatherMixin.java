package dev.slash3rss.slashclient.hud.mixin;

import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
import dev.slash3rss.slashclient.hud.SlashHud;
import net.minecraft.world.level.block.LeavesBlock;
import net.minecraft.world.level.block.LightningRodBlock;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;

/**
 * Weather off: leaves do not drip and lightning rods do not spark. These two ask whether it rains, as
 * the game's rules do (WeatherMixin), but only to show it.
 */
@Mixin({ LeavesBlock.class, LightningRodBlock.class })
abstract class BlockWeatherMixin {
	// static, as the leaves' method is from 1.21.5
	//#if MC >= 1.21.5
	@ModifyExpressionValue(method = { "animateTick", "makeDrippingWaterParticles" }, at = {
	//#else
	//$ @ModifyExpressionValue(method = "animateTick", at = {
	//#endif
		@At(value = "INVOKE", target = "Lnet/minecraft/world/level/Level;isRainingAt(Lnet/minecraft/core/BlockPos;)Z"),
		@At(value = "INVOKE", target = "Lnet/minecraft/world/level/Level;isThundering()Z") })
	private static boolean slashclient$noDrips(boolean weather) {
		return weather && !(SlashHud.config != null && SlashHud.config.weatherOff);
	}
}

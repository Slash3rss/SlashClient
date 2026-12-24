package dev.slash3rss.slashclient.hud.forge.mixin;

import net.minecraft.client.multiplayer.MultiPlayerGameMode;
import org.spongepowered.asm.mixin.Mixin;
//#if MC >= 1.20.5
import com.llamalad7.mixinextras.sugar.Local;
import dev.slash3rss.slashclient.hud.forge.ClientPlayerBlockBreakEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;
//#endif

/** A block the player broke, once it is really gone (Forge's own event comes before, and can still be stopped). */
@Mixin(MultiPlayerGameMode.class)
abstract class BlockBreakMixin {
	//#if MC >= 1.20.5
	@Inject(method = "destroyBlock", at = @At(value = "INVOKE", target = "Lnet/minecraft/world/level/block/Block;destroy(Lnet/minecraft/world/level/LevelAccessor;Lnet/minecraft/core/BlockPos;Lnet/minecraft/world/level/block/state/BlockState;)V"))
	private void slashclient$broken(BlockPos pos, CallbackInfoReturnable<Boolean> cir, @Local(ordinal = 0) BlockState old) {
		Minecraft mc = Minecraft.getInstance();
		ClientPlayerBlockBreakEvents.AFTER.invoker().afterBlockBreak(mc.level, mc.player, pos, old);
	}
	//#endif
}

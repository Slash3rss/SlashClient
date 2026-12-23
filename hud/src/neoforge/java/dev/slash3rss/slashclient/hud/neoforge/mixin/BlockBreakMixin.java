package dev.slash3rss.slashclient.hud.neoforge.mixin;

import com.llamalad7.mixinextras.sugar.Local;
import dev.slash3rss.slashclient.hud.neoforge.ClientPlayerBlockBreakEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.MultiPlayerGameMode;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** A block the player broke, once it is really gone (NeoForge's own event comes before, and can still be stopped). */
@Mixin(MultiPlayerGameMode.class)
public abstract class BlockBreakMixin {
	@Inject(method = "destroyBlock", at = @At(value = "INVOKE", target = "Lnet/minecraft/world/level/block/Block;destroy(Lnet/minecraft/world/level/LevelAccessor;Lnet/minecraft/core/BlockPos;Lnet/minecraft/world/level/block/state/BlockState;)V"))
	private void slashclient$broken(BlockPos pos, CallbackInfoReturnable<Boolean> cir, @Local(name = "oldState") BlockState old) {
		Minecraft mc = Minecraft.getInstance();
		ClientPlayerBlockBreakEvents.AFTER.invoker().afterBlockBreak(mc.level, mc.player, pos, old);
	}
}

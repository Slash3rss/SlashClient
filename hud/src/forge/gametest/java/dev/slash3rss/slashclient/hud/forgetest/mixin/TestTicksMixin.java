package dev.slash3rss.slashclient.hud.forgetest.mixin;

import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.Constant;
import org.spongepowered.asm.mixin.injection.ModifyConstant;

/** One tick for each frame: a slow computer would run up to ten of them with nothing drawn between. */
@Mixin(value = Minecraft.class, remap = false)
abstract class TestTicksMixin {
	@ModifyConstant(method = {"runTick", "m_91383_"}, constant = @Constant(intValue = 10))
	private int slashclient$oneTick(int most) {
		return 1;
	}
}

package dev.slash3rss.slashclient.hud.neoforge.test.mixin;

import com.mojang.blaze3d.platform.InputConstants;
import net.fabricmc.fabric.impl.client.gametest.TestInputImpl;
import net.minecraft.client.KeyMapping;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Overwrite;

/** NeoForge has its own KeyMapping.getKey, so the library's accessor of that name cannot be added (neoforge.gradle leaves it out). */
@Mixin(value = TestInputImpl.class, remap = false)
public abstract class TestInputMixin {
	/**
	 * @author SlashClient
	 * @reason the key asked for without the accessor
	 */
	@Overwrite
	private static InputConstants.Key getBoundKey(KeyMapping key, String action) {
		if (key.isUnbound()) throw new AssertionError("Cannot %s binding '%s' because it isn't bound to a key".formatted(action, key.getName()));
		return key.getKey();
	}
}

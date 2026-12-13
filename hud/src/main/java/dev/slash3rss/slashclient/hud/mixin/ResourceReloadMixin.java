package dev.slash3rss.slashclient.hud.mixin;

import net.minecraft.server.packs.resources.ReloadableResourceManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * The game's resources reload (the player switched a resource pack, a server sent its own): what was
 * read from the old textures (the dungeon map's block colours) is read again.
 */
@Mixin(ReloadableResourceManager.class)
abstract class ResourceReloadMixin {
	@Inject(method = "createReload", at = @At("HEAD"))
	private void slashclient$reloading(CallbackInfoReturnable<?> cir) {
		dev.slash3rss.slashclient.hud.skyup.DungeonMap.resourcesReloaded();
	}
}

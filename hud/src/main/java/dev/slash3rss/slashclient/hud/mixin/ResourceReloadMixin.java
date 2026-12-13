package dev.slash3rss.slashclient.hud.mixin;

import net.minecraft.server.packs.resources.ReloadInstance;
import net.minecraft.server.packs.resources.ReloadableResourceManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * The game's resources reload (the player switched a resource pack, a server sent its own): once it is done, what
 * was read from the old textures (the dungeon map's block colours) is read again from the new ones.
 */
@Mixin(ReloadableResourceManager.class)
abstract class ResourceReloadMixin {
	@Inject(method = "createReload", at = @At("RETURN"))
	private void slashclient$reloading(CallbackInfoReturnable<ReloadInstance> cir) {
		// cleared at the end: colours read meanwhile would still come from the old textures
		cir.getReturnValue().done().thenRun(dev.slash3rss.slashclient.hud.skyup.DungeonMap::resourcesReloaded);
	}
}

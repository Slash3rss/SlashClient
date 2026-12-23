package dev.slash3rss.slashclient.hud.mixin;

import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.recipebook.RecipeBookComponent;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;

/** The recipe book's search field: while the player writes in it, our keys stay quiet (InventorySearch.typing). */
@Mixin(RecipeBookComponent.class)
public interface RecipeBookAccessor {
	@Accessor("searchBox")
	EditBox slashclient$searchBox();
}

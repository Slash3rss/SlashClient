package dev.slash3rss.slashclient.hud.neoforge.mixin;

import net.minecraft.client.gui.components.Renderable;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.narration.NarratableEntry;
import net.minecraft.client.gui.screens.Screen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;

import java.util.List;

/** What a window draws, hears and reads out (Screens.getWidgets keeps the three together). */
@Mixin(Screen.class)
public interface ScreenListsAccessor {
	@Accessor("renderables")
	List<Renderable> slashclient$renderables();

	@Accessor("narratables")
	List<NarratableEntry> slashclient$narratables();

	@Accessor("children")
	List<GuiEventListener> slashclient$children();
}

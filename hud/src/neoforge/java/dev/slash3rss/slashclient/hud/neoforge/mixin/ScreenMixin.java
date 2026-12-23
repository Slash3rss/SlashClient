package dev.slash3rss.slashclient.hud.neoforge.mixin;

import dev.slash3rss.slashclient.hud.neoforge.ScreenEvents;
import net.minecraft.client.gui.screens.Screen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;

/** A window carries its own events (ScreenEvents). */
@Mixin(Screen.class)
public abstract class ScreenMixin implements ScreenEvents.Holder {
	@Unique
	private ScreenEvents.Of slashclient$events;

	@Override
	public ScreenEvents.Of slashclient$events() {
		return slashclient$events;
	}

	@Override
	public void slashclient$events(ScreenEvents.Of events) {
		slashclient$events = events;
	}
}

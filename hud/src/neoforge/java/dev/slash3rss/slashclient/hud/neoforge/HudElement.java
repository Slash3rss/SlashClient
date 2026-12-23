package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.GuiGraphicsExtractor;

public interface HudElement {
	void extractRenderState(GuiGraphicsExtractor g, DeltaTracker delta);
}

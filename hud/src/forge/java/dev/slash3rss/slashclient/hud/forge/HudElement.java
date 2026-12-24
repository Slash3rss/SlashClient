package dev.slash3rss.slashclient.hud.forge;

//#if MC >= 1.21.6
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.GuiGraphicsExtractor;

public interface HudElement {
	//#if MC >= 26.4
	void extractRenderState(GuiGraphicsExtractor g);
	//#else
	//$ void extractRenderState(GuiGraphicsExtractor g, DeltaTracker delta);
	//#endif
}
//#endif

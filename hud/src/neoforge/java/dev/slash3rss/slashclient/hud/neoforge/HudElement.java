package dev.slash3rss.slashclient.hud.neoforge;

//#if MC >= 1.21.2
//#if MC < 26.4
//$ import net.minecraft.client.DeltaTracker;
//#endif
import net.minecraft.client.gui.GuiGraphicsExtractor;

public interface HudElement {
	//#if MC >= 26.4
	void extractRenderState(GuiGraphicsExtractor g);
	//#else
	//$ void extractRenderState(GuiGraphicsExtractor g, DeltaTracker delta);
	//#endif
}
//#endif

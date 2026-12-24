package dev.slash3rss.slashclient.hud.mixin;

import net.minecraft.client.gui.screens.ChatScreen;
import org.spongepowered.asm.mixin.Mixin;
//#if MC < 1.21
//$ import net.minecraft.client.gui.screens.Screen;
//$ import net.minecraft.network.chat.Component;
//#endif

/**
 * Before 1.21 the game tells about a released mouse button only the button under the cursor: a chat tab dragged
 * out of its row never heard of it and stayed in the row. Here, as later, the dragged one hears it.
 */
@Mixin(ChatScreen.class)
//#if MC < 1.21
//$ abstract class LegacyChatReleaseMixin extends Screen {
//$ 	private LegacyChatReleaseMixin(Component title) {
//$ 		super(title);
//$ 	}
//$
//$ 	@Override
//$ 	public boolean mouseReleased(double x, double y, int button) {
//$ 		if (button == 0 && isDragging() && getFocused() != null) {
//$ 			setDragging(false);
//$ 			return getFocused().mouseReleased(x, y, button);
//$ 		}
//$ 		return super.mouseReleased(x, y, button);
//$ 	}
//$ }
//#else
abstract class LegacyChatReleaseMixin {}
//#endif

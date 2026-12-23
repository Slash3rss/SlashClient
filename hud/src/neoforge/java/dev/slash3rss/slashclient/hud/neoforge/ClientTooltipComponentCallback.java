package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.gui.screens.inventory.tooltip.ClientTooltipComponent;
import net.minecraft.world.inventory.tooltip.TooltipComponent;

import java.util.Objects;

/** The pictures in tooltips (called from mixin.TooltipPictureMixin): the first listener that knows the data draws it. */
public interface ClientTooltipComponentCallback {
	Event<ClientTooltipComponentCallback> EVENT = new Event<>(all -> data -> all.stream().map(l -> l.getClientComponent(data)).filter(Objects::nonNull).findFirst().orElse(null));

	ClientTooltipComponent getClientComponent(TooltipComponent data);
}

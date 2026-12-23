package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.network.chat.Component;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.TooltipFlag;

import java.util.List;

public interface ItemTooltipCallback {
	Event<ItemTooltipCallback> EVENT = new Event<>(all -> (stack, context, flag, lines) -> all.forEach(l -> l.getTooltip(stack, context, flag, lines)));

	void getTooltip(ItemStack stack, Item.TooltipContext context, TooltipFlag flag, List<Component> lines);
}

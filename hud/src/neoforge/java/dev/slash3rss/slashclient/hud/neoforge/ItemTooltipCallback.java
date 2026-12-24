package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.network.chat.Component;
//#if MC >= 1.20.5
import net.minecraft.world.item.Item;
//#endif
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.TooltipFlag;

import java.util.List;

public interface ItemTooltipCallback {
	//#if MC >= 1.20.5
	Event<ItemTooltipCallback> EVENT = new Event<>(all -> (stack, context, flag, lines) -> all.forEach(l -> l.getTooltip(stack, context, flag, lines)));

	void getTooltip(ItemStack stack, Item.TooltipContext context, TooltipFlag flag, List<Component> lines);
	//#else
	//$ Event<ItemTooltipCallback> EVENT = new Event<>(all -> (stack, flag, lines) -> all.forEach(l -> l.getTooltip(stack, flag, lines)));
	//$
	//$ void getTooltip(ItemStack stack, TooltipFlag flag, List<Component> lines);
	//#endif
}

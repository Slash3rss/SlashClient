package dev.slash3rss.slashclient.hud.inventory;

import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.BlockItem;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Rarity;
import net.minecraft.world.level.block.ShulkerBoxBlock;
import dev.slash3rss.slashclient.hud.Compat;
import dev.slash3rss.slashclient.hud.SlashHud;

/**
 * Drop prevention: Q does not throw away a valuable item in your hand (a tool, weapon or armour,
 * anything enchanted or rare, a shulker box) at the first press; a second press within a moment
 * drops it. Holding Q is one press: the system repeats a held key, and those repeats never count as
 * the second. The drop key's presses are taken before the game handles them, the same in every version.
 * Locked hotbar slots (SlotLock) go further: nothing drops from them at all.
 */
public final class DropGuard {
	private DropGuard() {}

	private static final long AGAIN_MS = 1500;
	private static long armedAt;
	private static int armedSlot = -1;
	/** Whether the key was seen up since the press that asked. */
	private static boolean released;

	/** At the start of each tick, before the game reads the drop key. */
	public static void tick(Minecraft mc) {
		// as of the tick before: a press waiting now that the key is up may still be a held key's last repeat
		boolean letGo = released;
		boolean up = !mc.options.keyDrop.isDown();
		// an opened screen lets go of every key by itself, also one still held
		if (up && Compat.screen(mc) == null) released = true;
		// a locked hotbar slot (SlotLock) never drops at all
		if (SlotLock.tick(mc)) return;
		if (SlashHud.config == null || !SlashHud.config.dropGuard || mc.player == null || Compat.screen(mc) != null) return;
		ItemStack held = mc.player.getMainHandItem();
		if (!valuable(held)) return;
		int slot = mc.player.getInventory().getSelectedSlot();
		long now = System.currentTimeMillis();
		// let go and pressed again in time: this press is the game's, and the item goes
		if (letGo && slot == armedSlot && now - armedAt < AGAIN_MS) return;
		boolean pressed = false;
		while (mc.options.keyDrop.consumeClick()) pressed = true;
		if (!pressed) return;
		armedAt = now;
		released = up;
		armedSlot = slot;
		Compat.overlay(mc, Component.translatable("slashclient-hud.dropGuard.again", held.getHoverName()));
	}

	public static boolean valuable(ItemStack stack) {
		if (stack.isEmpty()) return false;
		if (stack.isDamageableItem() || stack.isEnchanted() || stack.getRarity() != Rarity.COMMON) return true;
		return stack.getItem() instanceof BlockItem block && block.getBlock() instanceof ShulkerBoxBlock;
	}
}

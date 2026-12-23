package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;

/** A block the player broke (called from mixin.BlockBreakMixin). */
public final class ClientPlayerBlockBreakEvents {
	private ClientPlayerBlockBreakEvents() {}

	public static final Event<After> AFTER = new Event<>(all -> (level, player, pos, state) -> all.forEach(l -> l.afterBlockBreak(level, player, pos, state)));

	public interface After {
		void afterBlockBreak(ClientLevel level, LocalPlayer player, BlockPos pos, BlockState state);
	}
}

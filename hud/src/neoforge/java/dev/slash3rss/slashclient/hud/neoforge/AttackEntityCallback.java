package dev.slash3rss.slashclient.hud.neoforge;

import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.Level;
import net.minecraft.world.phys.EntityHitResult;

public interface AttackEntityCallback {
	/** SlashClient only watches the hits: the result changes nothing here. */
	Event<AttackEntityCallback> EVENT = new Event<>(all -> (player, level, hand, entity, hit) -> {
		all.forEach(l -> l.interact(player, level, hand, entity, hit));
		return InteractionResult.PASS;
	});

	InteractionResult interact(Player player, Level level, InteractionHand hand, Entity entity, EntityHitResult hit);
}

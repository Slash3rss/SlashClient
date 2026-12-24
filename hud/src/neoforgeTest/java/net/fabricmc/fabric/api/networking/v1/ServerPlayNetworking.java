package net.fabricmc.fabric.api.networking.v1;

//#if MC >= 26.2
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.server.level.ServerPlayer;
import net.neoforged.neoforge.network.PacketDistributor;

/** How the test library sends its message to the player. */
public final class ServerPlayNetworking {
	private ServerPlayNetworking() {}

	public static void send(ServerPlayer player, CustomPacketPayload payload) {
		PacketDistributor.sendToPlayer(player, payload);
	}
}
//#endif

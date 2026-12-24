package net.fabricmc.fabric.api.client.networking.v1;

//#if MC >= 26.2
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.neoforged.neoforge.client.network.ClientPacketDistributor;

/** How the test library sends its message to the server. */
public final class ClientPlayNetworking {
	private ClientPlayNetworking() {}

	public static void send(CustomPacketPayload payload) {
		ClientPacketDistributor.sendToServer(payload);
	}
}
//#endif

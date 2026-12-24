package dev.slash3rss.slashclient.hud.neoforge.test;

import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
//#if MC >= 26.2
import net.fabricmc.fabric.impl.client.gametest.threading.ThreadingImpl;
import net.fabricmc.fabric.impl.client.gametest.util.GameTestSyncPayload;
import net.minecraft.client.Minecraft;
import net.neoforged.fml.event.lifecycle.FMLClientSetupEvent;
import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;
//#endif

/** Fabric's client gametest library and SlashClient's tests as one NeoForge mod, only for the test game. */
@Mod(value = "slashclient_hud_test", dist = Dist.CLIENT)
public final class SlashTestsNeoForge {
	public SlashTestsNeoForge(IEventBus modBus) {
		// on Linux: NeoForge turns Java to IPv4 once a server list was pinged, and the networking of 1.21.10 and older
		// started only after that opens no server for a test. Started here it knows both kinds of address
		io.netty.channel.epoll.Epoll.isAvailable();
		//#if MC < 1.21.5
		//$ // the settings a test starts with are remembered before NeoForge adds the mods' keys: once more with them
		//$ modBus.addListener(net.neoforged.fml.event.lifecycle.FMLClientSetupEvent.class, e -> e.enqueueWork(() ->
		//$ 	net.fabricmc.fabric.impl.client.gametest.context.ClientGameTestContextImpl.initGameOptions(net.minecraft.client.Minecraft.getInstance().options)));
		//#endif
		//#if MC >= 26.2
		// what the library's own start does on Fabric: NeoForge makes the mods before the game's window
		modBus.addListener(FMLClientSetupEvent.class, e -> ThreadingImpl.unsafeClientInstance = Minecraft.getInstance());
		// the library waits for a message sent to the other side, so both know what the test did
		modBus.addListener(RegisterPayloadHandlersEvent.class, e -> e.registrar("1").optional().playBidirectional(GameTestSyncPayload.TYPE, GameTestSyncPayload.CODEC,
			(payload, context) -> ThreadingImpl.networkSyncReceived = true, (payload, context) -> ThreadingImpl.networkSyncReceived = true));
		//#endif
	}
}

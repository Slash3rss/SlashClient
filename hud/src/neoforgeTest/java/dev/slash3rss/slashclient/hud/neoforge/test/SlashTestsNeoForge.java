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
		//#if MC >= 26.2
		// what the library's own start does on Fabric: NeoForge makes the mods before the game's window
		modBus.addListener(FMLClientSetupEvent.class, e -> ThreadingImpl.unsafeClientInstance = Minecraft.getInstance());
		// the library waits for a message sent to the other side, so both know what the test did
		modBus.addListener(RegisterPayloadHandlersEvent.class, e -> e.registrar("1").optional().playBidirectional(GameTestSyncPayload.TYPE, GameTestSyncPayload.CODEC,
			(payload, context) -> ThreadingImpl.networkSyncReceived = true, (payload, context) -> ThreadingImpl.networkSyncReceived = true));
		//#endif
	}
}

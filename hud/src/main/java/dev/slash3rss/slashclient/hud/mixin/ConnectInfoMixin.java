package dev.slash3rss.slashclient.hud.mixin;

import dev.slash3rss.slashclient.hud.ui.SlashLoading;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.ModifyVariable;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * The server a join is for (its name, address and icon), noted for the loading screen and for
 * "Reconnect" (a refused join goes back to that server, not the one played before). The session
 * renewal in ConnectScreenMixin may hold the join first.
 */
@Mixin(ConnectScreen.class)
abstract class ConnectInfoMixin {
	/** A friend's world is joined as a LAN world, however the player got here (the game started right into it by the launcher too). */
	@ModifyVariable(method = "startConnecting", at = @At("HEAD"), argsOnly = true)
	private static ServerData slashclient$friendWorld(ServerData data) {
		return dev.slash3rss.slashclient.hud.social.LanWorlds.asLan(data);
	}

	//#if MC >= 1.20.5
	@Inject(method = "startConnecting", at = @At("HEAD"))
	private static void slashclient$note(Screen parent, Minecraft mc, ServerAddress address, ServerData data, boolean quickPlay,
			net.minecraft.client.multiplayer.TransferState transfer, CallbackInfo ci) {
		SlashLoading.joining(data, address);
		dev.slash3rss.slashclient.hud.servers.Reconnect.connecting(data);
	}
	//#else
	//$ @Inject(method = "startConnecting", at = @At("HEAD"))
	//$ private static void slashclient$note(Screen parent, Minecraft mc, ServerAddress address, ServerData data, boolean quickPlay, CallbackInfo ci) {
	//$ 	SlashLoading.joining(data, address);
	//$ 	dev.slash3rss.slashclient.hud.servers.Reconnect.connecting(data);
	//$ }
	//#endif
}

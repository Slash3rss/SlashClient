package dev.slash3rss.slashclient.hud.neoforge.mixin;

import dev.slash3rss.slashclient.hud.neoforge.ClientSendMessageEvents;
import net.minecraft.client.multiplayer.ClientPacketListener;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Messages and commands the player sends: NeoForge has no event for commands, and both go through the same way here. */
@Mixin(ClientPacketListener.class)
public abstract class SendMessageMixin {
	@Inject(method = "sendChat", at = @At("HEAD"), cancellable = true)
	private void slashclient$chat(String text, CallbackInfo ci) {
		if (ClientSendMessageEvents.ALLOW_CHAT.invoker().allow(text)) ClientSendMessageEvents.CHAT.invoker().sent(text);
		else ci.cancel();
	}

	@Inject(method = "sendCommand", at = @At("HEAD"), cancellable = true)
	private void slashclient$command(String text, CallbackInfo ci) {
		if (ClientSendMessageEvents.ALLOW_COMMAND.invoker().allow(text)) ClientSendMessageEvents.COMMAND.invoker().sent(text);
		else ci.cancel();
	}
}

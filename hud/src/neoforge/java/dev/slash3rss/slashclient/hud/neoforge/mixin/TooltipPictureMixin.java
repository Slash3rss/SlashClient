package dev.slash3rss.slashclient.hud.neoforge.mixin;

import dev.slash3rss.slashclient.hud.neoforge.ClientTooltipComponentCallback;
import net.minecraft.client.gui.screens.inventory.tooltip.ClientTooltipComponent;
import net.minecraft.world.inventory.tooltip.TooltipComponent;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** The pictures in tooltips: NeoForge's event wants a list of classes up front, the shared code decides by the data. */
@Mixin(ClientTooltipComponent.class)
public interface TooltipPictureMixin {
	@Inject(method = "create(Lnet/minecraft/world/inventory/tooltip/TooltipComponent;)Lnet/minecraft/client/gui/screens/inventory/tooltip/ClientTooltipComponent;", at = @At("HEAD"), cancellable = true)
	private static void slashclient$picture(TooltipComponent data, CallbackInfoReturnable<ClientTooltipComponent> cir) {
		ClientTooltipComponent ours = ClientTooltipComponentCallback.EVENT.invoker().getClientComponent(data);
		if (ours != null) cir.setReturnValue(ours);
	}
}

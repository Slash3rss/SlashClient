package dev.slash3rss.slashclient.hud.mixin;

import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
import dev.slash3rss.slashclient.hud.SlashHud;
import dev.slash3rss.slashclient.hud.benchmark.BenchScene;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.world.level.Level;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Weather off (only for us): the client's world gives a level of no rain and no thunder, which is all
 * that the drawing asks for, so the rain, the snow, their sound, the splashes and the darker sky stay
 * away. The game's rules ask whether it rains instead, and are told the truth: a trident with Riptide
 * still launches in the rain. The server's world is left be.
 */
@Mixin(Level.class)
abstract class WeatherMixin {
	@Shadow
	protected float rainLevel;
	@Shadow
	protected float thunderLevel;

	@Inject(method = "getRainLevel", at = @At("HEAD"), cancellable = true)
	private void slashclient$noRain(float delta, CallbackInfoReturnable<Float> cir) {
		if (off()) cir.setReturnValue(0f);
	}

	@Inject(method = "getThunderLevel", at = @At("HEAD"), cancellable = true)
	private void slashclient$noThunder(float delta, CallbackInfoReturnable<Float> cir) {
		if (off()) cir.setReturnValue(0f);
	}

	@ModifyExpressionValue(method = "isRaining", at = @At(value = "INVOKE", target = "Lnet/minecraft/world/level/Level;getRainLevel(F)F"))
	private float slashclient$realRain(float level) {
		return off() && !BenchScene.active() ? rainLevel : level;
	}

	@ModifyExpressionValue(method = "isThundering", at = @At(value = "INVOKE", target = "Lnet/minecraft/world/level/Level;getThunderLevel(F)F"))
	private float slashclient$realThunder(float level) {
		return off() && !BenchScene.active() ? thunderLevel * rainLevel : level;
	}

	private boolean off() {
		return (Object) this instanceof ClientLevel && (SlashHud.config != null && SlashHud.config.weatherOff || BenchScene.active());
	}
}

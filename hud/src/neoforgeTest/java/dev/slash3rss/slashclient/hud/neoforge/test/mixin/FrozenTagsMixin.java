package dev.slash3rss.slashclient.hud.neoforge.test.mixin;

import net.minecraft.core.MappedRegistry;
import org.spongepowered.asm.mixin.Mixin;
//#if MC >= 26.2
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.llamalad7.mixinextras.sugar.Share;
import com.llamalad7.mixinextras.sugar.ref.LocalBooleanRef;
import net.minecraft.core.Registry;
import org.objectweb.asm.Opcodes;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Coerce;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;
//#endif

/** A test's own server freezes the registries this game already froze: their tags stay (NeoForge clears them from 26.2 on). */
@Mixin(MappedRegistry.class)
public abstract class FrozenTagsMixin<T> {
	//#if MC >= 26.2
	@WrapOperation(method = "freeze", at = @At(value = "INVOKE", target = "Lnet/minecraft/core/MappedRegistry$TagSet;isBound()Z"))
	private boolean slashclient$bound(@Coerce Object tags, Operation<Boolean> original, @Share("bound") LocalBooleanRef bound) {
		boolean is = original.call(tags);
		bound.set(is);
		return is;
	}

	@SuppressWarnings("unchecked")
	@Inject(method = "freeze", at = @At(value = "FIELD", target = "Lnet/minecraft/core/MappedRegistry;frozenTags:Ljava/util/Map;", opcode = Opcodes.GETFIELD, ordinal = 0), cancellable = true)
	private void slashclient$keep(CallbackInfoReturnable<Registry<T>> cir, @Share("bound") LocalBooleanRef bound) {
		if (bound.get()) cir.setReturnValue((Registry<T>) this);
	}
	//#endif
}

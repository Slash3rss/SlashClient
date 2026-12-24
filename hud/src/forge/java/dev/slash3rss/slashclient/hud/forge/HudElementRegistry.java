package dev.slash3rss.slashclient.hud.forge;

//#if MC >= 1.21.2
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.resources.Identifier;
//#if MC < 1.21.6
//$ import dev.slash3rss.slashclient.hud.compat.HudElement;
//#endif

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/** The HUD's parts around the game's own: Forge draws those through the game's methods, wrapped in mixin.GuiMixin. */
public final class HudElementRegistry {
	private HudElementRegistry() {}

	private static final Map<Identifier, List<Function<HudElement, HudElement>>> REPLACED = new HashMap<>();
	private static final Map<Identifier, List<HudElement>> BEFORE = new HashMap<>();
	private static final Map<Identifier, List<HudElement>> AFTER = new HashMap<>();

	public static void replaceElement(Identifier id, Function<HudElement, HudElement> replace) {
		REPLACED.computeIfAbsent(id, k -> new ArrayList<>()).add(replace);
	}

	public static void attachElementBefore(Identifier before, Identifier id, HudElement element) {
		BEFORE.computeIfAbsent(before, k -> new ArrayList<>()).add(element);
	}

	public static void attachElementAfter(Identifier after, Identifier id, HudElement element) {
		AFTER.computeIfAbsent(after, k -> new ArrayList<>()).add(element);
	}

	/** Draws the game's part `id` (drawn by `vanilla`) with what was attached to it and its replacements. */
	public static void render(Identifier id, GuiGraphicsExtractor g, DeltaTracker delta, HudElement vanilla) {
		for (HudElement e : BEFORE.getOrDefault(id, List.of())) e.extractRenderState(g, delta);
		HudElement element = vanilla;
		for (Function<HudElement, HudElement> replace : REPLACED.getOrDefault(id, List.of())) element = replace.apply(element);
		element.extractRenderState(g, delta);
		for (HudElement e : AFTER.getOrDefault(id, List.of())) e.extractRenderState(g, delta);
	}
}
//#endif

package dev.slash3rss.slashclient.hud.neoforge;

//#if MC >= 1.21.2
import dev.slash3rss.slashclient.hud.Compat;
import net.minecraft.client.Minecraft;
import net.minecraft.resources.Identifier;
import net.neoforged.neoforge.client.event.RegisterGuiLayersEvent;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.Function;

/** The HUD's parts put among NeoForge's GUI layers, in the order they were asked for. */
public final class HudElementRegistry {
	private HudElementRegistry() {}

	private static final List<Consumer<RegisterGuiLayersEvent>> CHANGES = new ArrayList<>();

	public static void replaceElement(Identifier id, Function<HudElement, HudElement> replace) {
		CHANGES.add(e -> e.wrapLayer(id, old -> shown(replace.apply(old::render), old::render)::extractRenderState));
	}

	public static void attachElementBefore(Identifier before, Identifier id, HudElement element) {
		CHANGES.add(e -> e.registerBelow(before, id, shown(element, null)::extractRenderState));
	}

	public static void attachElementAfter(Identifier after, Identifier id, HudElement element) {
		CHANGES.add(e -> e.registerAbove(after, id, shown(element, null)::extractRenderState));
	}

	/**
	 * Ours while the HUD shows; hidden with F1, only what the game had there (null: nothing). NeoForge calls every
	 * layer then too, and leaves it to the game's own ones not to draw; Fabric does not call them.
	 */
	private static HudElement shown(HudElement ours, HudElement hidden) {
		return (g, delta) -> {
			HudElement now = Compat.hudHidden(Minecraft.getInstance()) ? hidden : ours;
			if (now != null) now.extractRenderState(g, delta);
		};
	}

	static void register(RegisterGuiLayersEvent e) {
		CHANGES.forEach(c -> c.accept(e));
	}
}
//#endif

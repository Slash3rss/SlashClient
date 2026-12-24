package dev.slash3rss.slashclient.hud.neoforge;

//#if MC >= 1.21.2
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
		CHANGES.add(e -> e.wrapLayer(id, old -> replace.apply(old::render)::extractRenderState));
	}

	public static void attachElementBefore(Identifier before, Identifier id, HudElement element) {
		CHANGES.add(e -> e.registerBelow(before, id, element::extractRenderState));
	}

	public static void attachElementAfter(Identifier after, Identifier id, HudElement element) {
		CHANGES.add(e -> e.registerAbove(after, id, element::extractRenderState));
	}

	static void register(RegisterGuiLayersEvent e) {
		CHANGES.forEach(c -> c.accept(e));
	}
}
//#endif

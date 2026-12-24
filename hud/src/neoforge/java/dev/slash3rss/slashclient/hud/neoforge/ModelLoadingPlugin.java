package dev.slash3rss.slashclient.hud.neoforge;

//#if MC < 1.21.4
//$ import net.minecraft.resources.Identifier;
//$ import net.neoforged.neoforge.client.event.ModelEvent;
//$
//$ import java.util.ArrayList;
//$ import java.util.Collection;
//$ import java.util.List;
//$ import java.util.function.Consumer;
//$
//$ /** Models loaded with the game's own, for held item skins before item models. */
//$ public final class ModelLoadingPlugin {
//$ 	private ModelLoadingPlugin() {}
//$
//$ 	private static final List<Consumer<Context>> PLUGINS = new ArrayList<>();
//$
//$ 	public static void register(Consumer<Context> plugin) {
//$ 		PLUGINS.add(plugin);
//$ 	}
//$
//$ 	static void models(ModelEvent.RegisterAdditional e) {
//#if MC >= 1.21
//$ 		Context context = ids -> ids.forEach(id -> e.register(net.minecraft.client.resources.model.ModelResourceLocation.standalone(id)));
//#else
//$ 		Context context = ids -> ids.forEach(e::register);
//#endif
//$ 		PLUGINS.forEach(p -> p.accept(context));
//$ 	}
//$
//$ 	public interface Context {
//$ 		void addModels(Collection<Identifier> ids);
//$ 	}
//$ }
//#endif

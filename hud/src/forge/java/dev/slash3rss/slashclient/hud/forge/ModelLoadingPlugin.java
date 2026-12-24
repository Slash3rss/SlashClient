package dev.slash3rss.slashclient.hud.forge;

//#if MC < 1.21.4
//$ import net.minecraft.resources.ResourceLocation;
//$ import net.minecraftforge.client.event.ModelEvent;
//$
//$ import java.util.ArrayList;
//$ import java.util.Collection;
//$ import java.util.List;
//$
//$ /** Models loaded with the game's own, by their names (HeldSkins). */
//$ public interface ModelLoadingPlugin {
//$ 	List<ModelLoadingPlugin> ALL = new ArrayList<>();
//$
//$ 	void onInitializeModelLoader(Context context);
//$
//$ 	static void register(ModelLoadingPlugin plugin) {
//$ 		ALL.add(plugin);
//$ 	}
//$
//$ 	static void register(ModelEvent.RegisterAdditional e) {
//#if MC >= 1.21
//$ 		// under the name HeldSkins asks for: the game keeps no models by a plain path there
//$ 		ALL.forEach(p -> p.onInitializeModelLoader(ids -> ids.forEach(id -> e.register(new net.minecraft.client.resources.model.ModelResourceLocation(id, "inventory")))));
//#else
//$ 		ALL.forEach(p -> p.onInitializeModelLoader(ids -> ids.forEach(e::register)));
//#endif
//$ 	}
//$
//$ 	interface Context {
//$ 		void addModels(Collection<ResourceLocation> ids);
//$ 	}
//$ }
//#endif

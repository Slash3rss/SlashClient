//#if MC >= 26.4
package dev.slash3rss.slashclient.hud.compat;

import com.mojang.blaze3d.platform.NativeImage;
import com.mojang.blaze3d.systems.RenderSystem;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Supplier;
import net.minecraft.client.renderer.texture.ExternalTextureProvider;
import net.minecraft.client.renderer.texture.TextureHandle;
import net.minecraft.client.renderer.texture.TextureManager;
import net.minecraft.client.renderer.texture.TextureProvider;
import net.minecraft.client.renderer.texture.TextureResources;
import net.minecraft.resources.Identifier;

/**
 * 26.4 dropped DynamicTexture (a picture held in memory and drawn by name): this one keeps its calls for the
 * shared code. The game's texture manager no longer frees such pictures itself, so registering and releasing
 * go through here (versions/26.4.properties points the calls at it) and the old one under a name is closed.
 */
public class DynamicTexture implements TextureProvider<ExternalTextureProvider.ExternalTexture, TextureHandle>, AutoCloseable {
	private static final Map<Identifier, DynamicTexture> registered = new HashMap<>();

	private final NativeImage pixels;
	private final TextureResources resources;
	private boolean closed;

	public DynamicTexture(Supplier<String> label, NativeImage image) {
		pixels = image;
		resources = TextureResources.from2dImage(label, image);
	}

	public NativeImage getPixels() {
		return pixels;
	}

	public void upload() {
		if (!closed) pixels.writeToGpuTexture(RenderSystem.getDevice().createCommandEncoder(), resources.texture());
	}

	@Override
	public void close() {
		if (closed) return;
		closed = true;
		resources.close();
		pixels.close();
	}

	public static void register(TextureManager manager, Identifier id, DynamicTexture texture) {
		manager.registerProvider(id, texture);
		DynamicTexture old = registered.put(id, texture);
		if (old != null && old != texture) old.close();
	}

	public static void release(TextureManager manager, Identifier id) {
		manager.release(id);
		DynamicTexture old = registered.remove(id);
		if (old != null) old.close();
	}

	// the texture manager's side: the picture is already on the graphics card, and a resource reload keeps it
	@Override
	public ExternalTextureProvider.ExternalTexture prepareState(net.minecraft.server.packs.resources.ResourceManager manager, Identifier id) {
		return new ExternalTextureProvider.ExternalTexture(resources);
	}

	@Override
	public ExternalTextureProvider.ExternalTexture missingState() {
		return new ExternalTextureProvider.ExternalTexture(resources);
	}

	@Override
	public TextureHandle createTexture(ExternalTextureProvider.ExternalTexture state, Identifier id) {
		return state.handle();
	}

	@Override
	public void dumpContents(Identifier id, Path dir, TextureHandle handle) {
		resources.dumpContents(id, dir);
	}

	@Override
	public void releaseTexture(TextureHandle handle) {
	}
}
//#endif

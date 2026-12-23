package dev.slash3rss.slashclient.hud.neoforge;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.KeyMapping;
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;

import java.util.ArrayList;
import java.util.List;

public final class KeyMappingHelper {
	private KeyMappingHelper() {}

	private static final List<KeyMapping> KEYS = new ArrayList<>();

	public static KeyMapping registerKeyMapping(KeyMapping key) {
		KEYS.add(key);
		return key;
	}

	public static InputConstants.Key getBoundKeyOf(KeyMapping key) {
		return key.getKey();
	}

	static void register(RegisterKeyMappingsEvent e) {
		KEYS.forEach(e::register);
	}
}

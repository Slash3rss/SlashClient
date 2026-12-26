package dev.slash3rss.slashclient.hud.test;

import dev.slash3rss.slashclient.hud.config.HudConfig;
import dev.slash3rss.slashclient.hud.servers.KeptPacks;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;

/**
 * The player's files kept safe: a broken settings file kept aside instead of written over with the defaults,
 * and a kept server pack never read past its limit (an endless one stops, leaving nothing). No world needed.
 */
public class GameSafeFiles implements FabricClientGameTest {
	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		// cut short, and with a number too big for its field (read as infinity, which no save can write)
		for (String broken : new String[] { "{\"modules\": {", "{\"modules\": {\"fps\": {\"ax\": 1e40}}}" }) {
			String config = context.computeOnClient(mc -> {
				try {
					return HudConfig.unreadableForTest(broken);
				} catch (Exception e) {
					return e.toString();
				}
			});
			if (!config.equals("true,1," + broken + ",true,false")) throw new AssertionError("A broken settings file not kept aside: " + config);
		}
		String pack = context.computeOnClient(mc -> {
			try {
				java.nio.file.Path dir = java.nio.file.Files.createTempDirectory("slash-packs");
				String out = KeptPacks.saveForTest(dir);
				java.nio.file.Files.deleteIfExists(dir);
				return out;
			} catch (Exception e) {
				return e.toString();
			}
		});
		// the small one: "pack", 4 bytes, and its SHA-1
		if (!pack.equals("pack over 1 MB,false," + sha1("pack") + ",4"))
			throw new AssertionError("A kept pack read past its limit: " + pack);
	}

	private static String sha1(String s) {
		try {
			return java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-1").digest(s.getBytes()));
		} catch (Exception e) {
			throw new IllegalStateException(e);
		}
	}
}

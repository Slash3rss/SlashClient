package net.fabricmc.fabric.api.client.gametest.v1.context;

/** The player's side of an open world. */
public final class TestClientWorldContext {
	private final ClientGameTestContext context;

	public TestClientWorldContext(ClientGameTestContext context) {
		this.context = context;
	}

	/** Everything around is there and drawn. */
	public int waitForChunksRender() {
		//#if MC >= 26.2
		return context.waitFor(mc -> mc.levelExtractor.countRenderedSections() > 0 && mc.levelRenderer.hasRenderedAllSections(), 600);
		//#elif MC >= 1.20.2
		//$ return context.waitFor(mc -> mc.levelRenderer.countRenderedSections() > 0 && mc.levelRenderer.hasRenderedAllSections(), 600);
		//#else
		//$ return context.waitFor(mc -> mc.levelRenderer.countRenderedChunks() > 0 && mc.levelRenderer.hasRenderedAllChunks(), 600);
		//#endif
	}
}

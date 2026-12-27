package dev.slash3rss.slashclient.hud.test;

import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
//#if MC >= 26.3
//#if MC >= 26.3
import dev.slash3rss.slashclient.hud.skyup.SkyCaseTestHooks;
//#endif
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;
//#endif

/**
 * SkyUp's case counter (26.3 only), with the real rewards of the owner's GUI dumps: wins from the
 * chat told to their case by the reward (one case gives it), by the case looked at last (more give
 * it) or left unassigned; preview windows updating what a case gives (a reward gone from it keeps
 * its wins, Platinum's two pages replace only once both were seen); a new case from its window;
 * the counts saved; then the HUD module and the detail window.
 */
public class GameSkyCase implements FabricClientGameTest {
	//#if MC >= 26.3
	/** Górniczy's preview without "Krzemień" (as if SkyUp took it out). */
	private static final String[] GORNICZY = {
		"minecraft:quartz|♦ Klejnot klucznika ♦|1", "minecraft:paper|Kask Górnika|1", "minecraft:copper_ingot|Sztabka miedzi|1", "minecraft:experience_bottle|5x Zaklęta butelka|5",
		"minecraft:experience_bottle|7x Zaklęta butelka|7", "minecraft:experience_bottle|9x Zaklęta butelka|9", "minecraft:experience_bottle|11x Zaklęta butelka|11", "minecraft:experience_bottle|13x Zaklęta butelka|13",
		"minecraft:cobblestone|64x Bruk|64", "minecraft:iron_ingot|Sztabka żelaza|1", "minecraft:iron_ingot|2x Sztabka żelaza|2", "minecraft:iron_ingot|3x Sztabka żelaza|3",
		"minecraft:iron_ingot|4x Sztabka żelaza|4", "minecraft:iron_ingot|5x Sztabka żelaza|5", "minecraft:gold_ingot|Sztabka złota|1", "minecraft:gold_ingot|2x Sztabka złota|2",
		"minecraft:gold_ingot|3x Sztabka złota|3", "minecraft:gold_ingot|4x Sztabka złota|4", "minecraft:gold_ingot|5x Sztabka złota|5", "minecraft:diamond|Diament|1",
		"minecraft:diamond|2x Diament|2", "minecraft:diamond|3x Diament|3", "minecraft:diamond|4x Diament|4", "minecraft:diamond|5x Diament|5",
		"minecraft:emerald|Szmaragd|1", "minecraft:emerald|2x Szmaragd|2", "minecraft:emerald|3x Szmaragd|3", "minecraft:emerald|4x Szmaragd|4",
		"minecraft:emerald|5x Szmaragd|5", "minecraft:redstone|Sproszkowany redstone|1", "minecraft:redstone|2x Sproszkowany redstone|2", "minecraft:redstone|3x Sproszkowany redstone|3",
		"minecraft:redstone|4x Sproszkowany redstone|4", "minecraft:redstone|5x Sproszkowany redstone|5", "minecraft:torch|16x Pochodnia|16" };
	private static final String[] LOWIECKI = {
		"minecraft:quartz|♦ Klejnot klucznika ♦|1", "minecraft:paper|Bandana Łowcy|1", "minecraft:potion|Specjał Awanturnika|1", "minecraft:potion|Wywar Topornika|1",
		"minecraft:potion|Mikstura Knura|1", "minecraft:splash_potion|Dekot Arcylisza|1", "minecraft:potion|Wsparcie Komandosa|1", "minecraft:splash_potion|Jad Tarantuli|1",
		"minecraft:gold_ingot|5x Sztabka złota|5", "minecraft:diamond|Diament|1", "minecraft:diamond|2x Diament|2", "minecraft:diamond|3x Diament|3",
		"minecraft:diamond|4x Diament|4", "minecraft:honey_bottle|Butelka miodu|1", "minecraft:honey_bottle|3x Butelka miodu|3", "minecraft:honey_bottle|5x Butelka miodu|5",
		"minecraft:cooked_beef|2x Pieczona wołowina|2", "minecraft:cooked_beef|3x Pieczona wołowina|3", "minecraft:rabbit_foot|Królicza łapka|1", "minecraft:rabbit_foot|3x Królicza łapka|3",
		"minecraft:ender_pearl|Enderperła|1", "minecraft:ender_pearl|2x Enderperła|2", "minecraft:ender_pearl|3x Enderperła|3", "minecraft:ender_pearl|4x Enderperła|4",
		"minecraft:ender_pearl|5x Enderperła|5", "minecraft:spider_eye|4x Oko pająka|4", "minecraft:blaze_rod|8x Płomienna różdżka|8", "minecraft:shield|Tarcza|1",
		"minecraft:totem_of_undying|Totem nieśmiertelności|1", "minecraft:experience_bottle|6x Zaklęta butelka|6", "minecraft:experience_bottle|7x Zaklęta butelka|7", "minecraft:experience_bottle|8x Zaklęta butelka|8",
		"minecraft:experience_bottle|9x Zaklęta butelka|9", "minecraft:experience_bottle|10x Zaklęta butelka|10", "minecraft:experience_bottle|11x Zaklęta butelka|11", "minecraft:experience_bottle|12x Zaklęta butelka|12" };
	/** Platinum's first page, whole and without "Blok redstone"; its second without "Siodło". */
	private static final String[] PLATINUM_1 = {
		"minecraft:player_head|Klucz do Elementium SkyCase|1", "minecraft:quartz|♦ Wzmocniony klejnot klucznika ♦|1", "minecraft:experience_bottle|5x Zaklęta butelka|5", "minecraft:experience_bottle|15x Zaklęta butelka|15",
		"minecraft:experience_bottle|25x Zaklęta butelka|25", "minecraft:experience_bottle|35x Zaklęta butelka|35", "minecraft:experience_bottle|45x Zaklęta butelka|45", "minecraft:experience_bottle|55x Zaklęta butelka|55",
		"minecraft:experience_bottle|64x Zaklęta butelka|64", "minecraft:emerald_block|Blok szmaragdu|1", "minecraft:emerald_block|2x Blok szmaragdu|2", "minecraft:emerald_block|3x Blok szmaragdu|3",
		"minecraft:emerald_block|4x Blok szmaragdu|4", "minecraft:emerald_block|5x Blok szmaragdu|5", "minecraft:gold_block|Blok złota|1", "minecraft:gold_block|2x Blok złota|2",
		"minecraft:gold_block|3x Blok złota|3", "minecraft:gold_block|4x Blok złota|4", "minecraft:gold_block|5x Blok złota|5", "minecraft:gold_block|6x Blok złota|6",
		"minecraft:gold_block|7x Blok złota|7", "minecraft:iron_block|Blok żelaza|1", "minecraft:iron_block|2x Blok żelaza|2", "minecraft:iron_block|3x Blok żelaza|3",
		"minecraft:iron_block|4x Blok żelaza|4", "minecraft:iron_block|5x Blok żelaza|5", "minecraft:iron_block|6x Blok żelaza|6", "minecraft:redstone_block|Blok redstone|1",
		"minecraft:redstone_block|2x Blok redstone|2", "minecraft:redstone_block|3x Blok redstone|3", "minecraft:redstone_block|4x Blok redstone|4", "minecraft:amethyst_shard|8x Odłamek ametystu|8",
		"minecraft:amethyst_shard|10x Odłamek ametystu|10", "minecraft:amethyst_shard|12x Odłamek ametystu|12", "minecraft:amethyst_shard|14x Odłamek ametystu|14", "minecraft:amethyst_shard|16x Odłamek ametystu|16" };
	private static final String[] PLATINUM_1_LESS = {
		"minecraft:player_head|Klucz do Elementium SkyCase|1", "minecraft:quartz|♦ Wzmocniony klejnot klucznika ♦|1", "minecraft:experience_bottle|5x Zaklęta butelka|5", "minecraft:experience_bottle|15x Zaklęta butelka|15",
		"minecraft:experience_bottle|25x Zaklęta butelka|25", "minecraft:experience_bottle|35x Zaklęta butelka|35", "minecraft:experience_bottle|45x Zaklęta butelka|45", "minecraft:experience_bottle|55x Zaklęta butelka|55",
		"minecraft:experience_bottle|64x Zaklęta butelka|64", "minecraft:emerald_block|Blok szmaragdu|1", "minecraft:emerald_block|2x Blok szmaragdu|2", "minecraft:emerald_block|3x Blok szmaragdu|3",
		"minecraft:emerald_block|4x Blok szmaragdu|4", "minecraft:emerald_block|5x Blok szmaragdu|5", "minecraft:gold_block|Blok złota|1", "minecraft:gold_block|2x Blok złota|2",
		"minecraft:gold_block|3x Blok złota|3", "minecraft:gold_block|4x Blok złota|4", "minecraft:gold_block|5x Blok złota|5", "minecraft:gold_block|6x Blok złota|6",
		"minecraft:gold_block|7x Blok złota|7", "minecraft:iron_block|Blok żelaza|1", "minecraft:iron_block|2x Blok żelaza|2", "minecraft:iron_block|3x Blok żelaza|3",
		"minecraft:iron_block|4x Blok żelaza|4", "minecraft:iron_block|5x Blok żelaza|5", "minecraft:iron_block|6x Blok żelaza|6", "minecraft:redstone_block|2x Blok redstone|2",
		"minecraft:redstone_block|3x Blok redstone|3", "minecraft:redstone_block|4x Blok redstone|4", "minecraft:amethyst_shard|8x Odłamek ametystu|8", "minecraft:amethyst_shard|10x Odłamek ametystu|10",
		"minecraft:amethyst_shard|12x Odłamek ametystu|12", "minecraft:amethyst_shard|14x Odłamek ametystu|14", "minecraft:amethyst_shard|16x Odłamek ametystu|16" };
	private static final String[] PLATINUM_2 = {
		"minecraft:dirt|10x Ziemia|10", "minecraft:dirt|15x Ziemia|15", "minecraft:dirt|20x Ziemia|20", "minecraft:dirt|25x Ziemia|25",
		"minecraft:dirt|30x Ziemia|30", "minecraft:grass_block|10x Blok trawy|10", "minecraft:grass_block|15x Blok trawy|15", "minecraft:grass_block|20x Blok trawy|20",
		"minecraft:grass_block|25x Blok trawy|25", "minecraft:sand|10x Piasek|10", "minecraft:sand|20x Piasek|20", "minecraft:sand|30x Piasek|30",
		"minecraft:gravel|10x Żwir|10", "minecraft:gravel|20x Żwir|20", "minecraft:gravel|30x Żwir|30", "minecraft:totem_of_undying|Totem nieśmiertelności|1",
		"minecraft:enchanted_book|Zaklęta książka (Naprawa I)|1", "minecraft:enchanted_book|Zaklęta książka (Wydajność IV)|1", "minecraft:enchanted_book|Zaklęta książka (Wydajność V)|1", "minecraft:enchanted_book|Zaklęta książka (Niezniszczalność III)|1",
		"minecraft:enchanted_book|Zaklęta książka (Szczęście III)|1", "minecraft:enchanted_book|Zaklęta książka (Ochrona IV)|1", "minecraft:enchanted_book|Zaklęta książka (Ostrość IV)|1", "minecraft:enchanted_book|Zaklęta książka (Ostrość V)|1",
		"minecraft:enchanted_book|Zaklęta książka (Zaklęty ogień II)|1", "minecraft:enchanted_book|Zaklęta książka (Jedwabny dotyk I)|1" };
	//#endif

	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		//#if MC >= 26.3
		// the test ends on the game's own title screen
		context.runOnClient(mc -> dev.slash3rss.slashclient.hud.testing.TestHooks.vanillaMenu());
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(40);
			world.getServer().runCommand("time set 6000");
			context.runOnClient(mc -> SkyCaseTestHooks.reset());
			// the rewards' looks are built in: the model of a skin, a key's head, a plain item
			String looks = context.computeOnClient(mc -> SkyCaseTestHooks.builtInLook("Karambit") + " | " + SkyCaseTestHooks.builtInLook("Klucz do Elementium SkyCase")
				+ " | " + SkyCaseTestHooks.builtInLook("10x Ziemia"));
			if (!looks.equals("minecraft:diamond_sword [10001.0] | minecraft:player_head [10201.0] head | minecraft:dirt -"))
				throw new AssertionError("Built-in looks: " + looks);
			// the line as SkyUp writes it (with "&" codes), the count kept in the name, the decorations off
			parsed(context, "&6&lSkyCase &8&l» &e&aWygrano: &e5x Zaklęta butelka&a!", "5x Zaklęta butelka");
			parsed(context, "SkyCase » Wygrano: :: Karambit ::!", "Karambit");
			parsed(context, "SkyCase » Wygrano: ♦ Klejnot klucznika ♦!", "Klejnot klucznika");
			parsed(context, "SkyCase » Wygrano: Diament x4!", "4x Diament");
			parsed(context, "Wędkarstwo » Wyłowiono: Sum!", "null");
			// a player writing SkyUp's line in the chat wins nothing
			parsed(context, "Gracz: SkyCase » Wygrano: Bilion!", "null");

			// a reward only Górniczy gives, then ones more cases give: Górniczy's too, it was opened just now
			for (String r : new String[] { "Kask Górnika", "Diament", "Krzemień", "5x Zaklęta butelka", "13x Zaklęta butelka" }) context.runOnClient(mc -> SkyCaseTestHooks.win(r));
			// long after: "4x Diament" (Górniczy, Łowiecki, Czarodziejski) and the totem (Platinum, Łowiecki) are no case's
			context.runOnClient(mc -> SkyCaseTestHooks.forget());
			context.runOnClient(mc -> SkyCaseTestHooks.win("4x Diament"));
			context.runOnClient(mc -> SkyCaseTestHooks.win("Totem nieśmiertelności"));
			// Elementium's ":: Karambit ::", Drwalski's hat and then the key gem every job case gives
			context.runOnClient(mc -> SkyCaseTestHooks.win(":: Karambit ::"));
			context.runOnClient(mc -> SkyCaseTestHooks.win("Czapka Drwala"));
			context.runOnClient(mc -> SkyCaseTestHooks.win("♦ Klejnot klucznika ♦"));
			// Łowiecki's preview looked at: a diamond after it is Łowiecki's
			context.runOnClient(mc -> SkyCaseTestHooks.forget());
			context.runOnClient(mc -> SkyCaseTestHooks.preview("Łowiecki SkyCase", false, false, LOWIECKI));
			context.waitTicks(12);
			context.setScreen(() -> null);
			context.runOnClient(mc -> SkyCaseTestHooks.win("Diament"));
			// on another server nothing is counted
			context.runOnClient(mc -> SkyCaseTestHooks.onSkyUp(false));
			context.runOnClient(mc -> SkyCaseTestHooks.win("Kask Górnika"));
			context.runOnClient(mc -> SkyCaseTestHooks.onSkyUp(true));
			String counted = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
			check(counted.contains("Górniczy: 5/5 {Kask Górnika=1, Diament=1, Krzemień=1, 5x Zaklęta butelka=1, 13x Zaklęta butelka=1}"), "Górniczy", counted);
			check(counted.contains("?: 2/2 {4x Diament=1, Totem nieśmiertelności=1}"), "unassigned", counted);
			check(counted.contains("Elementium: 1/1 {Karambit=1}"), "Elementium", counted);
			check(counted.contains("Drwalski: 2/2 {Czapka Drwala=1, Klejnot klucznika=1}"), "Drwalski with the gem", counted);
			check(counted.contains("Łowiecki: 1/1 {Diament=1}"), "Łowiecki after its preview", counted);

			// Górniczy's preview without "Krzemień": gone from what it gives, its win kept (the title with
			// SkyUp's resource pack characters before it, as the server sends it)
			context.runOnClient(mc -> SkyCaseTestHooks.preview("\ue001\ue082\ue002Górniczy SkyCase", false, false, GORNICZY));
			context.waitTicks(12);
			context.setScreen(() -> null);
			String pool = context.computeOnClient(mc -> SkyCaseTestHooks.pool("Górniczy"));
			check(!has(pool, "Krzemień") && pool.startsWith("Klejnot klucznika|Kask Górnika|Sztabka miedzi|5x Zaklęta butelka") && pool.split("\\|").length == 35, "Górniczy's pool", pool);
			String rows = context.computeOnClient(mc -> SkyCaseTestHooks.rewards("Górniczy", false));
			check(rows.contains("Krzemień 1/1 1/1 20% removed") && rows.contains("Sztabka miedzi 0/0 0/0 0%\n") && rows.contains("Kask Górnika 1/1 1/1 20%\n"), "Górniczy's rows", rows);
			check(rows.strip().endsWith("removed"), "the removed one last", rows);
			// grouped by item: both bottles together, 18 of them
			String grouped = context.computeOnClient(mc -> SkyCaseTestHooks.rewards("Górniczy", true));
			// the rewards as the preview showed them: their own model and coloured name, the summed item in its part's colour
			String kask = context.computeOnClient(mc -> SkyCaseTestHooks.look("Górniczy", "Kask Górnika"));
			check(kask.equals("minecraft:iron_helmet|Kask Górnika|gold"), "Kask Górnika's look", kask);
			String bottles = context.computeOnClient(mc -> SkyCaseTestHooks.look("Górniczy", "5x Zaklęta butelka"));
			check(bottles.equals("minecraft:experience_bottle|5x Zaklęta butelka|aqua"), "the bottles' look", bottles);
			// a case whose preview was never opened: its item, the name coloured as the dumps had it
			String jad = context.computeOnClient(mc -> SkyCaseTestHooks.look("Rybacki", "Oceaniczna ruda"));
			check(jad.equals("minecraft:player_head|Oceaniczna ruda|dark_aqua"), "Oceaniczna ruda from the dumps", jad);
			check(grouped.contains("Zaklęta butelka 2/2 18/18 40%") && grouped.contains("\nDiament 1/1 1/1 20%"), "grouped", grouped);

			// Platinum: the first page alone only adds (page two's saddle stays, the missing redstone too)
			context.runOnClient(mc -> SkyCaseTestHooks.preview("\ue001\ue081\ue002Platinum SkyCase", false, true, PLATINUM_1_LESS));
			context.waitTicks(12);
			pool = context.computeOnClient(mc -> SkyCaseTestHooks.pool("Platinum"));
			check(has(pool, "Siodło") && has(pool, "Blok redstone") && pool.split("\\|").length == 63, "Platinum after page one", pool);
			// the second page in the same look: both seen, the pool is what they show
			context.runOnClient(mc -> SkyCaseTestHooks.preview("\ue001\ue081\ue002Platinum SkyCase", true, false, PLATINUM_2));
			context.waitTicks(12);
			context.setScreen(() -> null);
			pool = context.computeOnClient(mc -> SkyCaseTestHooks.pool("Platinum"));
			check(!has(pool, "Siodło") && !has(pool, "Blok redstone") && pool.startsWith("Klucz do Elementium SkyCase|Wzmocniony klejnot klucznika|5x Zaklęta butelka")
				&& pool.endsWith("Zaklęta książka (Jedwabny dotyk I)") && pool.split("\\|").length == 61, "Platinum after both pages", pool);
			// later, page one alone again (with the redstone): added back, the saddle still gone
			context.runOnClient(mc -> SkyCaseTestHooks.forget());
			context.runOnClient(mc -> SkyCaseTestHooks.preview("\ue001\ue081\ue002Platinum SkyCase", false, true, PLATINUM_1));
			context.waitTicks(12);
			context.setScreen(() -> null);
			pool = context.computeOnClient(mc -> SkyCaseTestHooks.pool("Platinum"));
			check(!has(pool, "Siodło") && has(pool, "Blok redstone") && pool.split("\\|").length == 62, "Platinum page one later", pool);

			// a case not known before: made from its window, its reward counted for it
			context.runOnClient(mc -> SkyCaseTestHooks.preview("Testowy SkyCase", false, false, "minecraft:nether_star|Gwiazda Netheru|1", "minecraft:diamond|3x Diament|3"));
			context.waitTicks(12);
			context.setScreen(() -> null);
			context.runOnClient(mc -> SkyCaseTestHooks.win("Gwiazda Netheru"));
			String types = context.computeOnClient(mc -> SkyCaseTestHooks.types());
			check(types.contains("Testowy") && types.endsWith(",?"), "the new case", types);
			counted = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
			check(counted.contains("Testowy: 1/1 {Gwiazda Netheru=1}"), "the new case's win", counted);
			// a case whose preview was never opened: its draw's window names it, so a reward only Górniczy
			// gives is still the new case's, not Górniczy's
			context.runOnClient(mc -> SkyCaseTestHooks.forget());
			context.runOnClient(mc -> SkyCaseTestHooks.draw("Nowa SkyCase"));
			context.waitTicks(3);
			context.runOnClient(mc -> SkyCaseTestHooks.win("Kask Górnika"));
			context.setScreen(() -> null);
			// no window: "Wygrano" guessed Górniczy, then the line naming the case moves the win there
			context.runOnClient(mc -> SkyCaseTestHooks.forget());
			String self = context.computeOnClient(mc -> mc.player.getGameProfile().name());
			context.runOnClient(mc -> SkyCaseTestHooks.win("Krzemień"));
			context.runOnClient(mc -> SkyCaseTestHooks.opened(self, "Nowa", "Krzemień"));
			counted = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
			check(counted.contains("Nowa: 2/2 {Kask Górnika=1, Krzemień=1}") && counted.contains("Górniczy: 5/5 {"), "the new case's draw and named line", counted);
			// a reward no preview showed: its look (the server pack's model) taken from the item that came in
			context.runOnClient(mc -> SkyCaseTestHooks.draw("Nowa SkyCase"));
			context.waitTicks(3);
			context.runOnClient(mc -> SkyCaseTestHooks.win("Złota rybka"));
			context.setScreen(() -> null);
			context.runOnClient(mc -> SkyCaseTestHooks.receive("minecraft:cod", ":: Złota rybka ::", 4242f));
			context.waitTicks(5);
			String model = context.computeOnClient(mc -> SkyCaseTestHooks.lookModel("Nowa", "Złota rybka"));
			check(model.equals("[4242.0]"), "the look from the inventory", model);
			// a reward known by name only, never won here: its look from the same item in the inventory
			context.runOnClient(mc -> {
				SkyCaseTestHooks.poolOnly("Nowa", "Moneta Testowa", "minecraft:paper");
				SkyCaseTestHooks.receive("minecraft:paper", "Moneta Testowa", 5151f);
			});
			context.waitTicks(45);
			String coin = context.computeOnClient(mc -> SkyCaseTestHooks.lookModel("Nowa", "Moneta Testowa"));
			check(coin.equals("[5151.0]"), "a reward's look from the inventory", coin);
			context.runOnClient(mc -> SkyCaseTestHooks.forget());

			// saved: read back, the pools from the windows and the wins are there
			context.runOnClient(mc -> SkyCaseTestHooks.reload());
			pool = context.computeOnClient(mc -> SkyCaseTestHooks.pool("Platinum"));
			check(!has(pool, "Siodło") && pool.split("\\|").length == 62, "Platinum saved", pool);
			counted = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
			check(counted.contains("Górniczy: 5/5 {") && counted.contains("Testowy: 1/1 {") && counted.contains("?: 2/2 {"), "wins saved", counted);

			// the detail window: Górniczy's rewards, then grouped by item, then the unassigned wins
			context.runOnClient(mc -> SkyCaseTestHooks.screen("Górniczy", false));
			context.waitTicks(5);
			context.takeScreenshot("skycase-screen");
			context.runOnClient(mc -> SkyCaseTestHooks.screen("Górniczy", true));
			context.waitTicks(5);
			context.takeScreenshot("skycase-screen-grouped");
			context.runOnClient(mc -> SkyCaseTestHooks.screen("?", false));
			context.waitTicks(5);
			context.takeScreenshot("skycase-screen-unassigned");
			context.setScreen(() -> null);

			// the HUD: the latest wins (one never won before, with its toast), then the case's most won
			context.runOnClient(mc -> SkyCaseTestHooks.newDropToast(true));
			context.runOnClient(mc -> SkyCaseTestHooks.win("Kask Górnika"));
			context.runOnClient(mc -> SkyCaseTestHooks.win("Sztabka miedzi"));
			// a head won: its toast shows the key's own head, not Steve's
			context.runOnClient(mc -> SkyCaseTestHooks.win("Klucz do Elementium SkyCase"));
			check(context.computeOnClient(mc -> SkyCaseTestHooks.visible()), "module shown", "");
			context.waitTicks(10);
			context.takeScreenshot("skycase-hud");
			// the latest wins as icons in a row, then an icon before each name
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.skyCaseRecentShow = "icon");
			context.waitTicks(5);
			context.takeScreenshot("skycase-hud-icons");
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.skyCaseRecentShow = "both");
			context.waitTicks(5);
			context.takeScreenshot("skycase-hud-both");
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.SlashHud.config.skyCaseRecentShow = "name");
			context.runOnClient(mc -> SkyCaseTestHooks.layout("top"));
			context.waitTicks(5);
			context.takeScreenshot("skycase-hud-top");
			context.runOnClient(mc -> SkyCaseTestHooks.sum(true));
			context.waitTicks(5);
			context.takeScreenshot("skycase-hud-top-sum");
			context.runOnClient(mc -> SkyCaseTestHooks.sum(false));
			context.runOnClient(mc -> SkyCaseTestHooks.layout("recent"));
			context.runOnClient(mc -> SkyCaseTestHooks.newDropToast(false));

			// SkyUp's newer line names the player and the case: the player's own wins count for that case
			// (a diamond many cases give, Łowiecki's here), another player's do not
			String me = context.computeOnClient(mc -> SkyCaseTestHooks.playerName());
			context.runOnClient(mc -> SkyCaseTestHooks.forget());
			context.runOnClient(mc -> SkyCaseTestHooks.opened(me, "Elementium", ":: Perun ::"));
			context.runOnClient(mc -> SkyCaseTestHooks.opened(me, "Łowiecki", "4x Diament"));
			context.runOnClient(mc -> SkyCaseTestHooks.opened("Bentlej", "Elementium", ":: Perun ::"));
			// the same win said in both lines counts once
			context.runOnClient(mc -> SkyCaseTestHooks.opened(me, "Łowiecki", "4x Diament"));
			context.runOnClient(mc -> SkyCaseTestHooks.win("4x Diament"));
			context.waitTicks(3);
			String after = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
			check(after.contains("Perun=1") && !after.contains("Perun=2") && after.contains("Łowiecki: 3/3 {Diament=1, 4x Diament=2}"), "the newer line", after);

			// missed wins added from a part of the game's log: the player's own two (one of each kind),
			// not another player's nor other lines; the same part pasted again adds nothing
			String log = "[11:55:12] [Render thread/INFO]: [System] [CHAT] SkyCase » " + me + " otworzył Elementium i wygrał: :: Cassis ::!\n"
				+ "[11:55:19] [Render thread/INFO]: [System] [CHAT] SkyCase » Bentlej otworzył Elementium i wygrał: :: Cassis ::!\n"
				+ "[11:56:02] [Render thread/INFO]: [System] [CHAT] SkyCase » Wygrano: Kask Górnika!\n"
				// the same lines again, with the chat's "×2" of a repeated line: one more win each, not two
				+ "[11:56:20] [Render thread/INFO]: [System] [CHAT] SkyCase » " + me + " otworzył Elementium i wygrał: :: Cassis ::! ×2\n"
				+ "[11:56:30] [Render thread/INFO]: [System] [CHAT] SkyCase » Wygrano: Kask Górnika! ×2\n"
				// with the chat's time stamps on, the log has them too; a player writing the line is no win
				+ "[11:56:35] [Render thread/INFO]: [System] [CHAT] [11:56] SkyCase » Wygrano: Kask Górnika!\n"
				+ "[11:56:38] [Render thread/INFO]: [System] [CHAT] <Gracz> SkyCase » Wygrano: Bilion!\n"
				+ "[11:56:40] [Render thread/INFO]: [System] [CHAT] S-KBC » Ktoś: otworzyc\n";
			context.runOnClient(mc -> SkyCaseTestHooks.importScreen(log));
			context.waitTicks(3);
			int first = context.computeOnClient(mc -> SkyCaseTestHooks.importAdd());
			context.waitTicks(3);
			context.takeScreenshot("skycase-import");
			// the box is empty for the next part
			String left = context.computeOnClient(mc -> SkyCaseTestHooks.importText());
			check(left.isEmpty(), "the box after adding", left);
			context.runOnClient(mc -> SkyCaseTestHooks.importScreen(log));
			int second = context.computeOnClient(mc -> SkyCaseTestHooks.importAdd());
			String imported = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
			check(first == 5 && second == 0 && imported.contains("Cassis=2") && imported.contains("Kask Górnika=5") && !imported.contains("Bilion") && !imported.contains("!"), "added from the log (" + first + ", " + second + ")", imported);
			// a win said in both lines is one, for the case its line names (also past midnight, and with no times in lines
			// one after another); equal wins within a second all count, and a bigger part of the log adds only the rest
			String say = " [Render thread/INFO]: [System] [CHAT] SkyCase » ", named = me + " otworzył Dziennik i wygrał: ";
			String part = "[00:01:00]" + say + named + "Beta!\n";
			String whole = "[23:59:59]" + say + "Wygrano: Kask Górnika!\n[00:00:01]" + say + named + "Kask Górnika!\n"
				+ part + part + part
				+ "[00:02:00]" + say + named + "Gama!\n[00:02:00]" + say + "Bentlej otworzył Dziennik i wygrał: Gama!\n[00:02:00]" + say + "Wygrano: Gama!\n"
				+ "[00:02:30]" + say + named + "Delta!\n[00:02:40]" + say + "Wygrano: Delta!\n"
				+ "SkyCase » Wygrano: Epsilon!\nSkyCase » " + named + "Epsilon!\n"
				+ "SkyCase » " + named + "Zeta!\n<Gracz> gg\nSkyCase » Wygrano: Zeta!\n";
			context.runOnClient(mc -> SkyCaseTestHooks.forget());
			String adds = context.computeOnClient(mc -> SkyCaseTestHooks.addLog(part) + " " + SkyCaseTestHooks.addLog(whole) + " " + SkyCaseTestHooks.addLog(whole));
			String both = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
			check(adds.equals("1 9 0") && both.contains("Dziennik: 0/8 {Beta=3, Kask Górnika=1, Gama=1, Delta=1, Epsilon=1, Zeta=1}") && both.contains("Kask Górnika=5"), "wins said in both lines of the log (" + adds + ")", both);
			pastedTwice(context, say, me + " otworzył Dwukrotny i wygrał: ");
			// and wins counted wrong that way before are mended at start
			String mended = context.computeOnClient(mc -> SkyCaseTestHooks.unstacked());
			check(mended.equals("{Cassis=3, 5x Zaklęta butelka=1, Kaptur sztormowy=1}"), "wins with the chat's ×2 mended", mended);
			context.setScreen(() -> null);
		}
		//#endif
	}

	//#if MC >= 26.3
	/** The same part of the log twice in one box counts once, a reset case's lines can be added again, and a very long log is remembered whole. */
	private static void pastedTwice(ClientGameTestContext context, String say, String won) {
		// two equal wins in a second are two; a line of another thread written a moment late changes nothing
		String day = "[10:00:00]" + say + won + "Alfa!\n[10:00:05]" + say + won + "Beta!\n[10:00:06] [IO-Worker-1/INFO]: Saved\n[10:00:05]" + say + won + "Beta!\n[10:00:10]" + say + won + "Gama!";
		// past midnight, a win said in both lines across it
		String night = "[23:59:58]" + say + won + "Alfa!\n[23:59:59]" + say + "Wygrano: Delta!\n[00:00:00]" + say + won + "Delta!\n[00:00:01]" + say + won + "Alfa!\n[00:00:01]" + say + won + "Alfa!\n";
		// no times: equal lines are wins of their own
		String bare = "SkyCase » " + won + "Eta!\n";
		added(context, "a part ending without a new line, pasted twice", day + day, 4);
		added(context, "that part twice again", day + "\n" + day + "\n", 0);
		added(context, "one win more in the second copy", day + "\n" + day + "\n[10:00:10]" + say + won + "Gama!", 1);
		added(context, "a night pasted twice", night + night, 4);
		added(context, "the night again", night, 0);
		added(context, "one line pasted twice", ("[12:00:00]" + say + won + "Teta!").repeat(2), 1);
		added(context, "two wins with no times", bare + bare, 2);
		added(context, "those again", bare + bare, 0);
		added(context, "one line with no time pasted twice", ("SkyCase » " + won + "Jota!").repeat(2), 1);
		added(context, "a player writing lines of a log", "[12:30:00] [Render thread/INFO]: [System] [CHAT] <Gracz> hej! [12:30:01]" + say + won + "Bilion!", 0);
		String all = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
		check(all.contains("Dwukrotny: 0/13 {Alfa=4, Beta=2, Gama=2, Delta=1, Teta=1, Eta=2, Jota=1}"), "pasted twice", all);

		// reset: its lines can be added again (also after a restart), another case's not
		String others = "[00:01:00]" + say + won.replace("Dwukrotny", "Dziennik") + "Beta!\n[11:56:02]" + say + "Wygrano: Kask Górnika!\n";
		context.runOnClient(mc -> SkyCaseTestHooks.reloadSaved(false));
		context.runOnClient(mc -> SkyCaseTestHooks.resetCase("Dwukrotny"));
		added(context, "after a reset", day + "\n" + others, 4);
		added(context, "after a reset, again", day + "\n" + others, 0);
		// the same from a file saved by an older version: the lines naming the case are its, a "Wygrano" one stays known
		context.runOnClient(mc -> SkyCaseTestHooks.reloadSaved(true));
		String kept = context.computeOnClient(mc -> SkyCaseTestHooks.counted());
		check(kept.contains("Dwukrotny: 0/4 {") && kept.contains("Dziennik: 0/8 {"), "read from an older file", kept);
		context.runOnClient(mc -> SkyCaseTestHooks.resetCase("Dwukrotny"));
		added(context, "after a reset, from an older file", day + "\n" + others, 4);
		context.runOnClient(mc -> SkyCaseTestHooks.resetCase("Górniczy"));
		added(context, "an older version's line with no case", others, 0);

		// more win lines than are kept for good: the same log again adds nothing, also after a restart
		StringBuilder log = new StringBuilder();
		for (int i = 0; i < 6000; i++) log.append(String.format("[%02d:%02d:%02d]", 13 + i / 3600, i / 60 % 60, i % 60)).append(say).append(won).append("Kappa!\n");
		added(context, "a very long log", log.toString(), 6000);
		added(context, "a very long log again", log.toString(), 0);
		int saved = context.computeOnClient(mc -> SkyCaseTestHooks.reloadSaved(false));
		check(saved == 6000, "lines saved of a very long log", String.valueOf(saved));
		added(context, "a very long log after a restart", log.toString(), 0);
		// a short part after it: the file holds as many as the game remembers
		added(context, "a short part", "[20:00:00]" + say + won + "Lambda!", 1);
		saved = context.computeOnClient(mc -> SkyCaseTestHooks.reloadSaved(false));
		check(saved == 5000, "lines saved after a short part", String.valueOf(saved));
		added(context, "the short part again", "[20:00:00]" + say + won + "Lambda!", 0);
	}

	private static void added(ClientGameTestContext context, String what, String log, int wins) {
		int got = context.computeOnClient(mc -> SkyCaseTestHooks.addLog(log));
		check(got == wins, what + ", " + wins + " expected", String.valueOf(got));
	}

	private static void parsed(ClientGameTestContext context, String line, String reward) {
		String got = context.computeOnClient(mc -> SkyCaseTestHooks.parse(line));
		check(got.equals(reward), "the line \"" + line + "\"", got);
	}

	/** A reward in a pool ("a|b|c"). */
	private static boolean has(String pool, String reward) {
		return ("|" + pool + "|").contains("|" + reward + "|");
	}
	//#endif

	private static void check(boolean ok, String what, String got) {
		if (!ok) throw new AssertionError("SkyUp cases, " + what + ":\n" + got);
	}
}

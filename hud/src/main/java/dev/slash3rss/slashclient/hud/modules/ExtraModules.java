package dev.slash3rss.slashclient.hud.modules;

import dev.slash3rss.slashclient.hud.social.Social;
import dev.slash3rss.slashclient.hud.ui.Ui;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.tags.BlockTags;
import net.minecraft.util.Mth;
import net.minecraft.world.effect.MobEffects;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static dev.slash3rss.slashclient.hud.modules.Modules.PAD;
import static dev.slash3rss.slashclient.hud.modules.Modules.cfg;
import static dev.slash3rss.slashclient.hud.modules.Modules.grade;
import static dev.slash3rss.slashclient.hud.modules.Modules.text;
import dev.slash3rss.slashclient.hud.map.Waypoints;

/** Durability, ammo, flight, server and network, FPS graph, compass, sky, K/D, block, friends, hits. */
public final class ExtraModules {
	private ExtraModules() {}

	public static List<HudModule> all() {
		return List.of(new Durability(), new Ammo(), new Elytra(), new Tps(), new Network(), new FpsGraph(), new PingGraph(), new Compass(), new Sky(),
			new KillsDeaths(), new BlockInfo(), new Friends(), new Hits());
	}

	private static String seconds(double s) {
		return String.format(java.util.Locale.ROOT, "%d:%02d", (int) s / 60, (int) s % 60);
	}

	// ---------- what the game tells between frames: hits, kills, deaths, flight, server ticks, bytes ----------

	public static final class Stats {
		public static int kills;
		public static int deaths;
		private static boolean wasDead;
		/** Entities hit in the last seconds, by id: when one of them dies, it was our kill. */
		private static final Map<Integer, Long> hitRecently = new HashMap<>();

		/** The last hit: its strength (0..1), whether it was a critical one, and when. */
		static float hitStrength;
		static boolean hitCritical;
		public static long hitAt;

		static double flightSpeed;
		private static Vec3 lastPos;

		/** Called just before the local player hits `target` (the hit itself comes after). */
		public static void attack(Player p, Entity target) {
			hitStrength = p.getAttackStrengthScale(0.5f);
			// the game's own rule for a critical hit
			hitCritical = hitStrength > 0.9f && p.fallDistance > 0 && !p.onGround() && !p.onClimbable() && !p.isInWater()
				&& !p.hasEffect(MobEffects.BLINDNESS) && !p.isPassenger() && !p.isSprinting() && target instanceof LivingEntity;
			hitAt = System.currentTimeMillis();
			// a body still falling over is not a new kill (fast clicking hits it again)
			if (target instanceof LivingEntity le && !le.isDeadOrDying()) hitRecently.put(target.getId(), hitAt);
		}

		public static void tick(Minecraft mc) {
			if (mc.player == null || mc.level == null) {
				hitRecently.clear();
				lastPos = null;
				return;
			}
			boolean dead = mc.player.isDeadOrDying();
			if (dead && !wasDead) deaths++;
			wasDead = dead;
			long now = System.currentTimeMillis();
			for (Iterator<Map.Entry<Integer, Long>> it = hitRecently.entrySet().iterator(); it.hasNext(); ) {
				Map.Entry<Integer, Long> e = it.next();
				Entity entity = mc.level.getEntity(e.getKey());
				if (entity instanceof LivingEntity le && le.isDeadOrDying()) {
					kills++;
					SessionStats.killed(le);
					it.remove();
				} else if (entity == null || now - e.getValue() > 10_000) it.remove();
			}
			Vec3 pos = mc.player.position();
			flightSpeed = lastPos == null ? 0 : pos.distanceTo(lastPos) * 20;
			lastPos = pos;
		}

		// server ticks per second, from how fast the game time in the server's time packets moves
		private static long lastGameTime = -1;
		private static long lastPacketAt;
		public static double tps = -1;

		public static void timePacket(long gameTime) {
			long now = System.nanoTime();
			if (lastGameTime >= 0 && gameTime > lastGameTime) {
				double secs = (now - lastPacketAt) / 1e9;
				if (secs > 0.3 && secs < 10) {
					double measured = Math.min(20, (gameTime - lastGameTime) / secs);
					tps = tps < 0 ? measured : tps * 0.6 + measured * 0.4;
				}
			}
			lastGameTime = gameTime;
			lastPacketAt = now;
		}

		public static void disconnected() {
			lastGameTime = -1;
			tps = -1;
			// another server's ping says nothing about the next one's; between SkyUp's sectors the graph goes on
			if (!dev.slash3rss.slashclient.hud.Compat.connected()) PingGraph.next = PingGraph.count = 0;
		}

		// bytes through the socket, counted by a handler at the front of the connection's pipeline
		public static final AtomicLong bytesIn = new AtomicLong(), bytesOut = new AtomicLong();
		private static long sampledAt, sampledIn, sampledOut;
		static double inPerSec, outPerSec;

		static void sampleBytes() {
			long now = System.currentTimeMillis();
			if (now - sampledAt < 1000) return;
			double secs = sampledAt == 0 ? 1 : (now - sampledAt) / 1000.0;
			long in = bytesIn.get(), out = bytesOut.get();
			inPerSec = (in - sampledIn) / secs;
			outPerSec = (out - sampledOut) / secs;
			sampledIn = in;
			sampledOut = out;
			sampledAt = now;
		}
	}

	// ---------- 1. durability of the item in hand ----------

	static final class Durability implements HudModule {
		public String id() {
			return "durability";
		}

		@Override
		public boolean textColored() {
			return false;
		}

		private static ItemStack held(Minecraft mc) {
			if (mc.player == null) return ItemStack.EMPTY;
			ItemStack s = mc.player.getMainHandItem();
			return s.isDamageableItem() ? s : ItemStack.EMPTY;
		}

		@Override
		public boolean visible(Minecraft mc) {
			return !held(mc).isEmpty();
		}

		private static String label(int left, int max) {
			return "percent".equals(cfg.durabilityFormat) ? Math.round(100.0 * left / Math.max(1, max)) + "%" : left + "/" + max;
		}

		public int width(Minecraft mc) {
			ItemStack s = held(mc);
			String l = s.isEmpty() ? label(1561, 1561) : label(s.getMaxDamage() - s.getDamageValue(), s.getMaxDamage());
			return 20 + Math.max(40, mc.font.width(l)) + PAD * 2;
		}

		public int height(Minecraft mc) {
			return 16 + PAD * 2;
		}

		private void drawFor(GuiGraphicsExtractor g, Minecraft mc, int x, int y, ItemStack s, Item fallback, int left, int max) {
			if (s != null && !s.isEmpty()) g.item(s, x + PAD, y + PAD);
			else Ui.icon(g, fallback, "#", x + PAD, y + PAD);
			double part = max == 0 ? 1 : (double) left / max;
			// under the player's share (a tenth) it blinks red, time to repair
			boolean low = part < cfg.durabilityWarn / 100.0;
			int color = low && System.currentTimeMillis() / 400 % 2 == 0 ? 0xFFFF5555 : grade(1 - part, 0.4, 0.9);
			String l = label(left, max);
			// without the bar the number stands level with the item
			text(g, mc, l, x + PAD + 20, y + PAD + (cfg.durabilityBar ? 0 : 4), color);
			if (!cfg.durabilityBar) return;
			int bw = width(mc) - PAD * 2 - 20;
			g.fill(x + PAD + 20, y + PAD + 11, x + PAD + 20 + bw, y + PAD + 14, 0x80000000);
			g.fill(x + PAD + 20, y + PAD + 11, x + PAD + 20 + (int) Math.round(bw * part), y + PAD + 14, color);
		}

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			ItemStack s = held(mc);
			drawFor(g, mc, x, y, s, Items.DIAMOND_PICKAXE, s.getMaxDamage() - s.getDamageValue(), s.getMaxDamage());
		}

		@Override
		public void drawPreview(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			if (!held(mc).isEmpty()) draw(g, mc, x, y);
			else drawFor(g, mc, x, y, Ui.stack(Items.DIAMOND_PICKAXE), Items.DIAMOND_PICKAXE, 1204, 1561);
		}
	}

	// ---------- 2. arrows for a bow or crossbow, rockets with an elytra ----------

	static final class Ammo implements HudModule {
		public String id() {
			return "ammo";
		}

		private static int count(Minecraft mc, Item... items) {
			int n = 0;
			var inv = mc.player.getInventory();
			for (int i = 0; i < inv.getContainerSize(); i++) {
				ItemStack s = inv.getItem(i);
				for (Item item : items) if (s.is(item)) n += s.getCount();
			}
			return n;
		}

		/** The first of these carried, as it looks (a server's arrows with their own picture), or the item itself. */
		private static Object firstOf(Minecraft mc, Item... items) {
			var inv = mc.player.getInventory();
			for (int i = 0; i < inv.getContainerSize(); i++) {
				ItemStack s = inv.getItem(i);
				for (Item item : items) if (s.is(item)) return s.copy();
			}
			return items[0];
		}

		/** Pairs of (item, count) worth showing now. */
		private static List<Object[]> shown(Minecraft mc) {
			List<Object[]> out = new ArrayList<>();
			if (mc.player == null) return out;
			boolean bow = false;
			for (ItemStack s : List.of(mc.player.getMainHandItem(), mc.player.getOffhandItem())) bow |= s.is(Items.BOW) || s.is(Items.CROSSBOW);
			boolean elytra = mc.player.getItemBySlot(EquipmentSlot.CHEST).is(Items.ELYTRA);
			if (bow) out.add(new Object[] { firstOf(mc, Items.ARROW, Items.SPECTRAL_ARROW, Items.TIPPED_ARROW), count(mc, Items.ARROW, Items.SPECTRAL_ARROW, Items.TIPPED_ARROW) });
			if (elytra || mc.player.getMainHandItem().is(Items.CROSSBOW)) out.add(new Object[] { firstOf(mc, Items.FIREWORK_ROCKET), count(mc, Items.FIREWORK_ROCKET) });
			return out;
		}

		private static List<Object[]> orSample(Minecraft mc) {
			List<Object[]> s = shown(mc);
			return s.isEmpty() ? List.of(new Object[] { Items.ARROW, 64 }, new Object[] { Items.FIREWORK_ROCKET, 23 }) : s;
		}

		@Override
		public boolean visible(Minecraft mc) {
			return !shown(mc).isEmpty();
		}

		public int width(Minecraft mc) {
			int w = 0;
			for (Object[] o : orSample(mc)) w += 18 + mc.font.width(String.valueOf(o[1])) + 6;
			return w - 6 + PAD * 2;
		}

		public int height(Minecraft mc) {
			return 16 + PAD * 2;
		}

		private void drawList(GuiGraphicsExtractor g, Minecraft mc, int x, int y, List<Object[]> list) {
			int cx = x + PAD;
			for (Object[] o : list) {
				if (o[0] instanceof ItemStack s) g.item(s, cx, y + PAD);
				else Ui.icon(g, (Item) o[0], "#", cx, y + PAD);
				int n = (int) o[1];
				String s = String.valueOf(n);
				// none left is red, a few is yellow
				text(g, mc, s, cx + 18, y + PAD + 4, n == 0 ? 0xFFFF5555 : n < 16 ? 0xFFFFFF55 : Modules.textColor());
				cx += 18 + mc.font.width(s) + 6;
			}
		}

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			drawList(g, mc, x, y, shown(mc));
		}

		@Override
		public void drawPreview(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			drawList(g, mc, x, y, orSample(mc));
		}
	}

	// ---------- 3. elytra flight: speed, height, how much elytra is left ----------

	static final class Elytra extends Modules.TextModule {
		public String id() {
			return "elytra";
		}

		@Override
		public boolean visible(Minecraft mc) {
			return mc.player != null && mc.player.isFallFlying();
		}

		public Component content(Minecraft mc) {
			if (!visible(mc)) return Component.translatable("slashclient-hud.elytra", "33.6", 142, 38, 87);
			ItemStack e = mc.player.getItemBySlot(EquipmentSlot.CHEST);
			int left = e.isDamageableItem() ? (e.getMaxDamage() - e.getDamageValue()) * 100 / Math.max(1, e.getMaxDamage()) : 100;
			// pitch up is negative in the game; shown as climbing (+) or diving (-)
			int pitch = Math.round(-mc.player.getXRot());
			var out = Component.translatable("slashclient-hud.elytra", String.format(java.util.Locale.ROOT, "%.1f", Stats.flightSpeed),
				(int) Math.floor(mc.player.getY()), pitch, left);
			if (Modules.cfg.elytraRockets) {
				int rockets = 0;
				var inv = mc.player.getInventory();
				for (int i = 0; i < inv.getContainerSize(); i++) if (inv.getItem(i).is(net.minecraft.world.item.Items.FIREWORK_ROCKET)) rockets += inv.getItem(i).getCount();
				out.append(Component.literal(" · ")).append(Component.translatable("slashclient-hud.elytra.rockets", rockets));
			}
			return out;
		}

		/** With the warning on: orange when the elytra has a fifth left, red at a tenth. */
		@Override
		public int color(Minecraft mc) {
			if (!Modules.cfg.elytraWarn || mc.player == null) return Modules.textColor();
			ItemStack e = mc.player.getItemBySlot(EquipmentSlot.CHEST);
			if (!e.isDamageableItem()) return Modules.textColor();
			float left = (float) (e.getMaxDamage() - e.getDamageValue()) / Math.max(1, e.getMaxDamage());
			return left <= 0.1f ? 0xFFFF5555 : left <= 0.2f ? 0xFFFFAA33 : Modules.textColor();
		}
	}

	// ---------- 4. server TPS and packets ----------

	public static final class Tps extends Modules.TextModule {
		public String id() {
			return "tps";
		}

		/** Ticks per second: measured from the integrated server in singleplayer, guessed from time packets online. */
		public static double tps(Minecraft mc) {
			var server = mc.getSingleplayerServer();
			if (server != null) {
				//#if MC >= 1.20.2
				double mspt = server.getAverageTickTimeNanos() / 1e6;
				//#else
				//$ double mspt = server.getAverageTickTime();
				//#endif
				return mspt <= 50 ? 20 : 1000 / mspt;
			}
			return Stats.tps;
		}

		@Override
		public boolean visible(Minecraft mc) {
			return mc.getConnection() != null;
		}

		public Component content(Minecraft mc) {
			double t = mc.getConnection() == null ? 20 : tps(mc);
			String tpsText = t < 0 ? "…" : String.format(java.util.Locale.ROOT, "%.1f", t);
			var conn = mc.getConnection() == null ? null : mc.getConnection().getConnection();
			int in = conn == null ? 48 : Math.round(conn.getAverageReceivedPackets());
			int out = conn == null ? 12 : Math.round(conn.getAverageSentPackets());
			return Component.translatable("slashclient-hud.tps", tpsText, in, out);
		}

		@Override
		public int color(Minecraft mc) {
			double t = mc.getConnection() == null ? 20 : tps(mc);
			// lost ticks graded by the thresholds set (in TPS: green from `tpsGood`, red at `tpsBad` and below)
			return t < 0 ? Modules.textColor() : grade(20 - t, 20 - Modules.cfg.tpsGood, 20 - Modules.cfg.tpsBad);
		}
	}

	// ---------- 15. network: bytes per second through the socket ----------

	static final class Network extends Modules.TextModule {
		public String id() {
			return "network";
		}

		private static String size(double bytes) {
			if (bytes < 1024) return Math.round(bytes) + " B";
			if (bytes < 1024 * 1024) return String.format(java.util.Locale.ROOT, "%.1f KB", bytes / 1024);
			return String.format(java.util.Locale.ROOT, "%.2f MB", bytes / 1024 / 1024);
		}

		@Override
		public boolean visible(Minecraft mc) {
			// singleplayer passes packets in memory, nothing goes through a network
			return mc.getConnection() != null && !mc.getConnection().getConnection().isMemoryConnection();
		}

		public Component content(Minecraft mc) {
			Stats.sampleBytes();
			if (!visible(mc)) return Component.translatable("slashclient-hud.network", size(18_400), size(2_150));
			return Component.translatable("slashclient-hud.network", size(Stats.inPerSec), size(Stats.outPerSec));
		}
	}

	// ---------- 5. FPS graph: the last frames' times, the 1% lows ----------

	static final class FpsGraph implements HudModule {
		/** The most frames kept; the graph shows the last `fpsGraphSamples` of them. */
		private static final int MAX = 240;
		private static final float[] frames = new float[MAX];
		private static int next;
		private static long lastFrame;

		public String id() {
			return "fpsgraph";
		}

		/** How many frames the graph is long (its settings), one pixel each. */
		private static int length() {
			return Math.max(30, Math.min(MAX, Modules.cfg.fpsGraphSamples));
		}

		/** One sample per drawn frame (the editor and the HUD both call this). */
		private static void sample() {
			long now = System.nanoTime();
			if (lastFrame != 0) {
				frames[next] = (now - lastFrame) / 1e6f;
				next = (next + 1) % MAX;
			}
			lastFrame = now;
		}

		public int width(Minecraft mc) {
			// a short graph (or a wide font from a resource pack) must not leave the text sticking out of the box: the
			// box is as wide as the text with today's FPS in both numbers (the 1% low has no more digits than that)
			int fps = Math.max(100, mc.getFps());
			int text = mc.font.width(Component.translatable("slashclient-hud.fpsgraph", fps, fps));
			if (Modules.cfg.fpsGraphMinMax) text = Math.max(text, mc.font.width(Component.translatable("slashclient-hud.fpsgraph.range", fps, fps * 10)));
			return Math.max(length(), text) + PAD * 2;
		}

		public int height(Minecraft mc) {
			return 24 + 10 + (Modules.cfg.fpsGraphMinMax ? 10 : 0) + PAD * 2;
		}

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			sample();
			int len = length(), top = y + PAD + 10, h = 24;
			// 33 ms (30 FPS) fills the height; a guide line at 16.7 ms (60 FPS)
			g.fill(x + PAD, top + h - Math.round(h * 16.7f / 33.3f), x + PAD + len, top + h - Math.round(h * 16.7f / 33.3f) + 1, 0x30FFFFFF);
			float[] sorted = new float[len];
			int n = 0;
			for (int i = 0; i < len; i++) {
				float ms = frames[Math.floorMod(next - len + i, MAX)];
				if (ms <= 0) continue;
				sorted[n++] = ms;
				int bh = Math.max(1, Math.min(h, Math.round(h * ms / 33.3f)));
				g.fill(x + PAD + i, top + h - bh, x + PAD + i + 1, top + h, grade(ms, 17, 40));
			}
			Arrays.sort(sorted, 0, n);
			// the 1% low: the FPS of the slowest frames, what you feel as a stutter
			int low = n == 0 ? 0 : Math.round(1000 / sorted[Math.max(0, n - 1 - n / 100)]);
			text(g, mc, Component.translatable("slashclient-hud.fpsgraph", mc.getFps(), low), x + PAD, y + PAD, Modules.textColor());
			if (Modules.cfg.fpsGraphMinMax && n > 0) {
				// the slowest and the fastest frame on the graph, as FPS
				text(g, mc, Component.translatable("slashclient-hud.fpsgraph.range", Math.round(1000 / sorted[n - 1]), Math.round(1000 / Math.max(0.1f, sorted[0]))),
					x + PAD, top + h + 2, Modules.textColor());
			}
		}
	}

	// ---------- the ping over the last minute ----------

	static final class PingGraph implements HudModule {
		/** A sample a second, a minute of them, two pixels each. */
		private static final int N = 60, BAR = 2;
		private static final int[] samples = new int[N];
		private static int next, count;
		private static long sampledAt;

		public String id() {
			return "pinggraph";
		}

		/** Our own measurement; until its first answer the tab list's number (-1: unknown). */
		private static int latency(Minecraft mc) {
			if (mc.player == null || mc.getConnection() == null) return -1;
			if (Latency.ms() >= 0) return Latency.ms();
			var info = mc.getConnection().getPlayerInfo(mc.player.getUUID());
			return info == null || info.getLatency() <= 0 ? -1 : info.getLatency();
		}

		private static void sample(Minecraft mc) {
			long now = System.currentTimeMillis();
			if (now - sampledAt < 1000) return;
			sampledAt = now;
			int ms = latency(mc);
			if (ms < 0) return;
			samples[next] = ms;
			next = (next + 1) % N;
			count = Math.min(N, count + 1);
		}

		@Override
		public boolean visible(Minecraft mc) {
			// in singleplayer there is no network between you and the world
			return !mc.hasSingleplayerServer() && latency(mc) >= 0;
		}

		public int width(Minecraft mc) {
			return N * BAR + PAD * 2;
		}

		public int height(Minecraft mc) {
			return 24 + 10 + PAD * 2;
		}

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			sample(mc);
			int top = y + PAD + 10, h = 24;
			// the "bad" threshold fills the height, the "good" one is a guide line
			int scale = Math.max(Modules.cfg.pingBad, 50);
			int guide = top + h - Math.round(h * Math.min(1f, (float) Modules.cfg.pingGood / scale));
			g.fill(x + PAD, guide, x + PAD + N * BAR, guide + 1, 0x30FFFFFF);
			long sum = 0;
			boolean sample = count == 0 && mc.player == null;
			int shown = sample ? N : count;
			for (int i = 0; i < shown; i++) {
				// in the editor before any server: a made-up wave
				int ms = sample ? 40 + (int) Math.round(25 * Math.sin(i / 5.0)) : samples[Math.floorMod(next - count + i, N)];
				sum += ms;
				int bh = Math.max(1, Math.min(h, Math.round(h * (float) ms / scale)));
				int bx = x + PAD + (N - shown + i) * BAR;
				g.fill(bx, top + h - bh, bx + BAR - 1, top + h, grade(ms, Modules.cfg.pingGood, Modules.cfg.pingBad));
			}
			int now = sample ? 42 : latency(mc);
			long avg = shown == 0 ? Math.max(now, 0) : sum / shown;
			text(g, mc, Component.translatable("slashclient-hud.pinggraph", Math.max(now, 0), avg), x + PAD, y + PAD, Modules.textColor());
		}
	}

	/** For the test: how many seconds the ping graph shows. */
	public static int pingSamplesForTest() {
		return PingGraph.count;
	}

	// ---------- 6. compass: a strip of directions at the top, with the waypoints on it ----------

	public static final class Compass implements HudModule {
		private static final int W = 180;
		private static final int SPAN = 90;

		public String id() {
			return "compass";
		}

		public int width(Minecraft mc) {
			return W + PAD * 2;
		}

		public int height(Minecraft mc) {
			// a line more for the target's arrow, name and distance
			return 20 + (cfg.compassTarget.equals("none") ? 0 : 10) + PAD * 2;
		}

		/** The waypoint the compass points to (its settings' target) in this dimension, or null. */
		public static Waypoints.Point target(Minecraft mc) {
			if (mc.player == null || mc.level == null || cfg.compassTarget.equals("none")) return null;
			String dim = Waypoints.dimension(mc);
			Waypoints.Point best = null;
			double bestD = Double.MAX_VALUE;
			for (Waypoints.Point p : Waypoints.points(mc)) {
				if (!dim.equals(p.dimension)) continue;
				boolean fits = switch (cfg.compassTarget) {
					case "death" -> p.death;
					case "named" -> p.name != null && p.name.trim().equalsIgnoreCase(cfg.compassTargetName.trim());
					default -> !p.death;
				};
				if (!fits) continue;
				double d = mc.player.distanceToSqr(p.x + 0.5, mc.player.getY(), p.z + 0.5);
				if (d < bestD) {
					bestD = d;
					best = p;
				}
			}
			return best;
		}

		/** The arrow for a direction relative to where you look (0 = straight ahead, clockwise). */
		static String arrow(float off) {
			String[] arrows = { "\u2191", "\u2197", "\u2192", "\u2198", "\u2193", "\u2199", "\u2190", "\u2196" };
			return arrows[Math.floorMod(Math.round(off / 45f), 8)];
		}

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			drawTarget(g, mc, x, y);
			// 0 = north, clockwise, as on a map; the game's yaw is 0 to the south
			float heading = mc.player == null ? 0 : Mth.wrapDegrees(mc.player.getYRot() + 180);
			int cx = x + PAD + W / 2, top = y + PAD;
			for (int a = 0; a < 360; a += 15) {
				float off = Mth.wrapDegrees(a - heading);
				if (Math.abs(off) > SPAN) continue;
				int px = cx + Math.round(off * (W / 2f) / SPAN);
				boolean main = a % 90 == 0, half = a % 45 == 0;
				if (main || half) {
					String label = switch (a) {
						case 0 -> "N";
						case 45 -> "NE";
						case 90 -> "E";
						case 135 -> "SE";
						case 180 -> "S";
						case 225 -> "SW";
						case 270 -> "W";
						default -> "NW";
					};
					int color = a == 0 ? 0xFFFF5555 : main ? Modules.textColor() : 0xFFAAAAAA;
					// a letter at the strip's very end stays inside the box (a wide "W" stuck out by a pixel)
					int lw = mc.font.width(label);
					text(g, mc, label, Math.max(x, Math.min(x + W + PAD * 2 - lw, px - lw / 2)), top + 9, color);
					g.fill(px, top + 2, px + 1, top + 7, color);
				} else g.fill(px, top + 4, px + 1, top + 7, 0x80FFFFFF);
			}
			// waypoints of this world as coloured marks over the strip
			if (mc.player != null && mc.level != null && cfg.waypoints) {
				String dim = Waypoints.dimension(mc);
				for (Waypoints.Point p : Waypoints.points(mc)) {
					if (!p.visible || !dim.equals(p.dimension)) continue;
					double dx = p.x + 0.5 - mc.player.getX(), dz = p.z + 0.5 - mc.player.getZ();
					float bearing = (float) Math.toDegrees(Math.atan2(dx, -dz));
					float off = Mth.wrapDegrees(bearing - heading);
					if (Math.abs(off) > SPAN) continue;
					int px = cx + Math.round(off * (W / 2f) / SPAN);
					g.fill(px - 2, top, px + 3, top + 4, p.color);
				}
			}
			// where you look
			g.fill(cx, top, cx + 1, top + 8, 0xFFFFFFFF);
			if (!cfg.compassDegrees) return;
			String deg = String.valueOf(Math.round((heading + 360) % 360));
			int dw = mc.font.width(deg);
			g.fill(cx - dw / 2 - 2, top + 8, cx + dw / 2 + 2, top + 18, 0xC0000000);
			text(g, mc, deg, cx - dw / 2, top + 9, Modules.textColor());
		}

		/** Under the strip: an arrow towards the target, its name and how far it is (a made-up one in the editor). */
		private static void drawTarget(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			if (cfg.compassTarget.equals("none")) return;
			Waypoints.Point p = target(mc);
			String line;
			int color = Modules.textColor();
			if (p == null) {
				if (mc.player != null) return;
				line = arrow(30) + " " + Ui.tr("slashclient-hud.compassTarget.sample").getString() + " · 120 m";
			} else {
				float heading = Mth.wrapDegrees(mc.player.getYRot() + 180);
				double dx = p.x + 0.5 - mc.player.getX(), dz = p.z + 0.5 - mc.player.getZ();
				float bearing = (float) Math.toDegrees(Math.atan2(dx, -dz));
				line = arrow(Mth.wrapDegrees(bearing - heading)) + " " + p.name + " · " + Math.round(Math.sqrt(dx * dx + dz * dz)) + " m";
				color = p.color | 0xFF000000;
			}
			String shown = mc.font.plainSubstrByWidth(line, W);
			text(g, mc, shown, x + PAD + (W - mc.font.width(shown)) / 2, y + PAD + 21, color);
		}
	}

	// ---------- 7. the sky: time until dusk or dawn, and the weather ----------

	static final class Sky extends Modules.TextModule {
		public String id() {
			return "sky";
		}

		public Component content(Minecraft mc) {
			long t = mc.level == null ? 9000 : mc.level.getOverworldClockTime() % 24000;
			// monsters come out from about 13000 and burn from 23000
			boolean day = t < 13000 || t >= 23000;
			long until = day ? (13000 - t + 24000) % 24000 : 23000 - t;
			String weather = mc.level == null ? "clear" : mc.level.isThundering() ? "thunder" : mc.level.isRaining() ? "rain" : "clear";
			var out = Component.translatable(day ? "slashclient-hud.sky.dusk" : "slashclient-hud.sky.dawn", seconds(until / 20.0))
				.append(Component.literal(" · ")).append(Component.translatable("slashclient-hud.sky." + weather));
			int left = Modules.cfg.skyWeatherTime ? weatherLeft(mc) : -1;
			if (left > 0) out.append(Component.literal(" · ")).append(Component.translatable(weather.equals("clear") ? "slashclient-hud.sky.rainIn" : "slashclient-hud.sky.endsIn", seconds(left / 20.0)));
			return out;
		}

		/**
		 * Ticks until the weather changes, known only in a world of the player's own (the server keeps its
		 * timers): clear until the rain, or the rain (and the storm) until it stops; -1 elsewhere.
		 */
		static int weatherLeft(Minecraft mc) {
			var server = mc.getSingleplayerServer();
			if (server == null || mc.level == null) return -1;
			//#if MC >= 26.1
			var data = server.overworld().getWeatherData();
			//#else
			//$ var data = server.getWorldData().overworldData();
			//#endif
			if (mc.level.isThundering()) return Math.min(data.getThunderTime(), data.getRainTime());
			if (mc.level.isRaining()) return data.getRainTime();
			return data.getClearWeatherTime() > 0 ? data.getClearWeatherTime() : data.getRainTime();
		}
	}

	// ---------- 8. kills and deaths this session ----------

	static final class KillsDeaths extends Modules.TextModule {
		public String id() {
			return "kd";
		}

		public Component content(Minecraft mc) {
			int k = Stats.kills, d = Stats.deaths;
			String ratio = String.format(java.util.Locale.ROOT, "%.2f", d == 0 ? (double) k : (double) k / d);
			return Component.translatable("slashclient-hud.kd", k, d, ratio);
		}
	}

	// ---------- 9. the block you look at: name, tool, how long it takes ----------

	public static final class BlockInfo implements HudModule {
		public String id() {
			return "block";
		}

		private static BlockPos target(Minecraft mc) {
			if (mc.level == null || mc.player == null || !(mc.hitResult instanceof BlockHitResult hit) || hit.getType() != HitResult.Type.BLOCK) return null;
			return hit.getBlockPos();
		}

		/** The item frame looked at (its item shown as a block would be), or null. */
		private static net.minecraft.world.entity.decoration.ItemFrame frame(Minecraft mc) {
			if (mc.level == null || mc.player == null || !cfg.blockFrames) return null;
			return mc.hitResult instanceof net.minecraft.world.phys.EntityHitResult hit && hit.getEntity() instanceof net.minecraft.world.entity.decoration.ItemFrame f ? f : null;
		}

		@Override
		public boolean visible(Minecraft mc) {
			if (frame(mc) != null) return true;
			BlockPos pos = target(mc);
			return pos != null && !mc.level.getBlockState(pos).isAir();
		}

		/** A frame's lines: what it holds (or that it is empty), the frame and its turn, and how worn a tool in it is. */
		private static List<Map.Entry<Component, Integer>> frameLines(net.minecraft.world.entity.decoration.ItemFrame f) {
			List<Map.Entry<Component, Integer>> out = new ArrayList<>();
			ItemStack held = f.getItem();
			out.add(Map.entry(held.isEmpty() ? Component.translatable("slashclient-hud.block.frame.empty") : held.getHoverName(), Modules.textColor()));
			// a comparator behind the frame reads its turn
			out.add(Map.entry(f.getName().copy().append(Component.literal(" · ")).append(Component.translatable("slashclient-hud.block.frame.rotation", f.getRotation(), 8)), 0xFFAAAAAA));
			if (held.isDamageableItem()) out.add(Map.entry(Component.translatable("slashclient-hud.block.frame.durability", held.getMaxDamage() - held.getDamageValue(), held.getMaxDamage()), 0xFFDDDDDD));
			return out;
		}

		private static String tool(BlockState s) {
			if (s.is(BlockTags.MINEABLE_WITH_PICKAXE)) return "pickaxe";
			if (s.is(BlockTags.MINEABLE_WITH_AXE)) return "axe";
			if (s.is(BlockTags.MINEABLE_WITH_SHOVEL)) return "shovel";
			if (s.is(BlockTags.MINEABLE_WITH_HOE)) return "hoe";
			return "hand";
		}

		/** The tool's picture on the second line; none for blocks broken by hand (those say "Hand"). */
		private static Item toolIcon(BlockState s) {
			return switch (tool(s)) {
				case "pickaxe" -> Items.IRON_PICKAXE;
				case "axe" -> Items.IRON_AXE;
				case "shovel" -> Items.IRON_SHOVEL;
				case "hoe" -> Items.IRON_HOE;
				default -> null;
			};
		}

		/** Second line, after the tool's picture: how long breaking takes; red when what you hold drops nothing. */
		private static Component detail(Minecraft mc, BlockState s, BlockPos pos) {
			float perTick = s.getDestroyProgress(mc.player, mc.level, pos);
			Component time = perTick <= 0 ? Component.translatable("slashclient-hud.block.never")
				: perTick >= 1 ? Component.translatable("slashclient-hud.block.instant")
				: Component.literal(String.format(java.util.Locale.ROOT, "%.2f s", Math.ceil(1 / perTick) / 20));
			return toolIcon(s) != null ? time : Component.translatable("slashclient-hud.block.tool.hand").append(Component.literal(" · ")).append(time);
		}

		/** The tool line's width: the small picture and the time. */
		private static int detailWidth(Minecraft mc, BlockState s, BlockPos pos) {
			return (toolIcon(s) != null ? 12 : 0) + mc.font.width(detail(mc, s, pos));
		}

		/** Each kind of tool, weakest first (gold left out: it digs fast but breaks no more than wood and wears out at once). */
		private static final Item[][] KINDS = {
			{ Items.WOODEN_PICKAXE, Items.STONE_PICKAXE, Items.IRON_PICKAXE, Items.DIAMOND_PICKAXE, Items.NETHERITE_PICKAXE },
			{ Items.WOODEN_AXE, Items.STONE_AXE, Items.IRON_AXE, Items.DIAMOND_AXE, Items.NETHERITE_AXE },
			{ Items.WOODEN_SHOVEL, Items.STONE_SHOVEL, Items.IRON_SHOVEL, Items.DIAMOND_SHOVEL, Items.NETHERITE_SHOVEL },
			{ Items.WOODEN_HOE, Items.STONE_HOE, Items.IRON_HOE, Items.DIAMOND_HOE, Items.NETHERITE_HOE },
			{ Items.WOODEN_SWORD, Items.STONE_SWORD, Items.IRON_SWORD, Items.DIAMOND_SWORD, Items.NETHERITE_SWORD },
			{ Items.SHEARS },
		};

		/** The fastest tool in the game that makes this block drop; null when none beats bare hands. */
		private static Item bestTool(BlockState s) {
			Item best = null;
			float speed = 1;
			for (Item[] kind : KINDS) {
				ItemStack top = new ItemStack(kind[kind.length - 1]);
				if (s.requiresCorrectToolForDrops() && !top.isCorrectToolForDrops(s)) continue;
				float v = top.getDestroySpeed(s);
				if (v > speed) {
					best = top.getItem();
					speed = v;
				}
			}
			return best;
		}

		/** The weakest tool of the best one's kind that still makes the block drop (obsidian: a diamond pickaxe); null when any would. */
		private static Item weakestTool(BlockState s, Item best) {
			if (best == null || !s.requiresCorrectToolForDrops()) return null;
			for (Item[] kind : KINDS) {
				if (kind[kind.length - 1] != best) continue;
				for (Item it : kind) if (new ItemStack(it).isCorrectToolForDrops(s)) return it;
			}
			return null;
		}

		/** After the breaking time: "best", its picture, then "min." and the weakest one's picture. */
		private static final String MIN = " · min.", DOT = " · ";

		private static int bestWidth(Minecraft mc, BlockState s) {
			Item best = bestTool(s), weakest = weakestTool(s, best);
			return mc.font.width(Component.translatable("slashclient-hud.block.best")) + 13 + (weakest != null && weakest != best ? mc.font.width(MIN) + 12 : 0);
		}

		private static boolean showsBest(Minecraft mc, BlockState s) {
			return cfg.blockBestTool && bestTool(s) != null;
		}

		/** A small picture of an item, the height of a line of text. */
		private static void smallItem(GuiGraphicsExtractor g, Item item, int x, int y) {
			var pose = g.pose();
			pose.pushMatrix();
			pose.translate(x, y);
			pose.scale(0.625f, 0.625f);
			g.item(new ItemStack(item), 0, 0);
			pose.popMatrix();
		}

		/** Where the extra lines start: under the name, the tool line and the best tool's line, when shown. */
		private static int linesTop(Minecraft mc, BlockState s) {
			return cfg.blockTool || showsBest(mc, s) ? 22 : 11;
		}

		private static boolean drops(Minecraft mc, BlockState s) {
			return !s.requiresCorrectToolForDrops() || mc.player.getMainHandItem().isCorrectToolForDrops(s);
		}

		/** The extra lines for the block looked at, as text (for the test); "" when none is. */
		public static String linesForTest(Minecraft mc) {
			var f = frame(mc);
			if (f != null) {
				StringBuilder out = new StringBuilder();
				for (var line : frameLines(f)) out.append(line.getKey().getString()).append('\n');
				return out.toString();
			}
			BlockPos pos = target(mc);
			if (pos == null) return "";
			StringBuilder out = new StringBuilder();
			BlockState s = mc.level.getBlockState(pos);
			if (showsBest(mc, s)) {
				Item best = bestTool(s), weakest = weakestTool(s, best);
				// the pictures by name, for the test
				out.append(Component.translatable("slashclient-hud.block.best").getString()).append(' ').append(new ItemStack(best).getHoverName().getString())
					.append(weakest != null && weakest != best ? MIN + " " + new ItemStack(weakest).getHoverName().getString() : "").append('\n');
			}
			for (var line : extras(mc, s, pos)) out.append(line.getKey().getString()).append('\n');
			return out.toString();
		}

		/** Numbered properties worth a line: honey, fill level, charges, moisture, bites, note, delay, how many. */
		private static final List<String> DETAILS = List.of("honey_level", "level", "charges", "moisture", "bites", "note", "delay", "pickles", "candles", "eggs", "hatch", "flower_amount", "segment_amount");
		/** Those whose top value means ready: a hive full of honey, a full composter, a charged anchor, wet farmland. */
		private static final List<String> FULL_IS_DONE = List.of("honey_level", "level", "charges", "moisture");

		/** An integer property of the state by its name ("age", "power"), with its highest value; null when it has none. */
		private static int[] intProperty(BlockState s, String name) {
			for (var p : s.getProperties()) {
				if (p instanceof net.minecraft.world.level.block.state.properties.IntegerProperty ip && ip.getName().equals(name)) {
					int max = 0;
					for (int v : ip.getPossibleValues()) max = Math.max(max, v);
					return new int[] { s.getValue(ip), max };
				}
			}
			return null;
		}

		/** The bees last counted in the hive looked at (its spot and how many). */
		private static volatile long beesAt = Long.MIN_VALUE;
		private static volatile int beesIn = -1;
		private static long beesAsked;

		/**
		 * Bees in a hive or nest: servers never send them to players, so only in singleplayer, asked of the
		 * game's own server (on its thread) and shown from the last answer; -1 when not known.
		 */
		private static int bees(Minecraft mc, BlockState s, BlockPos pos) {
			var server = mc.getSingleplayerServer();
			if (server == null || !(s.getBlock() instanceof net.minecraft.world.level.block.BeehiveBlock)) return -1;
			long at = pos.asLong(), now = System.currentTimeMillis();
			if (now - beesAsked > 500) {
				beesAsked = now;
				var dim = mc.level.dimension();
				server.execute(() -> {
					var level = server.getLevel(dim);
					if (level != null && level.getBlockEntity(pos) instanceof net.minecraft.world.level.block.entity.BeehiveBlockEntity hive) {
						beesIn = hive.getOccupantCount();
						beesAt = at;
					}
				});
			}
			return beesAt == at ? beesIn : -1;
		}

		@SuppressWarnings({ "rawtypes", "unchecked" })
		private static String value(BlockState s, net.minecraft.world.level.block.state.properties.Property p) {
			return p.getName(s.getValue(p));
		}

		/** The extra lines the settings ask for (those that say nothing for this block are left out), each with its colour. */
		private static List<Map.Entry<Component, Integer>> extras(Minecraft mc, BlockState s, BlockPos pos) {
			List<Map.Entry<Component, Integer>> out = new ArrayList<>();
			int muted = 0xFFAAAAAA;
			if (cfg.blockGrowth) {
				int[] age = intProperty(s, "age");
				if (age != null && age[1] > 0) {
					int pct = Math.round(age[0] * 100f / age[1]);
					out.add(Map.entry(age[0] >= age[1] ? Component.translatable("slashclient-hud.block.grown")
						: Component.translatable("slashclient-hud.block.growth", pct, age[0], age[1]), age[0] >= age[1] ? 0xFF55FF55 : 0xFFFFCC55));
				}
			}
			// what the block holds or counts, by its own numbered properties (the game's names)
			if (cfg.blockDetails) for (String name : DETAILS) {
				int[] v = intProperty(s, name);
				if (v == null) continue;
				// a note block counts from 0, a repeater's delay from 1: shown as the game numbers them
				out.add(Map.entry(Component.translatable("slashclient-hud.block.detail." + name, v[0], v[1]), v[0] >= v[1] && FULL_IS_DONE.contains(name) ? 0xFF55FF55 : 0xFFDDDDDD));
			}
			// what a shelf holds, slot by slot (players see its items, so the server sends them)
			//#if MC >= 1.21.9
			if (cfg.blockShelf && mc.level.getBlockEntity(pos) instanceof net.minecraft.world.level.block.entity.ShelfBlockEntity shelf) {
				var items = shelf.getItems();
				for (int i = 0; i < items.size(); i++) {
					ItemStack it = items.get(i);
					out.add(it.isEmpty() ? Map.entry(Component.translatable("slashclient-hud.block.shelf.empty", i + 1), muted)
						: Map.entry(Component.literal((i + 1) + ". ").append(it.getHoverName()).append(it.getCount() > 1 ? " ×" + it.getCount() : ""), 0xFFDDDDDD));
				}
			}
			//#endif
			if (cfg.blockBees) {
				int bees = bees(mc, s, pos);
				if (bees >= 0) out.add(Map.entry(Component.translatable("slashclient-hud.block.bees", bees, 3), bees >= 3 ? 0xFF55FF55 : 0xFFDDDDDD));
			}
			if (cfg.blockPower) {
				int[] power = intProperty(s, "power");
				int signal = power != null ? power[0] : mc.level.getBestNeighborSignal(pos);
				if (signal > 0 || power != null) out.add(Map.entry(Component.translatable("slashclient-hud.block.power", signal), signal > 0 ? 0xFFFF5555 : muted));
			}
			if (cfg.blockCoords) out.add(Map.entry(Component.literal(pos.getX() + " " + pos.getY() + " " + pos.getZ()), muted));
			if (cfg.blockLight && mc.hitResult instanceof BlockHitResult hit) {
				BlockPos face = pos.relative(hit.getDirection());
				int block = mc.level.getBrightness(net.minecraft.world.level.LightLayer.BLOCK, face), sky = mc.level.getBrightness(net.minecraft.world.level.LightLayer.SKY, face);
				// mobs spawn in the dark of block light 0
				out.add(Map.entry(Component.translatable("slashclient-hud.block.light", block, sky), block == 0 ? 0xFFFF7777 : muted));
			}
			if (cfg.blockHardness) {
				float hard = s.getDestroySpeed(mc.level, pos), blast = s.getBlock().getExplosionResistance();
				out.add(Map.entry(Component.translatable("slashclient-hud.block.hardness",
					hard < 0 ? "∞" : String.format(java.util.Locale.ROOT, "%.1f", hard), String.format(java.util.Locale.ROOT, "%.1f", blast)), muted));
			}
			if (cfg.blockId) out.add(Map.entry(Component.literal(net.minecraft.core.registries.BuiltInRegistries.BLOCK.getKey(s.getBlock()).toString()), 0xFF6B7FA8));
			if (cfg.blockState) {
				List<String> parts = new ArrayList<>();
				for (var p : s.getProperties()) {
					// what the lines above already say
					if (cfg.blockGrowth && p.getName().equals("age") || cfg.blockPower && p.getName().equals("power") || cfg.blockDetails && DETAILS.contains(p.getName())) continue;
					parts.add(p.getName() + "=" + value(s, p));
				}
				// a long state in lines of a few
				for (int i = 0; i < parts.size(); i += 3) out.add(Map.entry(Component.literal(String.join(", ", parts.subList(i, Math.min(parts.size(), i + 3)))), 0xFF8B95A7));
			}
			return out;
		}

		public int width(Minecraft mc) {
			var f = frame(mc);
			if (f != null) {
				int w = 70;
				for (var line : frameLines(f)) w = Math.max(w, mc.font.width(line.getKey()));
				return 20 + w + PAD * 2;
			}
			BlockPos pos = target(mc);
			if (pos == null || !visible(mc)) return 20 + Math.max(mc.font.width(Component.translatable("block.minecraft.diamond_ore")), 70) + PAD * 2;
			BlockState s = mc.level.getBlockState(pos);
			// the tool line: the time, then the best tool in the same row
			int row = (cfg.blockTool ? detailWidth(mc, s, pos) : 0) + (showsBest(mc, s) ? (cfg.blockTool ? mc.font.width(DOT) : 0) + bestWidth(mc, s) : 0);
			int w = Math.max(mc.font.width(s.getBlock().getName()), row);
			for (var line : extras(mc, s, pos)) w = Math.max(w, mc.font.width(line.getKey()));
			return 20 + w + PAD * 2;
		}

		public int height(Minecraft mc) {
			var f = frame(mc);
			if (f != null) return 20 + (frameLines(f).size() - 2) * 10 + PAD * 2;
			BlockPos pos = target(mc);
			if (pos == null || !visible(mc)) return 20 + PAD * 2;
			int more = extras(mc, mc.level.getBlockState(pos), pos).size();
			BlockState s = mc.level.getBlockState(pos);
			return Math.max(20, linesTop(mc, s) - 2 + more * 10) + PAD * 2;
		}

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			var f = frame(mc);
			if (f != null) {
				ItemStack held = f.getItem();
				g.item(held.isEmpty() ? new ItemStack(f instanceof net.minecraft.world.entity.decoration.GlowItemFrame ? Items.GLOW_ITEM_FRAME : Items.ITEM_FRAME) : held, x + PAD, y + PAD + 2);
				int ly = y + PAD;
				for (var line : frameLines(f)) {
					text(g, mc, line.getKey(), x + PAD + 20, ly, line.getValue());
					ly += ly == y + PAD ? 11 : 10;
				}
				return;
			}
			BlockPos pos = target(mc);
			if (pos == null) return;
			BlockState s = mc.level.getBlockState(pos);
			Item item = s.getBlock().asItem();
			if (item != Items.AIR) g.item(new ItemStack(item), x + PAD, y + PAD + 2);
			text(g, mc, s.getBlock().getName(), x + PAD + 20, y + PAD, Modules.textColor());
			int bx = x + PAD + 20;
			if (cfg.blockTool) {
				Item tool = toolIcon(s);
				int tx = x + PAD + 20;
				if (tool != null) {
					smallItem(g, tool, tx, y + PAD + 10);
					tx += 12;
				}
				Component time = detail(mc, s, pos);
				text(g, mc, time, tx, y + PAD + 11, drops(mc, s) ? 0xFFAAAAAA : 0xFFFF5555);
				bx = tx + mc.font.width(time);
			}
			if (showsBest(mc, s)) {
				Item best = bestTool(s), weakest = weakestTool(s, best);
				int by = y + PAD + 11;
				if (cfg.blockTool) {
					text(g, mc, Component.literal(DOT), bx, by, 0xFFAAAAAA);
					bx += mc.font.width(DOT);
				}
				Component label = Component.translatable("slashclient-hud.block.best");
				// green when that tool is already in hand
				text(g, mc, label, bx, by, mc.player.getMainHandItem().is(best) ? 0xFF55FF55 : 0xFFFFCC55);
				bx += mc.font.width(label) + 2;
				smallItem(g, best, bx, by - 1);
				bx += 12;
				if (weakest != null && weakest != best) {
					text(g, mc, Component.literal(MIN), bx, by, 0xFFAAAAAA);
					smallItem(g, weakest, bx + mc.font.width(MIN) + 2, by - 1);
				}
			}
			int ly = y + PAD + linesTop(mc, s);
			for (var line : extras(mc, s, pos)) {
				text(g, mc, line.getKey(), x + PAD + 20, ly, line.getValue());
				ly += 10;
			}
			// how far the block being dug is broken: a thin bar in the bottom edge
			float broken = breaking(mc, pos);
			if (cfg.blockBreakBar && broken >= 0) {
				int w = width(mc), h = height(mc), barX = x + PAD, barW = w - PAD * 2, barY = y + h - 2;
				g.fill(barX, barY, barX + barW, barY + 2, 0x80000000);
				g.fill(barX, barY, barX + Math.round(barW * broken), barY + 2, broken >= 1 ? 0xFF55FF55 : 0xFFFFCC55);
			}
		}

		/** How far this block is broken by the player digging it now (0..1), or -1 when it is not being dug. */
		public static float breaking(Minecraft mc, BlockPos pos) {
			if (mc.gameMode == null || !mc.gameMode.isDestroying()) return -1;
			var dig = (dev.slash3rss.slashclient.hud.mixin.DestroyProgressAccessor) mc.gameMode;
			return pos.equals(dig.slashclient$pos()) ? Math.max(0, Math.min(1, dig.slashclient$progress())) : -1;
		}

		@Override
		public void drawPreview(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			if (visible(mc)) {
				draw(g, mc, x, y);
				return;
			}
			Ui.icon(g, Items.DIAMOND_ORE, "#", x + PAD, y + PAD + 2);
			text(g, mc, Component.translatable("block.minecraft.diamond_ore"), x + PAD + 20, y + PAD, Modules.textColor());
			var pose = g.pose();
			pose.pushMatrix();
			pose.translate(x + PAD + 20, y + PAD + 10);
			pose.scale(0.625f, 0.625f);
			// out of a world (the main menu's editor) items cannot be made: Ui.icon stands in
			Ui.icon(g, Items.IRON_PICKAXE, "m-autotool", 0, 0);
			pose.popMatrix();
			text(g, mc, Component.literal("0.75 s"), x + PAD + 32, y + PAD + 11, 0xFFAAAAAA);
		}
	}

	// ---------- 10. friends online, from the launcher's friends list ----------

	static final class Friends implements HudModule {
		public String id() {
			return "friends";
		}

		private record Row(String name, Component activity, int color) {}

		private static int statusColor(String status) {
			return switch (status) {
				case "idle" -> 0xFFFACC15;
				case "dnd" -> Ui.DANGER;
				default -> Ui.GREEN;
			};
		}

		private static List<Row> rows() {
			List<Row> out = new ArrayList<>();
			for (Social.Friend f : Social.friends()) {
				if ("offline".equals(f.status())) continue;
				if (out.size() >= cfg.friendsRows) break;
				out.add(new Row(f.name(), Social.activity(f), statusColor(f.status())));
			}
			return out;
		}

		private static List<Row> orSample() {
			List<Row> r = rows();
			return !r.isEmpty() ? r : List.of(new Row("Kuba", Component.literal("mc.hypixel.net"), Ui.GREEN), new Row("Ola", Component.literal("Survival"), 0xFFFACC15));
		}

		@Override
		public boolean visible(Minecraft mc) {
			return !rows().isEmpty();
		}

		private static Component line(Row r) {
			return Component.literal(r.name()).append(Component.literal("  ")).append(r.activity().copy().withStyle(st -> st.withColor(0xFF9CA3AF)));
		}

		public int width(Minecraft mc) {
			int w = mc.font.width(Component.translatable("slashclient-hud.friends.online", 0));
			for (Row r : orSample()) w = Math.max(w, 9 + Math.min(170, mc.font.width(line(r))));
			return w + PAD * 2;
		}

		public int height(Minecraft mc) {
			return 11 + orSample().size() * 11 - 2 + PAD * 2;
		}

		private void drawRows(GuiGraphicsExtractor g, Minecraft mc, int x, int y, List<Row> rows, int online) {
			text(g, mc, Component.translatable("slashclient-hud.friends.online", online), x + PAD, y + PAD, Ui.ACCENT_LIGHT);
			int ry = y + PAD + 11;
			for (Row r : rows) {
				g.fill(x + PAD, ry + 2, x + PAD + 4, ry + 6, r.color());
				text(g, mc, Ui.fit(line(r), 170), x + PAD + 9, ry, Modules.textColor());
				ry += 11;
			}
		}

		public void draw(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			drawRows(g, mc, x, y, rows(), Social.onlineCount());
		}

		@Override
		public void drawPreview(GuiGraphicsExtractor g, Minecraft mc, int x, int y) {
			List<Row> r = orSample();
			drawRows(g, mc, x, y, r, rows().isEmpty() ? r.size() : Social.onlineCount());
		}
	}

	// ---------- 11. the last hit: how strong, and whether it was critical ----------

	public static final class Hits extends Modules.TextModule {
		private static final long SHOW_MS = 1200;

		public String id() {
			return "hits";
		}

		@Override
		public boolean textColored() {
			return false;
		}

		@Override
		public boolean visible(Minecraft mc) {
			return System.currentTimeMillis() - Stats.hitAt < SHOW_MS;
		}

		public Component content(Minecraft mc) {
			boolean real = visible(mc);
			int pct = real ? Math.round(Stats.hitStrength * 100) : 100;
			return real && !Stats.hitCritical ? Component.translatable("slashclient-hud.hits", pct) : Component.translatable("slashclient-hud.hits.crit", pct);
		}

		@Override
		public int color(Minecraft mc) {
			int base = !visible(mc) || Stats.hitCritical ? 0xFFFFAA00 : grade(1 - Stats.hitStrength, 0.1, 0.6);
			if (!visible(mc)) return base;
			// fades out over its last third
			float left = 1 - (System.currentTimeMillis() - Stats.hitAt) / (float) SHOW_MS;
			int alpha = Math.max(8, Math.min(255, Math.round(255 * left * 3)));
			return (alpha << 24) | (base & 0xFFFFFF);
		}
	}
}

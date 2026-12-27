package dev.slash3rss.slashclient.hud.test;

import com.mojang.blaze3d.platform.InputConstants;
import dev.slash3rss.slashclient.hud.testing.TestHooks;
import dev.slash3rss.slashclient.hud.social.ChatEditsTestHooks;
import dev.slash3rss.slashclient.hud.social.ClanLogos;
import dev.slash3rss.slashclient.hud.social.Communities;
import dev.slash3rss.slashclient.hud.social.CommunitiesTestHooks;
import dev.slash3rss.slashclient.hud.social.FriendsScreen;
import dev.slash3rss.slashclient.hud.social.Groups;
import dev.slash3rss.slashclient.hud.social.PictureScreen;
import dev.slash3rss.slashclient.hud.social.Social;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;

/**
 * Communities in the game's friends window (no launcher, made-up data): their rows with a logo,
 * mentions and unread, a community's chat with the authors' roles, a mention of us marked and a
 * deleted message; the channels (the announcements read-only for a plain member); the right-click
 * menu of a moderator (copy, reactions, delete, report) and on our own message (edit too), with the
 * quick reactions one row away; a new message pushed as an event, a reply with its quote and
 * reactions under a message; custom roles by the nick and an own channel (0.9.30); and the first
 * members, read only. The layout audit runs over all of it. Last, chats left without closing the
 * window: new messages are unread, and read again after coming back.
 */
public class GameCommunities implements FabricClientGameTest {
	@Override
	public void runTest(ClientGameTestContext context) {
		if (TestFilter.skip(context, getClass())) return;
		try (TestSingleplayerContext world = context.worldBuilder().create()) {
			context.waitTicks(40);
			world.getServer().runCommand("time set 6000");
			context.runOnClient(mc -> {
				CommunitiesTestHooks.sample();
				try {
					ClanLogos.sampleCommunityForTest(CommunitiesTestHooks.BIG, 3, logo());
				} catch (Exception e) {
					throw new RuntimeException(e);
				}
				dev.slash3rss.slashclient.hud.Compat.toasts(mc).clear();
				TestHooks.audit(true);
			});
			if (!context.computeOnClient(mc -> Communities.logo(Communities.community(CommunitiesTestHooks.BIG)) != null)) throw new AssertionError("The community's logo is not there");

			// the list: the communities under the groups, with mentions and unread
			FriendsScreen[] screen = new FriendsScreen[1];
			context.setScreen(() -> screen[0] = new FriendsScreen(null));
			context.waitTicks(10);
			context.takeScreenshot("communities-list");
			// a channel read in the launcher or on the phone: no longer unread here
			if (context.computeOnClient(mc -> Communities.community(CommunitiesTestHooks.SMALL).unread()) != 4) throw new AssertionError("The small one is not unread");
			context.runOnClient(mc -> CommunitiesTestHooks.readElsewhere(CommunitiesTestHooks.SMALL, CommunitiesTestHooks.SMALL_GENERAL));
			if (context.computeOnClient(mc -> Communities.community(CommunitiesTestHooks.SMALL).unread()) != 0) throw new AssertionError("A channel read elsewhere is still unread");

			// the big one's chat (we moderate it)
			context.runOnClient(mc -> screen[0].selectCommunity(CommunitiesTestHooks.BIG, null));
			context.waitTicks(10);
			context.takeScreenshot("communities-chat");

			// a member's message: copy, reactions, delete (moderation), report; an admin's: copy, reactions and report only
			List<String> theirs = rightClick(context, screen[0], 5);
			if (theirs.size() != 4) throw new AssertionError("A member's message's menu for a moderator: " + theirs);
			context.waitTicks(3);
			context.takeScreenshot("communities-menu-moderator");
			// "Reakcje…": the six quick ones and cancel in its place
			context.runOnClient(mc -> {
				double[] row = screen[0].menuRowForTest(1);
				ChatEditsTestHooks.click(screen[0], row[0], row[1], false);
			});
			context.waitTicks(3);
			if (context.computeOnClient(mc -> screen[0].menuForTest().size()) != 7) throw new AssertionError("The quick reactions' menu: " + context.computeOnClient(mc -> screen[0].menuForTest()));
			context.takeScreenshot("communities-menu-reactions");
			context.runOnClient(mc -> ChatEditsTestHooks.click(screen[0], 1, 1, true));
			List<String> admins = rightClick(context, screen[0], 4);
			if (admins.size() != 3) throw new AssertionError("An admin's message's menu for a moderator: " + admins);
			context.runOnClient(mc -> ChatEditsTestHooks.click(screen[0], 1, 1, true));
			// our own: edit, copy, reactions, delete
			List<String> own = rightClick(context, screen[0], 6);
			if (own.size() != 4) throw new AssertionError("Our message's menu: " + own);
			context.runOnClient(mc -> {
				double[] row = screen[0].menuRowForTest(0);
				ChatEditsTestHooks.click(screen[0], row[0], row[1], false);
			});
			context.waitTicks(3);
			if (context.computeOnClient(mc -> screen[0].editingForTest()) != 6) throw new AssertionError("Not editing our message");
			context.takeScreenshot("communities-editing");
			context.runOnClient(mc -> ChatEditsTestHooks.key(screen[0], InputConstants.KEY_ESCAPE));

			// a new message pushed by the server, mentioning us: in the chat at once (it is open)
			List<String> asked = new java.util.concurrent.CopyOnWriteArrayList<>();
			Social.fakeLauncher = path -> {
				if (path.endsWith("/read")) asked.add(path);
				return new com.google.gson.JsonObject();
			};
			context.runOnClient(mc -> CommunitiesTestHooks.incoming(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 7, "ola", "Ola", "@Ty mam już kamień, dzięki!", true));
			// and the server is told, so the launcher and the phone drop their badge (in real time, a moment after)
			long until = System.currentTimeMillis() + 1000;
			while (System.currentTimeMillis() < until) context.waitTick();
			Social.fakeLauncher = null;
			String told = context.computeOnClient(mc -> asked + " " + Communities.community(CommunitiesTestHooks.BIG).channel(CommunitiesTestHooks.GENERAL).unread() + " " + Communities.community(CommunitiesTestHooks.BIG).mentions());
			if (!told.equals("[/v1/communities/budn/channels/budn-g/read] 0 0")) throw new AssertionError("A message in the open channel, the server told and unread: " + told);
			if (context.computeOnClient(mc -> Communities.chat(CommunitiesTestHooks.GENERAL).size()) != 7) throw new AssertionError("The pushed message is not in the chat");
			context.waitTicks(3);
			context.takeScreenshot("communities-pushed");

			// reactions pushed under a message (one of them ours, lit) and a reply with its quote (server 0.9.27+)
			context.runOnClient(mc -> {
				CommunitiesTestHooks.reaction(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 7, "ola", "👍", true, 1);
				CommunitiesTestHooks.reaction(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 7, "me", "👍", true, 2);
				CommunitiesTestHooks.reaction(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 7, "kasia", "🔥", true, 1);
				CommunitiesTestHooks.reply(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 9, "kasia", "Kasia", "Zapisuję się!", 4, "Bartek", "Turniej w sobotę o 18:00, zapisy tutaj.");
			});
			Communities.Message reacted = context.computeOnClient(mc -> Communities.chat(CommunitiesTestHooks.GENERAL).stream().filter(m -> m.id() == 7).findFirst().orElseThrow());

			if (reacted.reactions().size() != 2 || reacted.reactions().get(0).count() != 2 || !reacted.reactions().get(0).me()) throw new AssertionError("The reactions: " + reacted.reactions());
			Communities.Message replied = context.computeOnClient(mc -> Communities.chat(CommunitiesTestHooks.GENERAL).stream().filter(m -> m.id() == 9).findFirst().orElseThrow());
			if (replied.replyId() != 4 || !"Bartek".equals(replied.replyAuthor())) throw new AssertionError("The reply's quote: " + replied);
			context.waitTicks(3);
			context.takeScreenshot("communities-reactions-reply");

			// a picture and a poll (server 0.9.30+): the picture as a thumbnail, the poll with its results as bars, live
			context.runOnClient(mc -> {
				try {
					dev.slash3rss.slashclient.hud.social.ChatImages.sampleCommunityForTest(CommunitiesTestHooks.PICTURE, picture());
				} catch (Exception e) {
					throw new RuntimeException(e);
				}
				CommunitiesTestHooks.picture(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 11, "kasia", "Kasia", 320, 180);
				CommunitiesTestHooks.poll(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 12, "bartek", "Bartek", "Kiedy budujemy zamek?",
					List.of("Sobota", "Niedziela", "Za tydzień"), List.of(3, 1, 0), false, System.currentTimeMillis() + 86_400_000L);
			});
			if (context.computeOnClient(mc -> Communities.image(11)) == null) throw new AssertionError("The picture is not kept with its message");
			if (context.computeOnClient(mc -> Communities.poll(12).total()) != 4) throw new AssertionError("The poll: " + context.computeOnClient(mc -> Communities.poll(12)));
			// someone voted: the results move
			context.runOnClient(mc -> CommunitiesTestHooks.pollResults(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 12, "Kiedy budujemy zamek?", List.of("Sobota", "Niedziela", "Za tydzień"), List.of(3, 2, 0), false));
			Communities.Poll moved = context.computeOnClient(mc -> Communities.poll(12));
			if (moved.total() != 5 || moved.percent(0) != 60 || !moved.open()) throw new AssertionError("The poll after a vote: " + moved);
			// a picture or a poll is not edited
			if (context.computeOnClient(mc -> Communities.canEdit(Communities.chat(CommunitiesTestHooks.GENERAL).stream().filter(m -> m.id() == 11).findFirst().orElseThrow()))) throw new AssertionError("A picture offered for editing");
			context.waitTicks(5);
			context.takeScreenshot("communities-picture-poll");
			List<String> pictureMenu = rightClick(context, screen[0], 11);
			if (pictureMenu.isEmpty()) throw new AssertionError("No menu on a picture");
			context.runOnClient(mc -> ChatEditsTestHooks.click(screen[0], 1, 1, true));
			// closed: no more votes
			context.runOnClient(mc -> CommunitiesTestHooks.pollResults(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 12, "Kiedy budujemy zamek?", List.of("Sobota", "Niedziela", "Za tydzień"), List.of(3, 2, 0), true));
			if (context.computeOnClient(mc -> Communities.poll(12).open())) throw new AssertionError("A closed poll still open");
			context.waitTicks(3);
			context.takeScreenshot("communities-poll-closed");

			// the picture taken down (server 0.9.36+): the message stays and says so
			context.runOnClient(mc -> CommunitiesTestHooks.pictureRemoved(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 11, "kasia", "Kasia", 320, 180));
			Communities.Image removed = context.computeOnClient(mc -> Communities.image(11));
			if (removed == null || !removed.removed()) throw new AssertionError("The removed picture: " + removed);
			context.waitTicks(3);
			context.takeScreenshot("communities-picture-removed");

			// a custom role (server 0.9.30+): the author's comes with their message, and goes when it comes without one
			// (Ala's from the sample: Bartek's went when his poll came without one)
			Communities.RoleTag ala = context.computeOnClient(mc -> Communities.customRole(CommunitiesTestHooks.BIG, "ala"));
			if (ala == null || !"Architekt".equals(ala.name())) throw new AssertionError("Ala's custom role: " + ala);
			if (context.computeOnClient(mc -> Communities.customRole(CommunitiesTestHooks.BIG, "bartek")) != null) throw new AssertionError("Bartek's custom role stayed after a message without one");
			context.runOnClient(mc -> CommunitiesTestHooks.incomingWithRole(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 31, "zbyszek", "Zbyszek", "Mam rolę VIP!", "VIP", "#22c55e"));
			Communities.RoleTag zbyszek = context.computeOnClient(mc -> Communities.customRole(CommunitiesTestHooks.BIG, "zbyszek"));
			if (zbyszek == null || zbyszek.color() != 0x22C55E) throw new AssertionError("Zbyszek's custom role: " + zbyszek);
			context.waitTicks(3);
			context.takeScreenshot("communities-custom-role");
			context.runOnClient(mc -> CommunitiesTestHooks.incoming(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 32, "zbyszek", "Zbyszek", "Już bez roli", false));
			if (context.computeOnClient(mc -> Communities.customRole(CommunitiesTestHooks.BIG, "zbyszek")) != null) throw new AssertionError("Zbyszek's custom role stayed");

			// an own channel (server 0.9.30+), by its name
			context.runOnClient(mc -> screen[0].selectCommunity(CommunitiesTestHooks.BIG, CommunitiesTestHooks.TRADE));
			context.waitTicks(5);
			context.takeScreenshot("communities-own-channel");


			// the announcements: we moderate but are not an admin, so read only
			context.runOnClient(mc -> screen[0].selectCommunity(CommunitiesTestHooks.BIG, CommunitiesTestHooks.NEWS));
			context.waitTicks(5);
			context.takeScreenshot("communities-announcements");

			// the first members, read only
			context.runOnClient(mc -> screen[0].selectCommunity(CommunitiesTestHooks.BIG, null));
			context.runOnClient(mc -> screen[0].toggleCommunityMembers());
			context.waitTicks(5);
			context.takeScreenshot("communities-members");
			context.runOnClient(mc -> screen[0].toggleCommunityMembers());

			// the layout audit over the window (the toasts below slide in from off screen)
			context.runOnClient(mc -> TestHooks.reportAudit());
			String problems = context.computeOnClient(mc -> String.join("\n", dev.slash3rss.slashclient.hud.ui.Ui.PROBLEMS));
			context.runOnClient(mc -> TestHooks.audit(false));
			if (!problems.isEmpty()) throw new AssertionError("Layout problems in the friends window:\n" + problems);

			// a message in another community where we want everything: a toast
			int before = context.computeOnClient(mc -> Social.toastsForTest());
			context.runOnClient(mc -> CommunitiesTestHooks.incoming(CommunitiesTestHooks.SMALL, CommunitiesTestHooks.SMALL_GENERAL, 21, "bartek", "Bartek", "Kto dziś trenuje?", false));
			if (context.computeOnClient(mc -> Social.toastsForTest()) != before + 1) throw new AssertionError("No toast for a community set to all messages");
			// in the big one (mentions only) a message without a mention makes none
			context.runOnClient(mc -> screen[0].selectCommunity(CommunitiesTestHooks.SMALL, CommunitiesTestHooks.SMALL_NEWS));
			context.runOnClient(mc -> CommunitiesTestHooks.incoming(CommunitiesTestHooks.BIG, CommunitiesTestHooks.GENERAL, 8, "ola", "Ola", "Bez wzmianki", false));
			if (context.computeOnClient(mc -> Social.toastsForTest()) != before + 1) throw new AssertionError("A toast for a community set to mentions only");
			context.waitTicks(5);
			context.takeScreenshot("communities-small");

			unreadOnceTheWindowIsReplaced(context, screen[0]);
			context.setScreen(() -> null);
			retriesAFailedPicture(context);
		}
		context.runOnClient(mc -> TestHooks.vanillaMenu());
	}

	/** A right click in the middle of a message; the menu's rows. */
	private static List<String> rightClick(ClientGameTestContext context, FriendsScreen screen, long id) {
		context.waitTicks(2);
		return context.computeOnClient(mc -> {
			int[] b = screen.bubbleOf(id);
			if (b == null) throw new AssertionError("Message " + id + " is not on screen");
			ChatEditsTestHooks.click(screen, b[0] + b[2] / 2.0, b[1] + b[3] / 2.0, true);
			return screen.menuForTest();
		});
	}

	/** A window over an open chat, or the game taking the chat away, leaves new messages unread; back in the chat they are read. */
	private static void unreadOnceTheWindowIsReplaced(ClientGameTestContext context, FriendsScreen screen) {
		// the community's channel (left open above), then a group's chat: unread under a picture, read after coming back
		pictureOver(context, screen);
		context.runOnClient(mc -> CommunitiesTestHooks.incoming(CommunitiesTestHooks.SMALL, CommunitiesTestHooks.SMALL_NEWS, 22, "bartek", "Bartek", "Trening przełożony", false));
		if (context.computeOnClient(mc -> Communities.community(CommunitiesTestHooks.SMALL).channel(CommunitiesTestHooks.SMALL_NEWS).unread()) != 1) throw new AssertionError("A channel under another window took a message as read");
		back(context, screen);
		if (context.computeOnClient(mc -> Communities.community(CommunitiesTestHooks.SMALL).channel(CommunitiesTestHooks.SMALL_NEWS).unread()) != 0) throw new AssertionError("Back in the channel, its message is still unread");

		context.runOnClient(mc -> {
			Groups.sampleForTest("me");
			screen.selectGroup("ekipa");
		});
		pictureOver(context, screen);
		event(context, "group-message", ChatEditsTestHooks.message(20, "ola", null, "ekipa", "Gdzie jesteście?", System.currentTimeMillis(), 0, false));
		if (context.computeOnClient(mc -> Groups.group("ekipa").unread()) != 1) throw new AssertionError("A group under another window took a message as read");
		back(context, screen);
		if (context.computeOnClient(mc -> Groups.group("ekipa").unread()) != 0) throw new AssertionError("Back in the group, its message is still unread");

		// a friend's chat, opened as the game does, then the game replaces the window: a toast and an unread message
		FriendsScreen[] friends = new FriendsScreen[1];
		context.setScreen(() -> {
			Social.viewing = ChatEditsTestHooks.FRIEND;
			return friends[0] = new FriendsScreen(null);
		});
		pictureOver(context, friends[0]);
		back(context, friends[0]);
		int toasts = context.computeOnClient(mc -> Social.toastsForTest());
		event(context, "message", ChatEditsTestHooks.message(20, ChatEditsTestHooks.FRIEND, "me", null, "Widzisz to?", System.currentTimeMillis(), 0, false));
		if (context.computeOnClient(mc -> Social.toastsForTest()) != toasts) throw new AssertionError("A toast for the chat on screen after coming back to it");
		context.setScreen(() -> null);
		event(context, "message", ChatEditsTestHooks.message(21, ChatEditsTestHooks.FRIEND, "me", null, "Halo?", System.currentTimeMillis(), 0, false));
		if (context.computeOnClient(mc -> Social.toastsForTest()) != toasts + 1) throw new AssertionError("No toast from a friend whose chat the game closed");
		if (context.computeOnClient(mc -> Social.friend(ChatEditsTestHooks.FRIEND).unread()) != 1) throw new AssertionError("A message after the game closed the chat is not unread");
	}

	private static void pictureOver(ClientGameTestContext context, FriendsScreen screen) {
		context.setScreen(() -> new PictureScreen(screen, CommunitiesTestHooks.PICTURE, "Kasia"));
	}

	/** Closes the window over the chat; the same friends window is back. */
	private static void back(ClientGameTestContext context, FriendsScreen screen) {
		context.runOnClient(mc -> dev.slash3rss.slashclient.hud.Compat.screen(mc).onClose());
		if (context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.Compat.screen(mc)) != screen) throw new AssertionError("The friends window did not come back");
		// the chat is marked read on a thread of its own
		context.waitTicks(5);
	}

	private static void event(ClientGameTestContext context, String type, com.google.gson.JsonObject message) {
		context.runOnClient(mc -> {
			try {
				ChatEditsTestHooks.event(type, message);
			} catch (Exception e) {
				throw new RuntimeException(e);
			}
		});
	}

	/** A made-up screenshot: sky, grass and a little house, 320×180. */
	/** A picture that failed to load (here: not a picture yet) is asked for again after a while, not shown as gone for good. */
	private static void retriesAFailedPicture(ClientGameTestContext context) {
		try {
			java.nio.file.Path file = java.nio.file.Files.createTempFile("slashclient-retry", ".png");
			java.nio.file.Files.write(file, new byte[] { 1, 2, 3 });
			long stamp = file.toFile().lastModified();
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.social.ChatImages.retryAfterForTest(1000));
			boolean failed = false;
			for (int i = 0; i < 100 && !failed; i++) {
				failed = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.social.ChatImages.file(file.toFile()).failed());
				context.waitTick();
			}
			if (!failed) throw new AssertionError("A broken picture never failed");
			// the same file (same time stamp, so the same picture) is now readable
			java.nio.file.Files.write(file, picture());
			file.toFile().setLastModified(stamp);
			boolean ready = false;
			for (int i = 0; i < 200 && !ready; i++) {
				ready = context.computeOnClient(mc -> dev.slash3rss.slashclient.hud.social.ChatImages.file(file.toFile()).ready());
				context.waitTick();
			}
			context.runOnClient(mc -> dev.slash3rss.slashclient.hud.social.ChatImages.retryAfterForTest(30_000));
			java.nio.file.Files.deleteIfExists(file);
			if (!ready) throw new AssertionError("A picture that failed once was never asked for again");
		} catch (java.io.IOException e) {
			throw new java.io.UncheckedIOException(e);
		}
	}

	private static byte[] picture() throws java.io.IOException {
		BufferedImage img = new BufferedImage(320, 180, BufferedImage.TYPE_INT_ARGB);
		Graphics2D g = img.createGraphics();
		g.setPaint(new java.awt.GradientPaint(0, 0, new Color(0x5EA8F2), 0, 120, new Color(0xBFE3FF)));
		g.fillRect(0, 0, 320, 120);
		g.setColor(new Color(0x4C8A2E));
		g.fillRect(0, 120, 320, 60);
		g.setColor(new Color(0x9A6B3F));
		g.fillRect(120, 70, 80, 50);
		g.setColor(new Color(0xA8322A));
		g.fillPolygon(new int[] { 112, 160, 208 }, new int[] { 72, 40, 72 }, 3);
		g.dispose();
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		ImageIO.write(img, "png", out);
		return out.toByteArray();
	}

	/** A made-up logo: a white tree in a teal ring, 64×64. */
	private static byte[] logo() throws java.io.IOException {
		BufferedImage img = new BufferedImage(64, 64, BufferedImage.TYPE_INT_ARGB);
		Graphics2D g = img.createGraphics();
		g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
		g.setColor(new Color(0x0F3C46));
		g.fillOval(2, 2, 60, 60);
		g.setColor(new Color(0x14B8A6));
		g.setStroke(new java.awt.BasicStroke(6));
		g.drawOval(5, 5, 54, 54);
		g.setColor(new Color(0xFAFAFA));
		g.fillPolygon(new int[] { 32, 18, 46 }, new int[] { 14, 46, 46 }, 3);
		g.fillRect(29, 46, 6, 6);
		g.dispose();
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		ImageIO.write(img, "png", out);
		return out.toByteArray();
	}
}

package dev.slash3rss.slashclient.hud.config;

import dev.slash3rss.slashclient.hud.SlashHud;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;

/** Writing the player's files so a crash or a killed game mid-write never leaves one empty or cut short. */
public final class SafeFiles {
	private SafeFiles() {}

	/** The text written aside, then put in the file's place at once (the old file stays whole until then). */
	public static void write(Path file, String text) throws IOException {
		write(file, text.getBytes(StandardCharsets.UTF_8));
	}

	/** The same for a file of bytes (the map's layers). */
	public static void write(Path file, byte[] data) throws IOException {
		Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
		try (FileChannel out = FileChannel.open(tmp, StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE)) {
			ByteBuffer bytes = ByteBuffer.wrap(data);
			while (bytes.hasRemaining()) out.write(bytes);
			// on disk before the move, or a power cut right after it could leave the new name on an empty file
			out.force(true);
		}
		try {
			Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
		} catch (AtomicMoveNotSupportedException e) {
			Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
		}
	}

	/**
	 * A file that could not be read, copied aside as "<name>.broken-<time>" before the next save writes over it:
	 * what the player had can still be got back by hand.
	 */
	public static void keepAside(Path file) {
		try {
			if (file != null && Files.exists(file)) Files.copy(file, file.resolveSibling(file.getFileName() + ".broken-" + System.currentTimeMillis()));
		} catch (Exception e) {
			SlashHud.LOG.warn("SlashClient: could not keep {} aside: {}", file, e.toString());
		}
	}
}

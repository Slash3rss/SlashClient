package dev.slash3rss.slashclient.hud;

import com.mojang.blaze3d.audio.SoundBuffer;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.resources.sounds.AbstractSoundInstance;
import net.minecraft.client.resources.sounds.Sound;
import net.minecraft.client.resources.sounds.SoundInstance;
import net.minecraft.client.sounds.SoundManager;
import net.minecraft.client.sounds.WeighedSoundEvents;
import net.minecraft.resources.Identifier;
import net.minecraft.sounds.SoundSource;
import net.minecraft.util.valueproviders.ConstantFloat;

import javax.sound.sampled.AudioFormat;
import javax.sound.sampled.AudioInputStream;
import javax.sound.sampled.AudioSystem;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;

/**
 * The player's own sounds: .ogg, .mp3 and .wav files put in config/slashclient-hud/sounds, picked like any other
 * notice sound ("file:<name>"). Each is decoded once (on the first play, off the game's thread) and handed to the
 * game's sound engine under a name of ours (SoundBufferMixin), so the game's volume sliders work on it as on the rest.
 * Only for this player: nothing is sent anywhere.
 */
public final class SoundFiles {
	private SoundFiles() {}

	/** What a picked file is stored as in the settings: this, then its file name. */
	public static final String PREFIX = "file:";
	/** Bigger files are not offered: a notice is a short sound, not a song. */
	public static final long MAX_BYTES = 1024 * 1024;
	/** And what plays is cut after this long, whatever the file holds. */
	private static final int MAX_SECONDS = 30;
	private static final String[] EXTENSIONS = { ".ogg", ".mp3", ".wav" };

	/** The game's name of a file's sound → the file's name. */
	private static final Map<String, String> IDS = new ConcurrentHashMap<>();
	/** A file's decoded sound, with the size and time of the file it came from (a changed file is decoded again). */
	private record Decoded(long size, long modified, CompletableFuture<SoundBuffer> buffer) {}
	private static final Map<String, Decoded> DECODED = new ConcurrentHashMap<>();

	public static Path folder() {
		return FabricLoader.getInstance().getConfigDir().resolve("slashclient-hud").resolve("sounds");
	}

	/** The folder, made if needed (for the "open the folder" button). */
	public static Path folderMade() {
		Path dir = folder();
		try {
			Files.createDirectories(dir);
		} catch (IOException ignored) {
			// opening it will say what is wrong
		}
		return dir;
	}

	/** For the test: the file the next pick takes instead of asking (null: the system's window asks). */
	public static volatile Path pickForTest;

	/**
	 * A sound file picked on the computer (the system's own "open" window), copied into the folder and handed to
	 * `chosen` as a settings value on the game's thread. A file too big, of another kind or one that cannot be copied
	 * says so in a toast instead.
	 */
	public static void pick(java.util.function.Consumer<String> chosen) {
		java.util.function.Consumer<Path> take = from -> {
			String value;
			try {
				value = copyIn(from);
			} catch (IOException e) {
				dev.slash3rss.slashclient.hud.social.Social.toast(net.minecraft.network.chat.Component.translatable("slashclient-hud.sounds.pickFailed").getString(), e.getMessage(), "bell-slash");
				return;
			}
			Minecraft.getInstance().execute(() -> chosen.accept(value));
		};
		if (pickForTest != null) {
			Path from = pickForTest;
			Thread.ofVirtual().start(() -> take.accept(from));
			return;
		}
		openWindow(from -> Thread.ofVirtual().start(() -> take.accept(from)));
	}

	//#if MC >= 26.3
	/** The window's callback and filter, kept alive until it answers (SDL calls back later). */
	private static org.lwjgl.sdl.SDL_DialogFileCallback dialogCallback;
	private static org.lwjgl.sdl.SDL_DialogFileFilter.Buffer dialogFilters;
	private static ByteBuffer dialogName, dialogPattern;

	/** The game's window is SDL's from 26.3: its own "open file" window, over the game, answering on the game's thread. */
	private static void openWindow(java.util.function.Consumer<Path> picked) {
		Minecraft mc = Minecraft.getInstance();
		mc.execute(() -> {
			freeWindow();
			dialogName = org.lwjgl.system.MemoryUtil.memUTF8(net.minecraft.network.chat.Component.translatable("slashclient-hud.sounds.pickTitle").getString());
			dialogPattern = org.lwjgl.system.MemoryUtil.memUTF8("ogg;mp3;wav");
			dialogFilters = org.lwjgl.sdl.SDL_DialogFileFilter.calloc(1);
			dialogFilters.get(0).name(dialogName).pattern(dialogPattern);
			dialogCallback = org.lwjgl.sdl.SDL_DialogFileCallback.create((userdata, list, filter) -> {
				Path from = null;
				// a list of paths ending with NULL; NULL itself on an error, an empty list when cancelled
				long first = list == 0 ? 0 : org.lwjgl.system.MemoryUtil.memGetAddress(list);
				if (first != 0) from = Path.of(org.lwjgl.system.MemoryUtil.memUTF8(first));
				Path chosen = from;
				mc.execute(SoundFiles::freeWindow);
				if (chosen != null) picked.accept(chosen);
			});
			org.lwjgl.sdl.SDLDialog.SDL_ShowOpenFileDialog(dialogCallback, 0L, mc.getWindow().handle(), dialogFilters, (CharSequence) null, false);
		});
	}

	private static void freeWindow() {
		if (dialogCallback != null) dialogCallback.free();
		if (dialogFilters != null) dialogFilters.free();
		if (dialogName != null) org.lwjgl.system.MemoryUtil.memFree(dialogName);
		if (dialogPattern != null) org.lwjgl.system.MemoryUtil.memFree(dialogPattern);
		dialogCallback = null;
		dialogFilters = null;
		dialogName = dialogPattern = null;
	}
	//#else
	//$ /** Before 26.3 the game has LWJGL's tinyfd: the system's "open file" window, off the game's thread so it does not freeze. */
	//$ private static void openWindow(java.util.function.Consumer<Path> picked) {
	//$ 	Thread picker = new Thread(() -> {
	//$ 		String path;
	//$ 		try (org.lwjgl.system.MemoryStack stack = org.lwjgl.system.MemoryStack.stackPush()) {
	//$ 			var filters = stack.mallocPointer(EXTENSIONS.length);
	//$ 			for (String e : EXTENSIONS) filters.put(stack.UTF8("*" + e));
	//$ 			filters.flip();
	//$ 			path = org.lwjgl.util.tinyfd.TinyFileDialogs.tinyfd_openFileDialog(
	//$ 				net.minecraft.network.chat.Component.translatable("slashclient-hud.sounds.pickTitle").getString(), null, filters, ".ogg, .mp3, .wav", false);
	//$ 		}
	//$ 		if (path != null) picked.accept(Path.of(path));
	//$ 	}, "SlashClient sound picker");
	//$ 	picker.setDaemon(true);
	//$ 	picker.start();
	//$ }
	//#endif

	/**
	 * A file copied into the folder under its own name ("name (2).ogg" when another file has it), or the one there
	 * already when it is the same; the settings value. A file too big or of another kind is refused, said why.
	 */
	/** For the test: a file copied in as the "Pick a file…" button does. */
	public static String copyInForTest(Path from) throws IOException {
		return copyIn(from);
	}

	static String copyIn(Path from) throws IOException {
		String name = from.getFileName().toString();
		String lower = name.toLowerCase(Locale.ROOT);
		boolean known = false;
		for (String e : EXTENSIONS) known |= lower.endsWith(e);
		if (!known) throw new IOException(net.minecraft.network.chat.Component.translatable("slashclient-hud.sounds.pickKind").getString());
		if (!Files.isRegularFile(from)) throw new IOException(net.minecraft.network.chat.Component.translatable("slashclient-hud.sounds.pickGone").getString());
		if (Files.size(from) > MAX_BYTES) throw new IOException(net.minecraft.network.chat.Component.translatable("slashclient-hud.sounds.pickBig").getString());
		Path dir = folderMade();
		if (from.toAbsolutePath().normalize().getParent() != null && from.toAbsolutePath().normalize().getParent().equals(dir.toAbsolutePath().normalize())) return PREFIX + name;
		int dot = name.lastIndexOf('.');
		String base = name.substring(0, dot), ext = name.substring(dot);
		Path to = dir.resolve(name);
		for (int n = 2; Files.exists(to); n++) {
			if (Files.size(to) == Files.size(from) && java.util.Arrays.equals(Files.readAllBytes(to), Files.readAllBytes(from))) return PREFIX + to.getFileName();
			to = dir.resolve(base + " (" + n + ")" + ext);
		}
		Files.copy(from, to);
		return PREFIX + to.getFileName();
	}

	/** The files offered now, as settings values ("file:dzwonek.mp3"), by name. */
	public static List<String> offered() {
		List<String> out = new ArrayList<>();
		Path dir = folder();
		if (!Files.isDirectory(dir)) return out;
		try (Stream<Path> files = Files.list(dir)) {
			files.filter(SoundFiles::usable).map(p -> PREFIX + p.getFileName()).sorted(String.CASE_INSENSITIVE_ORDER).forEach(out::add);
		} catch (IOException ignored) {
			// an unreadable folder offers nothing
		}
		return out;
	}

	private static boolean usable(Path p) {
		String name = p.getFileName().toString().toLowerCase(Locale.ROOT);
		boolean known = false;
		for (String e : EXTENSIONS) known |= name.endsWith(e);
		try {
			return known && Files.isRegularFile(p) && Files.size(p) <= MAX_BYTES;
		} catch (IOException e) {
			return false;
		}
	}

	/** A settings value's name as shown: the file's name without its extension. */
	public static String label(String value) {
		String name = value.substring(PREFIX.length());
		int dot = name.lastIndexOf('.');
		return dot > 0 ? name.substring(0, dot) : name;
	}

	/**
	 * Plays a picked file at `volume` (0–1, already with the all-sounds slider); false when the file is gone, too big or
	 * not something we read, so the caller rings its usual sound instead.
	 */
	public static boolean play(String value, float pitch, float volume) {
		if (!value.startsWith(PREFIX)) return false;
		String name = value.substring(PREFIX.length());
		// only a plain name inside the folder, never a path out of it
		if (name.isEmpty() || name.contains("/") || name.contains("\\") || name.contains("..")) return false;
		Path file;
		try {
			file = folder().resolve(name);
		} catch (java.nio.file.InvalidPathException e) {
			// a name from somebody else's code that this system cannot have ("Hit?.mp3" on Windows)
			return false;
		}
		if (!usable(file)) return false;
		String id = Integer.toHexString(name.toLowerCase(Locale.ROOT).hashCode()) + Integer.toHexString(name.length());
		IDS.put(id, name);
		Minecraft.getInstance().getSoundManager().play(new FileSound(Identifier.fromNamespaceAndPath(SlashHud.ID, "custom/" + id), pitch, volume));
		return true;
	}

	/** For SoundBufferMixin: the sound of one of our files, or null when `path` is not one ("sounds/custom/<id>.ogg"). */
	public static CompletableFuture<SoundBuffer> buffer(Identifier path) {
		if (!SlashHud.ID.equals(path.getNamespace()) || !path.getPath().startsWith("sounds/custom/")) return null;
		String id = path.getPath().substring("sounds/custom/".length()).replace(".ogg", "");
		String name = IDS.get(id);
		engineAsked++;
		if (name == null) return CompletableFuture.failedFuture(new IOException("unknown sound " + id));
		Path file = folder().resolve(name);
		long size, modified;
		try {
			size = Files.size(file);
			modified = Files.getLastModifiedTime(file).toMillis();
		} catch (IOException e) {
			return CompletableFuture.failedFuture(e);
		}
		Decoded d = DECODED.get(name);
		if (d != null && d.size() == size && d.modified() == modified && !d.buffer().isCompletedExceptionally()) return d.buffer();
		if (d != null) d.buffer().thenAccept(SoundBuffer::discardAlBuffer);
		CompletableFuture<SoundBuffer> decoding = CompletableFuture.supplyAsync(() -> {
			try {
				return decode(file);
			} catch (Exception e) {
				SlashHud.LOG.warn("SlashClient: cannot play the sound file {}: {}", name, e.toString());
				throw new java.util.concurrent.CompletionException(e);
			}
		});
		DECODED.put(name, new Decoded(size, modified, decoding));
		return decoding;
	}

	/** The game's sound engine started again (another device): our sounds are uploaded to it anew. */
	public static void clear() {
		for (Decoded d : DECODED.values()) d.buffer().thenAccept(SoundBuffer::discardAlBuffer);
		DECODED.clear();
	}

	// ---------- reading the files ----------

	/** How many times the game's sound engine asked for one of our files (for the in-game test). */
	public static volatile int engineAsked;

	/** How many bytes of sound the last file decoded to (for the in-game test). */
	public static volatile int lastDecodedBytes = -1;

	/** A file's sound as the engine plays it (also for the in-game test). */
	public static SoundBuffer decode(Path file) throws Exception {
		String name = file.getFileName().toString().toLowerCase(Locale.ROOT);
		try (InputStream in = new BufferedInputStream(Files.newInputStream(file))) {
			if (name.endsWith(".ogg")) return ogg(in);
			if (name.endsWith(".mp3")) return mp3(in);
			return wav(in);
		}
	}

	/** Through the game's own reader of its sounds. */
	private static SoundBuffer ogg(InputStream in) throws IOException {
		//#if MC >= 1.20.5
		try (var stream = new net.minecraft.client.sounds.JOrbisAudioStream(in)) {
			return cut(stream.readAll(), stream.getFormat());
		}
		//#endif
		//#if MC < 1.20.5
		//$ try (var stream = new com.mojang.blaze3d.audio.OggAudioStream(in)) {
		//$ 	return cut(stream.readAll(), stream.getFormat());
		//$ }
		//#endif
	}

	/** Java's own reader, turned into 16-bit sound the engine plays (at most two channels). */
	private static SoundBuffer wav(InputStream in) throws Exception {
		try (AudioInputStream source = AudioSystem.getAudioInputStream(in)) {
			AudioFormat from = source.getFormat();
			AudioFormat to = new AudioFormat(AudioFormat.Encoding.PCM_SIGNED, from.getSampleRate(), 16, Math.min(2, from.getChannels()),
				Math.min(2, from.getChannels()) * 2, from.getSampleRate(), false);
			try (AudioInputStream pcm = AudioSystem.getAudioInputStream(to, source)) {
				int most = (int) (to.getSampleRate() * to.getFrameSize() * MAX_SECONDS);
				byte[] bytes = pcm.readNBytes(most);
				lastDecodedBytes = bytes.length;
				return new SoundBuffer(direct(bytes, bytes.length), to);
			}
		}
	}

	/** JLayer's decoder, frame by frame, until the end or MAX_SECONDS. */
	private static SoundBuffer mp3(InputStream in) throws Exception {
		javazoom.jl.decoder.Bitstream bits = new javazoom.jl.decoder.Bitstream(in);
		javazoom.jl.decoder.Decoder decoder = new javazoom.jl.decoder.Decoder();
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		int rate = 0, channels = 0;
		try {
			javazoom.jl.decoder.Header header;
			while ((header = bits.readFrame()) != null) {
				javazoom.jl.decoder.SampleBuffer samples = (javazoom.jl.decoder.SampleBuffer) decoder.decodeFrame(header, bits);
				rate = samples.getSampleFrequency();
				channels = samples.getChannelCount();
				short[] pcm = samples.getBuffer();
				for (int i = 0; i < samples.getBufferLength(); i++) {
					out.write(pcm[i] & 0xFF);
					out.write((pcm[i] >> 8) & 0xFF);
				}
				bits.closeFrame();
				if (rate > 0 && out.size() >= rate * channels * 2L * MAX_SECONDS) break;
			}
		} finally {
			bits.close();
		}
		if (rate == 0 || channels == 0) throw new IOException("no sound in the MP3 file");
		AudioFormat format = new AudioFormat(rate, 16, channels, true, false);
		byte[] bytes = out.toByteArray();
		lastDecodedBytes = bytes.length;
		return new SoundBuffer(direct(bytes, bytes.length), format);
	}

	/** The engine's sound, at most MAX_SECONDS of it. */
	private static SoundBuffer cut(ByteBuffer all, AudioFormat format) {
		int most = (int) (format.getSampleRate() * format.getFrameSize() * MAX_SECONDS);
		if (all.remaining() > most) all.limit(all.position() + most - most % format.getFrameSize());
		lastDecodedBytes = all.remaining();
		return new SoundBuffer(all, format);
	}

	private static ByteBuffer direct(byte[] bytes, int length) {
		ByteBuffer buffer = ByteBuffer.allocateDirect(length).order(ByteOrder.nativeOrder());
		buffer.put(bytes, 0, length).flip();
		return buffer;
	}

	// ---------- the sound as the game plays it ----------

	/** One play of a file: like the game's interface sounds (heard the same everywhere, under the "Interface" slider). */
	private static final class FileSound extends AbstractSoundInstance {
		private final Identifier id;

		FileSound(Identifier id, float pitch, float volume) {
			//#if MC >= 1.21.6
			super(id, SoundSource.UI, SoundInstance.createUnseededRandom());
			//#endif
			//#if MC < 1.21.6
			//$ super(id, SoundSource.MASTER, SoundInstance.createUnseededRandom());
			//#endif
			this.id = id;
			this.volume = volume;
			this.pitch = pitch;
			this.relative = true;
			this.attenuation = SoundInstance.Attenuation.NONE;
		}

		/** Our own sound, not one the game knows from its sounds.json. */
		private Sound own() {
			//#if MC >= 1.21
			return new Sound(id, ConstantFloat.of(1f), ConstantFloat.of(1f), 1, Sound.Type.FILE, false, false, 16);
			//#endif
			//#if MC < 1.21
			//$ return new Sound(id.toString(), ConstantFloat.of(1f), ConstantFloat.of(1f), 1, Sound.Type.FILE, false, false, 16);
			//#endif
		}

		//#if MC >= 26.4
		@Override
		public boolean resolveAndSelectSound(SoundManager manager) {
			soundEvent = new WeighedSoundEvents(null);
			sound = own();
			return true;
		}
		//#elif MC >= 26.3
		//$ @Override
		//$ public WeighedSoundEvents getOrResolve(SoundManager manager) {
			if (soundEvent == null) {
		//$ 		soundEvent = new WeighedSoundEvents(id, null);
		//$ 		sound = own();
		//$ 	}
		//$ 	return soundEvent;
		//$ }
		//#endif
		//#if MC < 26.3
		//$ @Override
		//$ public WeighedSoundEvents resolve(SoundManager manager) {
		//$ 	sound = own();
		//$ 	return new WeighedSoundEvents(id, null);
		//$ }
		//#endif
	}
}

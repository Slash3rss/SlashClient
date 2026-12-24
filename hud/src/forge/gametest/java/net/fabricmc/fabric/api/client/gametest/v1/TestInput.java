package net.fabricmc.fabric.api.client.gametest.v1;

import com.mojang.blaze3d.platform.InputConstants;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Options;

import java.util.HashSet;
import java.util.Set;
import java.util.function.Function;

/** The player's hands: given to the game through the window's own callbacks, the same in every version. */
public final class TestInput {
	//#if MC >= 26.3
	private static final InputConstants.Type KEYBOARD = InputConstants.Type.KEYBOARD;
	//#else
	//$ private static final InputConstants.Type KEYBOARD = InputConstants.Type.KEYSYM;
	//#endif
	private static final Set<InputConstants.Key> DOWN = new HashSet<>();

	private final ClientGameTestContext context;

	public TestInput(ClientGameTestContext context) {
		this.context = context;
	}

	/** For the game's own question about a held key (mixin.TestKeysMixin). */
	public static boolean isDown(int key) {
		synchronized (DOWN) {
			return DOWN.contains(KEYBOARD.getOrCreate(key));
		}
	}

	public static void releaseAll(ClientGameTestContext context) {
		Set<InputConstants.Key> all;
		synchronized (DOWN) {
			all = Set.copyOf(DOWN);
		}
		all.forEach(new TestInput(context)::releaseKey);
	}

	private static long window(Minecraft mc) {
		//#if MC >= 1.21.9
		return mc.getWindow().handle();
		//#else
		//$ return mc.getWindow().getWindow();
		//#endif
	}

	private static void send(Minecraft mc, InputConstants.Key key, int action) {
		//#if MC >= 26.3
		// SDL's window: its events end in these methods, and a key's number is its place on the keyboard
		long w = window(mc);
		if (key.getType() == InputConstants.Type.MOUSE) mc.mouseHandler.onButton(w, new net.minecraft.client.input.MouseButtonInfo(key.getValue(), 0), action);
		else {
			int code = org.lwjgl.sdl.SDLKeyboard.SDL_GetKeyFromScancode(key.getValue(), (short) 0, false);
			//#if MC >= 26.4
			mc.keyboardHandler.keyPress(w, action, new net.minecraft.client.input.KeyEvent(key.getValue(), code, 0, false));
			//#else
			//$ mc.keyboardHandler.keyPress(w, action, new net.minecraft.client.input.KeyEvent(key.getValue(), code, 0));
			//#endif
		}
		//#else
		//$ long w = window(mc);
		//$ if (key.getType() == InputConstants.Type.MOUSE) {
		//$ 	var game = org.lwjgl.glfw.GLFW.glfwSetMouseButtonCallback(w, null);
		//$ 	org.lwjgl.glfw.GLFW.glfwSetMouseButtonCallback(w, game);
		//$ 	game.invoke(w, key.getValue(), action, 0);
		//$ } else {
		//$ 	var game = org.lwjgl.glfw.GLFW.glfwSetKeyCallback(w, null);
		//$ 	org.lwjgl.glfw.GLFW.glfwSetKeyCallback(w, game);
		//$ 	boolean code = key.getType() == InputConstants.Type.SCANCODE;
		//$ 	game.invoke(w, code ? org.lwjgl.glfw.GLFW.GLFW_KEY_UNKNOWN : key.getValue(), code ? key.getValue() : 0, action, 0);
		//$ }
		//#endif
	}

	public void holdKey(InputConstants.Key key) {
		synchronized (DOWN) {
			if (!DOWN.add(key)) return;
		}
		context.runOnClient(mc -> send(mc, key, 1));
	}

	public void releaseKey(InputConstants.Key key) {
		synchronized (DOWN) {
			if (!DOWN.remove(key)) return;
		}
		context.runOnClient(mc -> send(mc, key, 0));
	}

	public void pressKey(InputConstants.Key key) {
		holdKey(key);
		releaseKey(key);
		context.waitTick();
	}

	public void holdKey(int key) {
		holdKey(KEYBOARD.getOrCreate(key));
	}

	public void releaseKey(int key) {
		releaseKey(KEYBOARD.getOrCreate(key));
	}

	public void pressKey(int key) {
		pressKey(KEYBOARD.getOrCreate(key));
	}

	private InputConstants.Key bound(KeyMapping mapping) {
		if (mapping.isUnbound()) throw new AssertionError("Cannot press " + mapping.getName() + ": no key is set for it");
		return mapping.getKey();
	}

	public void holdKey(KeyMapping mapping) {
		holdKey(bound(mapping));
	}

	public void releaseKey(KeyMapping mapping) {
		releaseKey(bound(mapping));
	}

	public void pressKey(KeyMapping mapping) {
		pressKey(bound(mapping));
	}

	public void holdKey(Function<Options, KeyMapping> mapping) {
		KeyMapping key = context.computeOnClient(mc -> mapping.apply(mc.options));
		holdKey(key);
	}

	public void releaseKey(Function<Options, KeyMapping> mapping) {
		KeyMapping key = context.computeOnClient(mc -> mapping.apply(mc.options));
		releaseKey(key);
	}

	public void pressKey(Function<Options, KeyMapping> mapping) {
		KeyMapping key = context.computeOnClient(mc -> mapping.apply(mc.options));
		pressKey(key);
	}

	public void holdKeyFor(Function<Options, KeyMapping> mapping, int ticks) {
		holdKey(mapping);
		context.waitTicks(ticks);
		releaseKey(mapping);
	}

	public void holdKeyFor(int key, int ticks) {
		holdKey(key);
		context.waitTicks(ticks);
		releaseKey(key);
	}

	public void holdMouse(int button) {
		holdKey(InputConstants.Type.MOUSE.getOrCreate(button));
	}

	public void releaseMouse(int button) {
		releaseKey(InputConstants.Type.MOUSE.getOrCreate(button));
	}

	public void pressMouse(int button) {
		pressKey(InputConstants.Type.MOUSE.getOrCreate(button));
	}

	public void holdShift() {
		holdKey(InputConstants.KEY_LSHIFT);
	}

	public void releaseShift() {
		releaseKey(InputConstants.KEY_LSHIFT);
	}

	public void holdControl() {
		holdKey(InputConstants.KEY_LCONTROL);
	}

	public void releaseControl() {
		releaseKey(InputConstants.KEY_LCONTROL);
	}

	public void holdAlt() {
		holdKey(InputConstants.KEY_LALT);
	}

	public void releaseAlt() {
		releaseKey(InputConstants.KEY_LALT);
	}

	public void typeChars(String text) {
		//#if MC >= 26.3
		context.runOnClient(mc -> mc.keyboardHandler.textInput(window(mc), text));
		//#else
		//$ context.runOnClient(mc -> {
		//$ 	long w = window(mc);
		//$ 	var game = org.lwjgl.glfw.GLFW.glfwSetCharModsCallback(w, null);
		//$ 	org.lwjgl.glfw.GLFW.glfwSetCharModsCallback(w, game);
		//$ 	var plain = org.lwjgl.glfw.GLFW.glfwSetCharCallback(w, null);
		//$ 	org.lwjgl.glfw.GLFW.glfwSetCharCallback(w, plain);
		//$ 	text.codePoints().forEach(c -> {
		//$ 		if (game != null) game.invoke(w, c, 0);
		//$ 		else plain.invoke(w, c);
		//$ 	});
		//$ });
		//#endif
	}

	public void scroll(double amount) {
		scroll(0, amount);
	}

	public void scroll(double x, double y) {
		//#if MC >= 26.3
		context.runOnClient(mc -> mc.mouseHandler.onScroll(window(mc), x, y));
		//#else
		//$ context.runOnClient(mc -> {
		//$ 	long w = window(mc);
		//$ 	var game = org.lwjgl.glfw.GLFW.glfwSetScrollCallback(w, null);
		//$ 	org.lwjgl.glfw.GLFW.glfwSetScrollCallback(w, game);
		//$ 	game.invoke(w, x, y);
		//$ });
		//#endif
	}

	public void setCursorPos(double x, double y) {
		context.runOnClient(mc -> cursor(mc, x, y));
	}

	public void moveCursor(double dx, double dy) {
		context.runOnClient(mc -> cursor(mc, pointerX(mc) + dx, pointerY(mc) + dy));
	}

	/** Where the pointer is on the window (26.4 tells it only in the menus' scaled pixels). */
	private static double pointerX(Minecraft mc) {
		//#if MC >= 26.4
		return mc.mouseHandler.getScaledXPos(mc.getWindow()) * mc.getWindow().getScreenWidth() / mc.getWindow().getGuiScaledWidth();
		//#else
		//$ return mc.mouseHandler.xpos();
		//#endif
	}

	private static double pointerY(Minecraft mc) {
		//#if MC >= 26.4
		return mc.mouseHandler.getScaledYPos(mc.getWindow()) * mc.getWindow().getScreenHeight() / mc.getWindow().getGuiScaledHeight();
		//#else
		//$ return mc.mouseHandler.ypos();
		//#endif
	}

	private static void cursor(Minecraft mc, double x, double y) {
		//#if MC >= 26.3
		mc.mouseHandler.onMove(window(mc), x, y, x - pointerX(mc), y - pointerY(mc));
		//#else
		//$ long w = window(mc);
		//$ var game = org.lwjgl.glfw.GLFW.glfwSetCursorPosCallback(w, null);
		//$ org.lwjgl.glfw.GLFW.glfwSetCursorPosCallback(w, game);
		//$ game.invoke(w, x, y);
		//#endif
	}

	public void resizeWindow(int width, int height) {
		//#if MC >= 26.3
		context.runOnClient(mc -> org.lwjgl.sdl.SDLVideo.SDL_SetWindowSize(window(mc), width, height));
		context.waitFor(mc -> mc.getWindow().getWidth() == width && mc.getWindow().getHeight() == height);
		//#else
		//$ context.runOnClient(mc -> {
		//$ 	org.lwjgl.glfw.GLFW.glfwSetWindowSize(window(mc), width, height);
		//$ 	for (int i = 0; i < 200 && (mc.getWindow().getWidth() != width || mc.getWindow().getHeight() != height); i++) {
		//$ 		java.util.concurrent.locks.LockSupport.parkNanos(10_000_000);
		//$ 		org.lwjgl.glfw.GLFW.glfwPollEvents();
		//$ 	}
		//$ 	if (mc.getWindow().getWidth() != width || mc.getWindow().getHeight() != height) throw new AssertionError("The window did not change to " + width + "x" + height);
		//$ });
		//#endif
	}
}

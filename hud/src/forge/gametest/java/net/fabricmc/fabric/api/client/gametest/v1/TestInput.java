package net.fabricmc.fabric.api.client.gametest.v1;

import com.mojang.blaze3d.platform.InputConstants;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Options;
import org.lwjgl.glfw.GLFW;

import java.util.HashSet;
import java.util.Set;
import java.util.function.Function;

/** The player's hands: given to the game through the window's own callbacks, the same in every version. */
public final class TestInput {
	private static final Set<InputConstants.Key> DOWN = new HashSet<>();

	private final ClientGameTestContext context;

	public TestInput(ClientGameTestContext context) {
		this.context = context;
	}

	/** For the game's own question about a held key (mixin.TestKeysMixin). */
	public static boolean isDown(int key) {
		synchronized (DOWN) {
			return DOWN.contains(InputConstants.Type.KEYSYM.getOrCreate(key));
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
		long w = window(mc);
		if (key.getType() == InputConstants.Type.MOUSE) {
			var game = GLFW.glfwSetMouseButtonCallback(w, null);
			GLFW.glfwSetMouseButtonCallback(w, game);
			game.invoke(w, key.getValue(), action, 0);
		} else {
			var game = GLFW.glfwSetKeyCallback(w, null);
			GLFW.glfwSetKeyCallback(w, game);
			boolean code = key.getType() == InputConstants.Type.SCANCODE;
			game.invoke(w, code ? GLFW.GLFW_KEY_UNKNOWN : key.getValue(), code ? key.getValue() : 0, action, 0);
		}
	}

	public void holdKey(InputConstants.Key key) {
		synchronized (DOWN) {
			if (!DOWN.add(key)) return;
		}
		context.runOnClient(mc -> send(mc, key, GLFW.GLFW_PRESS));
	}

	public void releaseKey(InputConstants.Key key) {
		synchronized (DOWN) {
			if (!DOWN.remove(key)) return;
		}
		context.runOnClient(mc -> send(mc, key, GLFW.GLFW_RELEASE));
	}

	public void pressKey(InputConstants.Key key) {
		holdKey(key);
		releaseKey(key);
		context.waitTick();
	}

	public void holdKey(int key) {
		holdKey(InputConstants.Type.KEYSYM.getOrCreate(key));
	}

	public void releaseKey(int key) {
		releaseKey(InputConstants.Type.KEYSYM.getOrCreate(key));
	}

	public void pressKey(int key) {
		pressKey(InputConstants.Type.KEYSYM.getOrCreate(key));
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
		context.runOnClient(mc -> {
			long w = window(mc);
			var game = GLFW.glfwSetCharModsCallback(w, null);
			GLFW.glfwSetCharModsCallback(w, game);
			var plain = GLFW.glfwSetCharCallback(w, null);
			GLFW.glfwSetCharCallback(w, plain);
			text.codePoints().forEach(c -> {
				if (game != null) game.invoke(w, c, 0);
				else plain.invoke(w, c);
			});
		});
	}

	public void scroll(double amount) {
		scroll(0, amount);
	}

	public void scroll(double x, double y) {
		context.runOnClient(mc -> {
			long w = window(mc);
			var game = GLFW.glfwSetScrollCallback(w, null);
			GLFW.glfwSetScrollCallback(w, game);
			game.invoke(w, x, y);
		});
	}

	public void setCursorPos(double x, double y) {
		context.runOnClient(mc -> cursor(mc, x, y));
	}

	public void moveCursor(double dx, double dy) {
		context.runOnClient(mc -> cursor(mc, mc.mouseHandler.xpos() + dx, mc.mouseHandler.ypos() + dy));
	}

	private static void cursor(Minecraft mc, double x, double y) {
		long w = window(mc);
		var game = GLFW.glfwSetCursorPosCallback(w, null);
		GLFW.glfwSetCursorPosCallback(w, game);
		game.invoke(w, x, y);
	}

	public void resizeWindow(int width, int height) {
		context.runOnClient(mc -> {
			GLFW.glfwSetWindowSize(window(mc), width, height);
			for (int i = 0; i < 200 && (mc.getWindow().getWidth() != width || mc.getWindow().getHeight() != height); i++) {
				java.util.concurrent.locks.LockSupport.parkNanos(10_000_000);
				GLFW.glfwPollEvents();
			}
			if (mc.getWindow().getWidth() != width || mc.getWindow().getHeight() != height) throw new AssertionError("The window did not change to " + width + "x" + height);
		});
	}
}

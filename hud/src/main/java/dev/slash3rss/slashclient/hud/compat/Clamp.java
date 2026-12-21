//#if MC >= 26.4
package dev.slash3rss.slashclient.hud.compat;

/** Mth.clamp as it was before 26.4: crossed bounds give the upper one, never an error. */
public final class Clamp {
	private Clamp() {}

	public static int clamp(int value, int min, int max) {
		return Math.min(Math.max(value, min), max);
	}

	public static long clamp(long value, long min, long max) {
		return Math.min(Math.max(value, min), max);
	}

	public static float clamp(float value, float min, float max) {
		return value < min ? min : Math.min(value, max);
	}

	public static double clamp(double value, double min, double max) {
		return value < min ? min : Math.min(value, max);
	}
}
//#endif

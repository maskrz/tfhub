package pl.tfhub.api.common.search;

import java.util.Locale;

/** Builds LIKE patterns in which "%" and "_" typed by the user are ordinary characters. */
public final class LikePatterns {

	public static final char ESCAPE = '\\';

	private LikePatterns() {
	}

	/** Matches values containing the text; compare it with a lower-cased column. */
	public static String contains(String text) {
		return "%" + escape(text.toLowerCase(Locale.ROOT)) + "%";
	}

	public static String escape(String text) {
		return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
	}
}

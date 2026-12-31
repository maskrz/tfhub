package pl.tfhub.api.common.search;

import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Shared rules of the lists that are searched on the server and loaded in parts. */
public final class ListSearch {

	public static final int DEFAULT_LIMIT = 25;
	public static final int MAX_LIMIT = 200;

	private static final Locale POLISH = Locale.forLanguageTag("pl-PL");

	private ListSearch() {
	}

	/** Rejects an impossible part of the list or range of dates with status 400. */
	public static void requireValid(int offset, int limit, LocalDate fromDate, LocalDate toDate) {
		if (offset < 0 || limit < 1 || limit > MAX_LIMIT
				|| (fromDate != null && toDate != null && fromDate.isAfter(toDate))) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid search parameters");
		}
	}

	/** Every word of the query must occur in the SQL text expression; Polish letters ignore case. */
	public static void addWords(
			List<String> conditions, Map<String, Object> params, String expression, String query) {
		if (query == null || query.isBlank()) {
			return;
		}
		String[] words = query.strip().toLowerCase(POLISH).split("\\s+");
		for (int index = 0; index < words.length; index++) {
			conditions.add("strpos(LOWER((" + expression + ") COLLATE \"pl-x-icu\"), :word" + index + ") > 0");
			params.put("word" + index, words[index]);
		}
	}

	/** Orders by a name in Polish, with "60 m" before "100 m". */
	public static String byName(String expression, String direction) {
		return """
				regexp_replace(%1$s, '[0-9].*$', '') COLLATE "pl-x-icu" %2$s,
				CAST(substring(%1$s from '[0-9]+') AS NUMERIC) %2$s NULLS %3$s,
				%1$s COLLATE "pl-x-icu" %2$s
				""".formatted(expression, direction, "ASC".equals(direction) ? "FIRST" : "LAST");
	}
}

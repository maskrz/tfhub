package pl.tfhub.api.result.dto.request;

import java.time.LocalDate;
import java.util.List;
import pl.tfhub.api.result.enums.ResultType;

/** Filters of the results list; {@code offset} and {@code limit} count groups of one date and test. */
public record ResultSearch(
		String query,
		Long athleteId,
		Long testId,
		LocalDate fromDate,
		LocalDate toDate,
		ResultType type,
		List<Long> groupIds,
		boolean oldestFirst,
		int offset,
		int limit) {

	public static final int DEFAULT_LIMIT = 20;
	public static final int MAX_LIMIT = 200;

	/** The first groups of all results. */
	public static ResultSearch all() {
		return new ResultSearch(null, null, null, null, null, null, null, false, 0, DEFAULT_LIMIT);
	}

	public ResultSearch withGroupIds(List<Long> newGroupIds) {
		return new ResultSearch(query, athleteId, testId, fromDate, toDate, type, newGroupIds, oldestFirst, offset,
				limit);
	}

	public boolean isValid() {
		return offset >= 0 && limit >= 1 && limit <= MAX_LIMIT
				&& (fromDate == null || toDate == null || !fromDate.isAfter(toDate));
	}
}

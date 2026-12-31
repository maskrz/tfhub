package pl.tfhub.api.result.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pl.tfhub.api.result.dto.request.ResultSearch;
import pl.tfhub.api.result.dto.response.ResultResponse;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.test.dto.response.TestResponse;
import pl.tfhub.api.test.enums.TestCategory;

@Repository
public class ResultListRepository {

	private static final Locale POLISH = Locale.forLanguageTag("pl-PL");

	private static final String SOURCE = """
			FROM test_results r
			JOIN tests t ON t.id = r.test_id
			JOIN athletes a ON a.id = r.athlete_id
			""";

	/** Tests of one day by name, with "60 m" before "100 m". */
	private static final String GROUP_ORDER = """
			ORDER BY r.result_date %s,
				regexp_replace(t.name, '[0-9].*$', '') COLLATE "pl-x-icu",
				CAST(substring(t.name from '[0-9]+') AS NUMERIC) NULLS FIRST,
				t.name COLLATE "pl-x-icu",
				r.test_id
			""";

	private final JdbcClient jdbcClient;

	public ResultListRepository(JdbcClient jdbcClient) {
		this.jdbcClient = jdbcClient;
	}

	public long count(ResultSearch search) {
		Map<String, Object> params = new HashMap<>();
		String where = where(search, params);
		return jdbcClient.sql("SELECT COUNT(*) " + SOURCE + where).params(params).query(Long.class).single();
	}

	/** Whole groups of one date and test, so that a group is never cut in half; the best result of a group first. */
	public List<ResultResponse> find(ResultSearch search) {
		Map<String, Object> params = new HashMap<>();
		String where = where(search, params);
		params.put("offset", search.offset());
		params.put("limit", search.limit());
		String groupOrder = GROUP_ORDER.formatted(search.oldestFirst() ? "ASC" : "DESC");
		return jdbcClient.sql("""
						WITH page AS (
							SELECT r.result_date, r.test_id, ROW_NUMBER() OVER (%1$s) AS position
							%2$s %3$s
							GROUP BY r.result_date, r.test_id, t.name
							%1$s
							LIMIT :limit OFFSET :offset
						)
						SELECT r.id, r.athlete_id, r.test_id, r.result_date, r.value, r.type, t.name, t.unit
						%2$s
						JOIN page ON page.result_date = r.result_date AND page.test_id = r.test_id
						%3$s
						ORDER BY page.position,
							CASE WHEN t.higher_is_better THEN -r.value ELSE r.value END,
							(a.first_name || ' ' || a.last_name) COLLATE "pl-x-icu",
							r.id DESC
						""".formatted(groupOrder, SOURCE, where))
				.params(params)
				.query(ResultListRepository::mapResult)
				.list();
	}

	/** Tests that have results of athletes of the given groups; null means all athletes. */
	public List<TestResponse> findTestsWithResults(List<Long> groupIds) {
		Map<String, Object> params = new HashMap<>();
		String where = where(ResultSearch.all().withGroupIds(groupIds), params);
		return jdbcClient.sql("""
						SELECT DISTINCT t.id, t.name, t.unit, t.category, t.higher_is_better, t.active
						%s %s
						ORDER BY t.name, t.id
						""".formatted(SOURCE, where))
				.params(params)
				.query((row, number) -> new TestResponse(
						row.getLong("id"),
						row.getString("name"),
						row.getString("unit"),
						TestCategory.valueOf(row.getString("category")),
						row.getBoolean("higher_is_better"),
						row.getBoolean("active")))
				.list();
	}

	private static String where(ResultSearch search, Map<String, Object> params) {
		List<String> conditions = new ArrayList<>();
		add(conditions, params, "r.athlete_id = :athleteId", "athleteId", search.athleteId());
		add(conditions, params, "r.test_id = :testId", "testId", search.testId());
		add(conditions, params, "r.result_date >= :fromDate", "fromDate", search.fromDate());
		add(conditions, params, "r.result_date <= :toDate", "toDate", search.toDate());
		add(conditions, params, "r.type = :type", "type", search.type() == null ? null : search.type().name());
		add(conditions, params, "a.training_group_id IN (:groupIds)", "groupIds", search.groupIds());
		if (search.query() != null && !search.query().isBlank()) {
			String[] words = search.query().strip().toLowerCase(POLISH).split("\\s+");
			for (int index = 0; index < words.length; index++) {
				add(conditions, params, """
						strpos(LOWER((a.first_name || ' ' || a.last_name || ' ' || t.name) COLLATE "pl-x-icu"), :word%d) > 0
						""".formatted(index), "word" + index, words[index]);
			}
		}
		return conditions.isEmpty() ? "" : "WHERE " + String.join(" AND ", conditions);
	}

	private static void add(
			List<String> conditions, Map<String, Object> params, String condition, String name, Object value) {
		if (value != null) {
			conditions.add(condition);
			params.put(name, value);
		}
	}

	private static ResultResponse mapResult(ResultSet row, int number) throws SQLException {
		return new ResultResponse(
				row.getLong("id"),
				row.getLong("athlete_id"),
				row.getLong("test_id"),
				row.getObject("result_date", LocalDate.class),
				row.getBigDecimal("value"),
				ResultType.valueOf(row.getString("type")),
				row.getString("name"),
				row.getString("unit"));
	}
}

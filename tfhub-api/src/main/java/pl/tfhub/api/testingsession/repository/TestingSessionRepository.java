package pl.tfhub.api.testingsession.repository;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pl.tfhub.api.common.search.ListSearch;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.testingsession.enums.ResultOmittedReason;
import pl.tfhub.api.testingsession.dto.TestingSessionDtos.SessionGroup;
import pl.tfhub.api.testingsession.dto.TestingSessionDtos.SessionSearch;
import pl.tfhub.api.testingsession.enums.TestingProtocol;

@Repository
public class TestingSessionRepository {
	/** A session without groups belongs only to its owner. Takes the user ID as its only parameter. */
	private static final String TRAINS_ALL_GROUPS = """
			(EXISTS (SELECT 1 FROM testing_session_groups sg WHERE sg.session_id = s.id)
			AND NOT EXISTS (
				SELECT 1 FROM testing_session_groups sg
				WHERE sg.session_id = s.id AND NOT EXISTS (
					SELECT 1 FROM user_training_group ug
					WHERE ug.training_group_id = sg.training_group_id AND ug.user_id = ?)))
			""";
	private static final String VISIBLE_SESSIONS = """
			FROM (
				SELECT s.*, t.name AS test_name,
					(SELECT COUNT(*) FROM testing_participations p WHERE p.session_id = s.id) AS participant_count,
					(:coach AND (s.owner_id = :userId OR %s)) AS manageable
				FROM testing_sessions s JOIN tests t ON t.id = s.test_id
			) sessions
			WHERE (:all OR manageable)
			""".formatted(TRAINS_ALL_GROUPS.replace("?", ":userId"));
	private final JdbcTemplate jdbc;
	private final JdbcClient named;

	public TestingSessionRepository(JdbcTemplate jdbc, JdbcClient named) {
		this.jdbc = jdbc;
		this.named = named;
	}

	public record SessionRow(long id, long ownerId, String ownerName, TestingProtocol protocol, long testId,
			LocalDate date, ResultType resultType, int target, String status, Instant createdAt, Instant completedAt) {}
	public record SessionListRow(SessionRow session, String testName, int participantCount, boolean manageable) {}
	public record ParticipantRow(long id, long sessionId, Long athleteId, String name, int order,
			String status, BigDecimal finalValue, Long resultId, ResultOmittedReason omittedReason) {}
	public record AttemptRow(UUID id, long participantId, int sequence, String deviceId, String resultId,
			String rawJson, String measurementStatus, String decision, Instant createdAt, Instant receivedAt,
			Instant decidedAt, boolean abandoned, Instant acknowledgedAt) {}

	public long create(long ownerId, String ownerName, TestingProtocol protocol, long testId, LocalDate date,
			ResultType type, int target) {
		return jdbc.queryForObject("""
				INSERT INTO testing_sessions(owner_id,owner_name,protocol,test_id,session_date,result_type,attempt_target,status)
				VALUES (?,?,?,?,?,?,?,'DRAFT') RETURNING id
				""", Long.class, ownerId, ownerName, protocol.name(), testId, date, type.name(), target);
	}

	public Optional<SessionRow> session(long id, boolean lock) {
		return jdbc.query("SELECT * FROM testing_sessions WHERE id = ?" + (lock ? " FOR UPDATE" : ""),
				(rs, row) -> sessionRow(rs), id).stream().findFirst();
	}

	/** Active sessions the coach can run: their own, and those whose groups they all train. */
	public List<SessionListRow> running(long userId) {
		return sessions(Map.of("userId", userId, "coach", true, "all", false),
				" AND status = 'ACTIVE' ORDER BY id DESC");
	}

	/** One part of the sessions that the coach can run, or with {@code all}, of every session. */
	public List<SessionListRow> search(long userId, boolean coach, boolean all, SessionSearch search) {
		Map<String, Object> params = scope(userId, coach, all);
		String matching = matching(search, params);
		params.put("limit", search.limit());
		params.put("offset", search.offset());
		String direction = search.ascending() ? "ASC" : "DESC";
		String order = switch (search.sort()) {
			case TEST -> ListSearch.byName("test_name", direction);
			case DATE -> "session_date " + direction;
			case PARTICIPANTS -> "participant_count " + direction;
		};
		return sessions(params, matching + " ORDER BY " + order + ", id " + direction + " LIMIT :limit OFFSET :offset");
	}
	public long count(long userId, boolean coach, boolean all, SessionSearch search) {
		Map<String, Object> params = scope(userId, coach, all);
		return named.sql("SELECT COUNT(*) " + VISIBLE_SESSIONS + matching(search, params)).params(params)
				.query(Long.class).single();
	}
	private static Map<String, Object> scope(long userId, boolean coach, boolean all) {
		return new HashMap<>(Map.of("userId", userId, "coach", coach, "all", all));
	}
	private static String matching(SessionSearch search, Map<String, Object> params) {
		List<String> conditions = new ArrayList<>(List.of(""));
		if (search.status() != null) {
			conditions.add("status = :status");
			params.put("status", search.status().name());
		}
		if (search.fromDate() != null) {
			conditions.add("session_date >= :fromDate");
			params.put("fromDate", search.fromDate());
		}
		if (search.toDate() != null) {
			conditions.add("session_date <= :toDate");
			params.put("toDate", search.toDate());
		}
		ListSearch.addWords(conditions, params, """
				test_name || ' ' || protocol || ' ' || owner_name || ' ' || COALESCE((
					SELECT string_agg(g.name, ' ') FROM testing_session_groups sg
					JOIN training_groups g ON g.id = sg.training_group_id WHERE sg.session_id = sessions.id), '')
				""", search.query());
		return String.join(" AND ", conditions);
	}
	private List<SessionListRow> sessions(Map<String, Object> params, String tail) {
		return named.sql("SELECT * " + VISIBLE_SESSIONS + tail).params(params)
				.query((rs, row) -> new SessionListRow(sessionRow(rs), rs.getString("test_name"),
						rs.getInt("participant_count"), rs.getBoolean("manageable")))
				.list();
	}
	public boolean trainsAllGroups(long sessionId, long userId) {
		return Boolean.TRUE.equals(jdbc.queryForObject(
				"SELECT " + TRAINS_ALL_GROUPS + " FROM testing_sessions s WHERE s.id = ?", Boolean.class, userId, sessionId));
	}
	public void addGroup(long sessionId, long groupId) {
		jdbc.update("INSERT INTO testing_session_groups(session_id,training_group_id) VALUES (?,?)", sessionId, groupId);
	}
	public Map<Long, List<SessionGroup>> groups(List<Long> sessionIds) {
		Map<Long, List<SessionGroup>> groups = new HashMap<>();
		if (sessionIds.isEmpty()) return groups;
		named.sql("""
				SELECT sg.session_id, g.id, g.name
				FROM testing_session_groups sg JOIN training_groups g ON g.id = sg.training_group_id
				WHERE sg.session_id IN (:sessionIds)
				ORDER BY lower(g.name), g.id
				""").param("sessionIds", sessionIds)
				.query((org.springframework.jdbc.core.RowCallbackHandler) rs -> groups
						.computeIfAbsent(rs.getLong("session_id"), ignored -> new ArrayList<>())
						.add(new SessionGroup(rs.getLong("id"), rs.getString("name"))));
		return groups;
	}
	public void owner(long sessionId, long ownerId, String ownerName) {
		jdbc.update("UPDATE testing_sessions SET owner_id=?, owner_name=? WHERE id=?", ownerId, ownerName, sessionId);
	}

	public void deleteAttempts(long sessionId) {
		jdbc.update("DELETE FROM testing_attempts WHERE participation_id IN "
				+ "(SELECT id FROM testing_participations WHERE session_id=?)", sessionId);
	}
	public void deleteParticipants(long sessionId) {
		jdbc.update("DELETE FROM testing_participations WHERE session_id=?", sessionId);
	}
	/** Attempts must be deleted with the participant; the service allows only cancelled ones. */
	public void deleteParticipant(long participantId) {
		jdbc.update("DELETE FROM testing_attempts WHERE participation_id=?", participantId);
		jdbc.update("DELETE FROM testing_participations WHERE id=?", participantId);
	}
	public void deleteSession(long sessionId) {
		jdbc.update("DELETE FROM testing_sessions WHERE id=?", sessionId);
	}

	public long addParticipant(long sessionId, Long athleteId, String name, int order) {
		return jdbc.queryForObject("""
				INSERT INTO testing_participations(session_id,athlete_id,athlete_name,sequence_number,status)
				VALUES (?,?,?,?,'PENDING') RETURNING id
				""", Long.class, sessionId, athleteId, name, order);
	}

	public List<ParticipantRow> participants(long sessionId) {
		return jdbc.query("SELECT * FROM testing_participations WHERE session_id=? ORDER BY sequence_number",
				(rs, row) -> new ParticipantRow(rs.getLong("id"), rs.getLong("session_id"), (Long) rs.getObject("athlete_id"),
						rs.getString("athlete_name"), rs.getInt("sequence_number"), rs.getString("status"),
						rs.getBigDecimal("final_value"), (Long) rs.getObject("result_id"),
						omittedReason(rs.getString("result_omitted_reason"))), sessionId);
	}

	public void order(long participantId, int order) {
		jdbc.update("UPDATE testing_participations SET sequence_number=? WHERE id=?", order, participantId);
	}
	public void participantStatus(long participantId, String status) {
		jdbc.update("UPDATE testing_participations SET status=? WHERE id=?", status, participantId);
	}
	public void status(long sessionId, String status) {
		jdbc.update("UPDATE testing_sessions SET status=?, completed_at=CASE WHEN ?='COMPLETED' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?",
				status, status, sessionId);
	}
	public void date(long sessionId, LocalDate date) {
		jdbc.update("UPDATE testing_sessions SET session_date=? WHERE id=?", date, sessionId);
	}
	public void trainingResultType(long sessionId) {
		jdbc.update("UPDATE testing_sessions SET result_type='TRAINING' WHERE id=?", sessionId);
	}
	public void finalResult(long participantId, BigDecimal value, Long resultId, ResultOmittedReason omittedReason) {
		jdbc.update("UPDATE testing_participations SET final_value=?, result_id=?, result_omitted_reason=? WHERE id=?",
				value, resultId, omittedReason == null ? null : omittedReason.name(), participantId);
	}

	public List<AttemptRow> attempts(long participantId) {
		return jdbc.query("SELECT * FROM testing_attempts WHERE participation_id=? ORDER BY sequence_number",
				(rs, row) -> attemptRow(rs), participantId);
	}
	public Optional<AttemptRow> attempt(UUID id) {
		return jdbc.query("SELECT * FROM testing_attempts WHERE id=?", (rs, row) -> attemptRow(rs), id)
				.stream().findFirst();
	}
	public Optional<AttemptRow> deviceResult(String deviceId, String resultId) {
		return jdbc.query("SELECT * FROM testing_attempts WHERE device_id=? AND device_result_id=?",
				(rs, row) -> attemptRow(rs), deviceId, resultId).stream().findFirst();
	}
	public void addAttempt(UUID id, long participantId, int sequence, String deviceId) {
		jdbc.update("INSERT INTO testing_attempts(id,participation_id,sequence_number,device_id) VALUES (?,?,?,?)",
				id, participantId, sequence, deviceId);
	}
	public void measurement(UUID id, String resultId, String rawJson, String status) {
		jdbc.update("""
				UPDATE testing_attempts SET device_result_id=?,raw_json=?,measurement_status=?,received_at=CURRENT_TIMESTAMP
				WHERE id=?
				""", resultId, rawJson, status, id);
	}
	public void decision(UUID id, String decision) {
		jdbc.update("UPDATE testing_attempts SET decision=?,decided_at=CURRENT_TIMESTAMP WHERE id=?", decision, id);
	}
	public void abandon(UUID id) {
		jdbc.update("UPDATE testing_attempts SET abandoned=TRUE WHERE id=?", id);
	}
	public void acknowledge(UUID id) {
		jdbc.update("UPDATE testing_attempts SET acknowledged_at=COALESCE(acknowledged_at,CURRENT_TIMESTAMP) WHERE id=?", id);
	}

	private static ResultOmittedReason omittedReason(String value) {
		return value == null ? null : ResultOmittedReason.valueOf(value);
	}
	private SessionRow sessionRow(ResultSet rs) throws SQLException {
		return new SessionRow(rs.getLong("id"), rs.getLong("owner_id"), rs.getString("owner_name"),
				TestingProtocol.valueOf(rs.getString("protocol")), rs.getLong("test_id"),
				rs.getObject("session_date", LocalDate.class), ResultType.valueOf(rs.getString("result_type")),
				rs.getInt("attempt_target"), rs.getString("status"), instant(rs, "created_at"), instant(rs, "completed_at"));
	}
	private AttemptRow attemptRow(ResultSet rs) throws SQLException {
		return new AttemptRow(rs.getObject("id", UUID.class), rs.getLong("participation_id"),
				rs.getInt("sequence_number"), rs.getString("device_id"), rs.getString("device_result_id"),
				rs.getString("raw_json"), rs.getString("measurement_status"), rs.getString("decision"),
				instant(rs, "created_at"), instant(rs, "received_at"), instant(rs, "decided_at"), rs.getBoolean("abandoned"),
				instant(rs, "acknowledged_at"));
	}
	private Instant instant(ResultSet rs, String field) throws SQLException {
		var timestamp = rs.getTimestamp(field);
		return timestamp == null ? null : timestamp.toInstant();
	}
}

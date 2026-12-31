package pl.tfhub.api.training.repository;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pl.tfhub.api.common.search.ListSearch;
import pl.tfhub.api.training.dto.request.TrainingSearch;
import pl.tfhub.api.training.dto.response.TrainingListItemResponse;
import pl.tfhub.api.training.enums.TrainingStatus;
import pl.tfhub.api.training.enums.TrainingAssignmentType;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.traininggroup.dto.response.TrainingGroupResponse;

@Repository
public class TrainingListRepository {

    private static final String BASE_QUERY = """
            SELECT
                t.id,
                %s AS can_manage,
                t.name,
                t.training_date,
                t.status,
                t.training_type,
                t.assignment_type,
                g.id AS training_group_id,
                g.name AS training_group_name,
                (SELECT COUNT(*)
                 FROM training_session_athletes tsa
                 WHERE tsa.training_session_id = t.id) AS assigned_athlete_count,
                (SELECT COUNT(*)
                 FROM training_definitions d
                 WHERE d.training_session_id = t.id) AS definition_count,
                (SELECT COUNT(*)
                 FROM training_athlete_participations p
                 WHERE p.training_session_id = t.id) AS participant_count
            FROM training_sessions t
            LEFT JOIN training_groups g ON g.id = t.training_group_id
            """;

    /** Trainings of single athletes are found and sorted by this word. */
    private static final String GROUP_NAME = "COALESCE(g.name, 'indywidualny')";

    private static final String NEWEST_FIRST = " ORDER BY t.training_date DESC NULLS FIRST, t.id DESC";

    private static final String TRAINED_BY_COACH = """
            ((t.assignment_type = 'GROUP' AND EXISTS (
                SELECT 1
                FROM user_training_group ug
                WHERE ug.training_group_id = t.training_group_id
                  AND ug.user_id = :coachId
            ))
            OR (t.training_type = 'FREE_TEXT'
                AND t.assignment_type = 'ATHLETES'
                AND EXISTS (
                    SELECT 1
                    FROM training_session_athletes tsa
                    JOIN athletes a ON a.id = tsa.athlete_id
                    JOIN user_training_group ug ON ug.training_group_id = a.training_group_id
                    WHERE tsa.training_session_id = t.id
                      AND ug.user_id = :coachId
                )))
            """;

    /** An individual training hides the group's trainings of the same day from its athlete. */
    private static final String SHOWN_TO_ATHLETE = """
            (t.training_type = 'FREE_TEXT'
            AND EXISTS (
                SELECT 1
                FROM athletes a
                WHERE a.id = :athleteId
                  AND (
                      (t.assignment_type = 'GROUP' AND t.training_group_id = a.training_group_id)
                      OR (t.assignment_type = 'ATHLETES' AND EXISTS (
                          SELECT 1
                          FROM training_session_athletes tsa
                          WHERE tsa.training_session_id = t.id
                            AND tsa.athlete_id = a.id
                      ))
                  )
            )
            AND (t.assignment_type <> 'GROUP' OR t.training_date IS NULL OR NOT EXISTS (
                SELECT 1
                FROM training_sessions individual
                JOIN training_session_athletes target ON target.training_session_id = individual.id
                WHERE individual.training_type = 'FREE_TEXT'
                  AND individual.assignment_type = 'ATHLETES'
                  AND individual.training_date = t.training_date
                  AND target.athlete_id = :athleteId
            )))
            """;

    /** Which trainings a user sees: all of them, those they train, those meant for them, or a combination. */
    public record TrainingScope(boolean all, Long coachId, Long athleteId) {

        static TrainingScope ofCoach(long coachId) {
            return new TrainingScope(false, coachId, null);
        }
    }

    private final JdbcClient jdbcClient;

    public TrainingListRepository(JdbcClient jdbcClient) {
        this.jdbcClient = jdbcClient;
    }

    /** One part of the trainings that match the filters. */
    public List<TrainingListItemResponse> search(TrainingScope scope, TrainingSearch search) {
        Map<String, Object> params = new HashMap<>(Map.of("offset", search.offset(), "limit", search.limit()));
        return select(scope, matching(search, params), params, orderBy(search) + " LIMIT :limit OFFSET :offset");
    }

    public long count(TrainingScope scope, TrainingSearch search) {
        Map<String, Object> params = new HashMap<>();
        String where = where(scope, matching(search, params), params);
        return jdbcClient.sql("""
                        SELECT COUNT(*) FROM training_sessions t
                        LEFT JOIN training_groups g ON g.id = t.training_group_id
                        """ + where)
                .params(params).query(Long.class).single();
    }

    private List<String> matching(TrainingSearch search, Map<String, Object> params) {
        List<String> conditions = new ArrayList<>();
        if (search.status() != null) {
            conditions.add("t.status = :status");
            params.put("status", search.status().name());
        }
        if (search.trainingType() != null) {
            conditions.add("t.training_type = :trainingType");
            params.put("trainingType", search.trainingType().name());
        }
        if (search.fromDate() != null) {
            conditions.add("t.training_date >= :fromDate");
            params.put("fromDate", search.fromDate());
        }
        if (search.toDate() != null) {
            conditions.add("t.training_date <= :toDate");
            params.put("toDate", search.toDate());
        }
        addGroups(conditions, params, search.groupIds());
        ListSearch.addWords(conditions, params, "t.name || ' ' || " + GROUP_NAME, search.query());
        return conditions;
    }

    /** Trainings without a date stay first in both directions. */
    private static String orderBy(TrainingSearch search) {
        String direction = search.ascending() ? "ASC" : "DESC";
        String order = switch (search.sort()) {
            case DATE -> "t.training_date " + direction + " NULLS FIRST";
            case NAME -> ListSearch.byName("t.name", direction);
            case GROUP -> ListSearch.byName(GROUP_NAME, direction);
            case PARTICIPANTS -> "participant_count " + direction;
        };
        return " ORDER BY " + order + ", t.id " + direction;
    }

    /** Trainings visible through any of the user's roles, each once. */
    public List<TrainingListItemResponse> find(
            TrainingScope scope,
            boolean includeCompleted,
            TrainingType trainingType,
            YearMonth month,
            boolean includeUndated) {
        List<String> conditions = new ArrayList<>();
        Map<String, Object> params = new HashMap<>();
        if (!includeCompleted) {
            conditions.add("t.status = 'PLANNED'");
        }
        if (trainingType != null) {
            conditions.add("t.training_type = :trainingType");
            params.put("trainingType", trainingType.name());
        }
        if (month != null) {
            conditions.add(includeUndated
                    ? "(t.training_date BETWEEN :monthStart AND :monthEnd OR t.training_date IS NULL)"
                    : "t.training_date BETWEEN :monthStart AND :monthEnd");
            params.put("monthStart", month.atDay(1));
            params.put("monthEnd", month.atEndOfMonth());
        }
        return select(scope, conditions, params, NEWEST_FIRST);
    }

    /** Planned trainings of one day; no group IDs means all, including trainings of single athletes. */
    public List<TrainingListItemResponse> findPlannedOn(TrainingScope scope, LocalDate date, List<Long> groupIds) {
        List<String> conditions = new ArrayList<>(List.of("t.status = 'PLANNED'", "t.training_date = :date"));
        Map<String, Object> params = new HashMap<>(Map.of("date", date));
        addGroups(conditions, params, groupIds);
        return select(scope, conditions, params, NEWEST_FIRST);
    }

    /** The most recent planned trainings before the date that the coach can change. */
    public List<TrainingListItemResponse> findOverdue(long coachId, LocalDate date, List<Long> groupIds, int limit) {
        Map<String, Object> params = new HashMap<>(Map.of("date", date, "limit", limit));
        return select(TrainingScope.ofCoach(coachId), overdue(params, groupIds), params, NEWEST_FIRST + " LIMIT :limit");
    }

    public long countOverdue(long coachId, LocalDate date, List<Long> groupIds) {
        Map<String, Object> params = new HashMap<>(Map.of("date", date));
        TrainingScope scope = TrainingScope.ofCoach(coachId);
        String where = where(scope, overdue(params, groupIds), params);
        return jdbcClient.sql("SELECT COUNT(*) FROM training_sessions t " + where).params(params)
                .query(Long.class).single();
    }

    private List<String> overdue(Map<String, Object> params, List<Long> groupIds) {
        List<String> conditions = new ArrayList<>(List.of("t.status = 'PLANNED'", "t.training_date < :date"));
        addGroups(conditions, params, groupIds);
        return conditions;
    }

    private void addGroups(List<String> conditions, Map<String, Object> params, List<Long> groupIds) {
        if (groupIds != null && !groupIds.isEmpty()) {
            conditions.add("t.training_group_id IN (:groupIds)");
            params.put("groupIds", groupIds);
        }
    }

    private List<TrainingListItemResponse> select(
            TrainingScope scope, List<String> conditions, Map<String, Object> params, String tail) {
        String where = where(scope, conditions, params);
        String canManage = scope.coachId() == null ? "FALSE" : TRAINED_BY_COACH;
        return jdbcClient.sql(BASE_QUERY.formatted(canManage) + where + tail).params(params)
                .query((resultSet, rowNumber) -> mapTraining(resultSet)).list();
    }

    private String where(TrainingScope scope, List<String> conditions, Map<String, Object> params) {
        List<String> visible = new ArrayList<>();
        if (scope.all()) {
            visible.add("TRUE");
        }
        if (scope.coachId() != null) {
            visible.add(TRAINED_BY_COACH);
            params.put("coachId", scope.coachId());
        }
        if (scope.athleteId() != null) {
            visible.add(SHOWN_TO_ATHLETE);
            params.put("athleteId", scope.athleteId());
        }
        List<String> all = new ArrayList<>(conditions);
        all.add(visible.isEmpty() ? "FALSE" : "(" + String.join(" OR ", visible) + ")");
        return " WHERE " + String.join(" AND ", all);
    }

    private TrainingListItemResponse mapTraining(java.sql.ResultSet resultSet)
            throws java.sql.SQLException {
        Long groupId = resultSet.getObject("training_group_id", Long.class);
        TrainingGroupResponse group = groupId == null
                ? null
                : new TrainingGroupResponse(groupId, resultSet.getString("training_group_name"));
        return new TrainingListItemResponse(
                resultSet.getLong("id"),
                resultSet.getString("name"),
                resultSet.getObject("training_date", LocalDate.class),
                group,
                resultSet.getLong("definition_count"),
                resultSet.getLong("participant_count"),
                TrainingStatus.valueOf(resultSet.getString("status")),
                TrainingType.valueOf(resultSet.getString("training_type")),
                TrainingAssignmentType.valueOf(resultSet.getString("assignment_type")),
                resultSet.getLong("assigned_athlete_count"),
                resultSet.getBoolean("can_manage"));
    }
}

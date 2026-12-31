package pl.tfhub.api.training.repository;

import java.time.LocalDate;
import java.util.List;
import java.util.stream.LongStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import pl.tfhub.api.common.search.PageResponse;
import pl.tfhub.api.support.TestData;
import pl.tfhub.api.training.dto.request.TrainingSearch;
import pl.tfhub.api.training.dto.request.TrainingSearch.Sort;
import pl.tfhub.api.training.dto.response.TrainingListItemResponse;
import pl.tfhub.api.training.enums.TrainingStatus;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.training.service.TrainingQueryService;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.service.AuthenticatedUser;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@Testcontainers
class TrainingListIntegrationTests {

    @Container
    private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:17-alpine");

    @DynamicPropertySource
    static void configureDatabase(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    private static final LocalDate DAY = LocalDate.parse("2026-05-10");

    @Autowired private JdbcTemplate jdbc;
    @Autowired private TrainingQueryService service;

    private long coach;
    private long ownGroup;
    private long otherGroup;

    @BeforeEach
    void setUp() {
        jdbc.execute("TRUNCATE users, athletes, training_groups, training_sessions RESTART IDENTITY CASCADE");
        coach = TestData.insertUser(jdbc, "coach", "hash", "COACH");
        long otherCoach = TestData.insertUser(jdbc, "other", "hash", "COACH");
        ownGroup = TestData.insertGroup(jdbc, "Średni dystans", coach);
        otherGroup = TestData.insertGroup(jdbc, "Sprint", otherCoach);
        login(99, UserRole.ADMIN);
    }

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void returnsConsecutivePartsAndTheNumberOfAllMatchingTrainings() {
        for (long id = 1; id <= 60; id++) {
            tempo(id, "Trening " + id, id % 2 == 0 ? DAY : DAY.minusDays(1), ownGroup);
        }
        PageResponse<TrainingListItemResponse> first = service.searchTrainings(TrainingSearch.first());
        assertEquals(LongStream.rangeClosed(6, 30).map(id -> 66 - id).map(id -> 2 * id - 60).boxed().toList(), ids(first));
        assertEquals(60, first.total());

        List<Long> all = new java.util.ArrayList<>(ids(first));
        all.addAll(ids(service.searchTrainings(page(25, 25))));
        all.addAll(ids(service.searchTrainings(page(50, 25))));
        assertEquals(60, all.stream().distinct().count());
        assertEquals(60, all.size());
        assertEquals(60, service.searchTrainings(page(60, 25)).total());
        assertTrue(service.searchTrainings(page(60, 25)).items().isEmpty());
    }

    @Test
    void sortsInBothDirectionsAndKeepsUndatedTrainingsFirstByDate() {
        tempo(1, "Bieg 100", DAY, ownGroup);
        tempo(2, "Bieg 60", DAY.minusDays(1), otherGroup);
        tempo(3, "Ćwiczenia", null, ownGroup);
        individual(4, "Zabawa", DAY.plusDays(1), athlete(1, ownGroup));
        jdbc.update("INSERT INTO training_definitions (id, training_session_id, name, sequence_number) VALUES (1, 2, 'A', 1)");
        jdbc.update("""
                INSERT INTO training_athlete_participations (training_session_id, training_definition_id, athlete_id)
                VALUES (2, 1, 1)
                """);

        assertEquals(List.of(3L, 4L, 1L, 2L), sorted(Sort.DATE, false));
        assertEquals(List.of(3L, 2L, 1L, 4L), sorted(Sort.DATE, true));
        assertEquals(List.of(2L, 1L, 3L, 4L), sorted(Sort.NAME, true));
        assertEquals(List.of(4L, 3L, 1L, 2L), sorted(Sort.NAME, false));
        assertEquals(List.of(4L, 2L, 1L, 3L), sorted(Sort.GROUP, true));
        assertEquals(List.of(1L, 3L, 4L, 2L), sorted(Sort.PARTICIPANTS, true));
        assertEquals(List.of(2L, 4L, 3L, 1L), sorted(Sort.PARTICIPANTS, false));
    }

    @Test
    void combinesFiltersAndSearchesNamesAndGroupsByEveryWord() {
        tempo(1, "Bieg ŻÓŁTY", DAY, ownGroup);
        tempo(2, "Bieg 100%", DAY.minusDays(3), otherGroup);
        individual(3, "Siła", DAY, athlete(1, ownGroup));
        tempo(4, "Bez daty", null, ownGroup);
        jdbc.update("UPDATE training_sessions SET status = 'COMPLETED' WHERE id = 1");

        assertEquals(List.of(1L), ids(service.searchTrainings(query(" żółty  ŚREDNI "))));
        assertEquals(List.of(2L), ids(service.searchTrainings(query("100%"))));
        assertEquals(List.of(3L), ids(service.searchTrainings(query("indywidualny"))));
        assertEquals(List.of(1L), ids(service.searchTrainings(filter(TrainingStatus.COMPLETED, null, null, null, null))));
        assertEquals(List.of(3L), ids(service.searchTrainings(filter(null, TrainingType.FREE_TEXT, null, null, null))));
        assertEquals(List.of(3L, 1L), ids(service.searchTrainings(filter(null, null, DAY, DAY, null))));
        assertEquals(List.of(2L), ids(service.searchTrainings(filter(null, null, null, DAY.minusDays(1), null))));
        assertEquals(List.of(4L, 1L), ids(service.searchTrainings(filter(null, null, null, null, List.of(ownGroup)))));
        assertEquals(1, service.searchTrainings(query("100%")).total());
    }

    @Test
    void showsOnlyTrainingsOfTheUsersRole() {
        long athlete = athlete(1, ownGroup);
        tempo(1, "Tempo", DAY, ownGroup);
        tempo(2, "Obcy", DAY, otherGroup);
        individual(3, "Moje", DAY, athlete);

        assertEquals(3, service.searchTrainings(TrainingSearch.first()).total());
        assertFalse(service.searchTrainings(TrainingSearch.first()).items().getFirst().canManage());

        login(coach, UserRole.COACH);
        PageResponse<TrainingListItemResponse> own = service.searchTrainings(TrainingSearch.first());
        assertEquals(List.of(3L, 1L), ids(own));
        assertEquals(2, own.total());
        assertTrue(own.items().getFirst().canManage());
        assertEquals(0, service.searchTrainings(filter(null, null, null, null, List.of(otherGroup))).total());

        long account = TestData.insertUser(jdbc, "athlete", "hash", "ATHLETE");
        jdbc.update("INSERT INTO user_athlete_access (user_id, athlete_id) VALUES (?, ?)", account, athlete);
        login(account, UserRole.ATHLETE);
        assertEquals(List.of(3L), ids(service.searchTrainings(TrainingSearch.first())));
        assertEquals(1, service.searchTrainings(TrainingSearch.first()).total());
    }

    @Test
    void rejectsImpossibleParts() {
        for (TrainingSearch search : List.of(page(-1, 25), page(0, 0), page(0, 201),
                filter(null, null, DAY, DAY.minusDays(1), null))) {
            assertEquals(400, assertThrows(ResponseStatusException.class, () -> service.searchTrainings(search))
                    .getStatusCode().value());
        }
    }

    private List<Long> sorted(Sort sort, boolean ascending) {
        return ids(service.searchTrainings(
                new TrainingSearch(null, null, null, null, null, null, sort, ascending, 0, 25)));
    }

    private static TrainingSearch page(int offset, int limit) {
        return new TrainingSearch(null, null, null, null, null, null, Sort.DATE, false, offset, limit);
    }

    private static TrainingSearch query(String query) {
        return new TrainingSearch(query, null, null, null, null, null, Sort.DATE, false, 0, 25);
    }

    private static TrainingSearch filter(
            TrainingStatus status, TrainingType type, LocalDate from, LocalDate to, List<Long> groupIds) {
        return new TrainingSearch(null, status, type, from, to, groupIds, Sort.DATE, false, 0, 25);
    }

    private static List<Long> ids(PageResponse<TrainingListItemResponse> page) {
        return page.items().stream().map(TrainingListItemResponse::id).toList();
    }

    private static void login(long id, UserRole role) {
        SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(
                new AuthenticatedUser(id, "user", "", role, true), null, List.of()));
    }

    private long athlete(long id, long groupId) {
        jdbc.update("""
                INSERT INTO athletes (id, first_name, last_name, birth_year, gender, active, training_group_id)
                VALUES (?, 'Anna', 'Nowak', 2008, 'FEMALE', TRUE, ?)
                """, id, groupId);
        return id;
    }

    private void tempo(long id, String name, LocalDate date, long groupId) {
        jdbc.update("INSERT INTO training_sessions (id, name, training_date, training_group_id) VALUES (?, ?, ?, ?)",
                id, name, date, groupId);
    }

    private void individual(long id, String name, LocalDate date, long athleteId) {
        jdbc.update("""
                INSERT INTO training_sessions (id, name, training_date, training_type, assignment_type)
                VALUES (?, ?, ?, 'FREE_TEXT', 'ATHLETES')
                """, id, name, date);
        jdbc.update("INSERT INTO training_session_athletes (training_session_id, athlete_id) VALUES (?, ?)", id, athleteId);
    }
}

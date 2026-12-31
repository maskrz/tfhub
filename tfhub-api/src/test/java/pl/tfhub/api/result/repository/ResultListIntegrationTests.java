package pl.tfhub.api.result.repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import pl.tfhub.api.result.dto.request.ResultSearch;
import pl.tfhub.api.result.dto.response.ResultPageResponse;
import pl.tfhub.api.result.dto.response.ResultResponse;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.result.service.ResultService;
import pl.tfhub.api.support.TestData;
import pl.tfhub.api.test.dto.response.TestResponse;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.service.AuthenticatedUser;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

@SpringBootTest
@Testcontainers
class ResultListIntegrationTests {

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
	@Autowired private ResultService service;

	private long coach;
	private long ownGroup;
	private long otherGroup;

	@BeforeEach
	void setUp() {
		jdbc.execute("TRUNCATE users, athletes, training_groups, tests RESTART IDENTITY CASCADE");
		coach = TestData.insertUser(jdbc, "coach", "hash", "COACH");
		long otherCoach = TestData.insertUser(jdbc, "other", "hash", "COACH");
		ownGroup = TestData.insertGroup(jdbc, "own", coach);
		otherGroup = TestData.insertGroup(jdbc, "other", otherCoach);
		athlete(1, "Łucja", "Żak", ownGroup);
		athlete(2, "Anna", "Nowak", ownGroup);
		athlete(3, "Jan", "Obcy", otherGroup);
		test(10, "Bieg na 100 m", "s", false, true);
		test(11, "Bieg na 60 m", "s", false, false);
		test(12, "Ćwiczenie", "m", true, true);
		login(99, UserRole.ADMIN);
	}

	@AfterEach
	void clearSecurityContext() {
		SecurityContextHolder.clearContext();
	}

	@Test
	void ordersGroupsNaturallyAndPutsTheBestResultFirst() {
		result(1, 1, 10, DAY, "12.5");
		result(2, 2, 10, DAY, "12.1");
		result(3, 1, 12, DAY, "4.5");
		result(4, 2, 12, DAY, "4.9");
		result(5, 1, 11, DAY, "8.1");
		result(6, 2, 11, DAY, "8.1");
		result(7, 1, 10, DAY.minusDays(1), "12.9");

		assertEquals(List.of(6L, 5L, 2L, 1L, 4L, 3L, 7L), ids(service.searchResults(ResultSearch.all())));
		assertEquals(List.of(7L, 6L, 5L, 2L, 1L, 4L, 3L), ids(service.searchResults(
				new ResultSearch(null, null, null, null, null, null, null, true, 0, 20))));
	}

	@Test
	void returnsWholeGroupsAndTheNumberOfAllResults() {
		for (int day = 0; day < 5; day++) {
			result(day * 2 + 1, 1, 12, DAY.minusDays(day), "4.0");
			result(day * 2 + 2, 2, 12, DAY.minusDays(day), "3.0");
		}

		ResultPageResponse first = service.searchResults(page(0, 2));
		assertEquals(List.of(1L, 2L, 3L, 4L), ids(first));
		assertEquals(10, first.total());
		assertEquals(List.of(5L, 6L, 7L, 8L), ids(service.searchResults(page(2, 2))));
		assertEquals(List.of(9L, 10L), ids(service.searchResults(page(4, 2))));
		ResultPageResponse beyond = service.searchResults(page(9, 2));
		assertEquals(List.of(), beyond.results());
		assertEquals(10, beyond.total());
	}

	@Test
	void combinesFiltersAndSearchesPolishNamesByEveryWord() {
		result(1, 1, 10, DAY, "12.5");
		result(2, 1, 12, DAY.minusDays(3), "4.5");
		result(3, 2, 12, DAY, "4.9");
		jdbc.update("UPDATE test_results SET type = 'COMPETITION' WHERE id = 3");

		assertEquals(List.of(1L, 2L), ids(service.searchResults(query("  ŁUCJA  "))));
		assertEquals(List.of(2L), ids(service.searchResults(query("ćwicz żak"))));
		assertEquals(List.of(), ids(service.searchResults(query("100%"))));
		assertEquals(List.of(3L), ids(service.searchResults(new ResultSearch(
				"nowak", 2L, 12L, DAY, DAY, ResultType.COMPETITION, List.of(ownGroup), false, 0, 20))));
		assertEquals(List.of(2L), ids(service.searchResults(new ResultSearch(
				null, null, null, null, DAY.minusDays(1), ResultType.TRAINING, null, false, 0, 20))));
	}

	@Test
	void limitsCoachesToTheirGroupsAndRejectsAthletes() {
		result(1, 1, 11, DAY, "8.1");
		result(2, 3, 12, DAY, "4.9");

		assertEquals(2, service.searchResults(ResultSearch.all()).total());
		assertEquals(List.of(11L, 12L), service.getTestsWithResults().stream().map(TestResponse::id).toList());

		login(coach, UserRole.COACH);
		assertEquals(List.of(1L), ids(service.searchResults(ResultSearch.all())));
		assertEquals(1, service.searchResults(ResultSearch.all()).total());
		assertEquals(List.of(11L), service.getTestsWithResults().stream().map(TestResponse::id).toList());
		assertThrows(AccessDeniedException.class,
				() -> service.searchResults(ResultSearch.all().withGroupIds(List.of(otherGroup))));

		login(5, UserRole.ATHLETE);
		assertThrows(AccessDeniedException.class, () -> service.searchResults(ResultSearch.all()));
		assertThrows(AccessDeniedException.class, () -> service.getTestsWithResults());
	}

	private static ResultSearch page(int offset, int limit) {
		return new ResultSearch(null, null, null, null, null, null, null, false, offset, limit);
	}

	private static ResultSearch query(String query) {
		return new ResultSearch(query, null, null, null, null, null, null, false, 0, 20);
	}

	private static List<Long> ids(ResultPageResponse page) {
		return page.results().stream().map(ResultResponse::id).toList();
	}

	private static void login(long id, UserRole role) {
		SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(
				new AuthenticatedUser(id, "user", "", role, true), null, List.of()));
	}

	private void athlete(long id, String firstName, String lastName, long groupId) {
		jdbc.update("""
				INSERT INTO athletes (id, first_name, last_name, birth_year, gender, active, training_group_id)
				VALUES (?, ?, ?, 2008, 'FEMALE', TRUE, ?)
				""", id, firstName, lastName, groupId);
	}

	private void test(long id, String name, String unit, boolean higherIsBetter, boolean active) {
		jdbc.update("INSERT INTO tests (id, name, unit, category, higher_is_better, active) VALUES (?, ?, ?, ?, ?, ?)",
				id, name, unit, higherIsBetter ? "DISTANCE" : "TIME", higherIsBetter, active);
	}

	private void result(long id, long athleteId, long testId, LocalDate date, String value) {
		jdbc.update("""
				INSERT INTO test_results (id, athlete_id, test_id, result_date, value, type)
				VALUES (?, ?, ?, ?, ?, 'TRAINING')
				""", id, athleteId, testId, date, new BigDecimal(value));
	}
}

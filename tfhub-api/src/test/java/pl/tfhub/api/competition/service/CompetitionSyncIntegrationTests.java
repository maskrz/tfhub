package pl.tfhub.api.competition.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import pl.tfhub.api.athlete.dto.request.CreateAthleteRequest;
import pl.tfhub.api.athlete.dto.request.UpdateAthletePzlaIdRequest;
import pl.tfhub.api.athlete.enums.Gender;
import pl.tfhub.api.athlete.exception.PzlaIdConflictException;
import pl.tfhub.api.athlete.service.AthleteService;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.competition.dto.request.SaveCompetitionEventRequest;
import pl.tfhub.api.competition.enums.CompetitionSeasonType;
import pl.tfhub.api.competition.enums.CompetitionSyncMode;
import pl.tfhub.api.competition.pzla.PzlaResult;
import pl.tfhub.api.competition.pzla.PzlaSynchronizationException;

@SpringBootTest
@Testcontainers
class CompetitionSyncIntegrationTests {

	@Container
	private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:17-alpine");

	@DynamicPropertySource
	static void configureDatabase(DynamicPropertyRegistry registry) {
		registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
		registry.add("spring.datasource.username", POSTGRES::getUsername);
		registry.add("spring.datasource.password", POSTGRES::getPassword);
	}

	@Autowired
	private JdbcTemplate jdbc;
	@Autowired
	private AthleteService athleteService;
	@Autowired
	private CompetitionSyncStateService stateService;
	@Autowired
	private CompetitionEventService eventService;
	@Autowired
	private TransactionTemplate transactions;
	@MockitoBean
	private AccessScopeService accessScopeService;

	@Test
	void aRenamedEventKeepsReceivingItsResults() {
		long athlete = athlete("1001");
		String pzlaName = name();
		String newName = name();
		sync(athlete, "1001", result(pzlaName, "10.50", "a"));
		long event = eventIdOf(athlete);
		eventService.updateEvent(event, new SaveCompetitionEventRequest(newName, "s"));

		sync(athlete, "1001", result(pzlaName, "10.50", "a"), result(pzlaName, "10.40", "b"));

		assertThat(jdbc.queryForList("SELECT DISTINCT event_id FROM competition_results WHERE athlete_id = ?",
				Long.class, athlete)).containsExactly(event);
		assertThat(jdbc.queryForObject("SELECT name FROM competition_events WHERE id = ?", String.class, event))
				.isEqualTo(newName);
		assertThat(count("SELECT COUNT(*) FROM competition_events WHERE name = ?", pzlaName)).isZero();
	}

	@Test
	void anEventCreatedByHandIsLinkedOnItsFirstImport() {
		long athlete = athlete("1002");
		String pzlaName = name();
		long event = eventService.createEvent(new SaveCompetitionEventRequest(pzlaName, "s")).id();

		sync(athlete, "1002", result(pzlaName, "10.50", "a"));

		assertThat(eventIdOf(athlete)).isEqualTo(event);
		assertThat(jdbc.queryForObject("SELECT pzla_name FROM competition_events WHERE id = ?", String.class, event))
				.isEqualTo(pzlaName);
	}

	@Test
	void synchronizationReplacesEditedAndRestoresDeletedResults() {
		long athlete = athlete("1003");
		String event = name();
		sync(athlete, "1003", result(event, "10.50", "a"), result(event, "10.60", "b"));
		jdbc.update("UPDATE competition_results SET original_mark = '10.99' WHERE athlete_id = ? AND source_fingerprint = 'a'",
				athlete);
		jdbc.update("DELETE FROM competition_results WHERE athlete_id = ? AND source_fingerprint = 'b'", athlete);

		sync(athlete, "1003", result(event, "10.50", "a"), result(event, "10.60", "b"));

		assertThat(marks(athlete)).containsExactlyInAnyOrder("10.50", "10.60");
	}

	@Test
	void replacingThePzlaIdDeletesOnlyThisAthletesImportedResults() {
		long athlete = athlete("1004");
		long other = athlete("1005");
		String event = name();
		sync(athlete, "1004", result(event, "10.50", "a"));
		sync(other, "1005", result(event, "11.50", "a"));
		jdbc.update("""
				INSERT INTO competition_results (athlete_id, event_id, result_date, original_mark, unit, source)
				VALUES (?, ?, DATE '2026-05-01', '10.70', 's', 'MANUAL')
				""", athlete, eventIdOf(athlete));

		athleteService.updatePzlaId(athlete, new UpdateAthletePzlaIdRequest("1004"));
		assertThat(marks(athlete)).containsExactlyInAnyOrder("10.50", "10.70");
		assertThatThrownBy(() -> athleteService.updatePzlaId(athlete, new UpdateAthletePzlaIdRequest("1005")))
				.isInstanceOf(PzlaIdConflictException.class);
		assertThat(marks(athlete)).containsExactlyInAnyOrder("10.50", "10.70");

		assertThat(athleteService.updatePzlaId(athlete, new UpdateAthletePzlaIdRequest("2004")).pzlaId())
				.isEqualTo("2004");

		assertThat(marks(athlete)).containsExactly("10.70");
		assertThat(marks(other)).containsExactly("11.50");
	}

	@Test
	void clearingThePzlaIdKeepsImportedResults() {
		long athlete = athlete("1006");
		sync(athlete, "1006", result(name(), "10.50", "a"));

		athleteService.updatePzlaId(athlete, new UpdateAthletePzlaIdRequest(null));

		assertThat(marks(athlete)).containsExactly("10.50");
	}

	@Test
	void resultsFetchedForThePreviousPzlaIdAreNotSaved() {
		long athlete = athlete("1007");
		long run = stateService.createRun(athlete, CompetitionSyncMode.CURRENT_SEASON).getId();
		stateService.markRunning(run);
		athleteService.updatePzlaId(athlete, new UpdateAthletePzlaIdRequest("2007"));

		assertThatThrownBy(() -> stateService.complete(run, "1007", List.of(result(name(), "10.50", "a"))))
				.isInstanceOf(PzlaSynchronizationException.class)
				.extracting(exception -> ((PzlaSynchronizationException) exception).getCode())
				.isEqualTo("PZLA_ID_CHANGED");

		assertThat(marks(athlete)).isEmpty();
	}

	/** Runs the V28 script on a copy of the old schema, in a schema of its own. */
	@Test
	void theMigrationLinksImportedEventsAndCorrectsCombinedEvents() throws IOException {
		String migration = new ClassPathResource("db/migration/V28__add_competition_event_pzla_name.sql")
				.getContentAsString(StandardCharsets.UTF_8);

		transactions.executeWithoutResult(status -> {
			jdbc.execute("CREATE SCHEMA before_v28");
			jdbc.execute("SET LOCAL search_path TO before_v28");
			jdbc.execute("CREATE TABLE competition_events (id BIGINT, name VARCHAR(150), unit VARCHAR(10))");
			jdbc.execute("CREATE TABLE competition_results (event_id BIGINT, unit VARCHAR(10), source VARCHAR(20))");
			jdbc.execute("""
					INSERT INTO competition_events VALUES
						(1, 'Trójbój', 's'), (2, '100 m', 's'), (3, 'CZWÓRBÓJ', 's'), (4, 'Ręczny trójbój', 's')
					""");
			jdbc.execute("""
					INSERT INTO competition_results VALUES
						(1, 's', 'PZLA'), (2, 's', 'PZLA'), (3, 's', 'PZLA'), (3, 's', 'MANUAL'), (4, 's', 'MANUAL')
					""");
			jdbc.execute(migration);

			assertThat(jdbc.queryForList(
					"SELECT id || ':' || unit || ':' || COALESCE(pzla_name, '-') FROM competition_events ORDER BY id",
					String.class))
					.containsExactly("1:pkt:Trójbój", "2:s:100 m", "3:pkt:CZWÓRBÓJ", "4:s:-");
			assertThat(jdbc.queryForList(
					"SELECT event_id || ':' || unit FROM competition_results ORDER BY event_id", String.class))
					.containsExactly("1:pkt", "2:s", "3:pkt", "3:pkt", "4:s");
			status.setRollbackOnly();
		});
	}

	private void sync(long athlete, String pzlaId, PzlaResult... results) {
		long run = stateService.createRun(athlete, CompetitionSyncMode.CURRENT_SEASON).getId();
		stateService.markRunning(run);
		stateService.complete(run, pzlaId, List.of(results));
	}

	private long athlete(String pzlaId) {
		long id = athleteService.createAthlete(new CreateAthleteRequest(name(), "PZLA", 2010, Gender.MALE)).id();
		athleteService.updatePzlaId(id, new UpdateAthletePzlaIdRequest(pzlaId));
		return id;
	}

	private PzlaResult result(String event, String mark, String fingerprint) {
		return new PzlaResult(null, event, "s", LocalDate.of(2026, 5, 24), mark, new BigDecimal(mark), null, 2026,
				CompetitionSeasonType.OUTDOOR, null, "Zawody", "Karpacz", null, null, fingerprint);
	}

	private String name() {
		return UUID.randomUUID().toString();
	}

	private long eventIdOf(long athlete) {
		return jdbc.queryForObject("SELECT DISTINCT event_id FROM competition_results WHERE athlete_id = ?",
				Long.class, athlete);
	}

	private List<String> marks(long athlete) {
		return jdbc.queryForList("SELECT original_mark FROM competition_results WHERE athlete_id = ?",
				String.class, athlete);
	}

	private long count(String sql, Object... arguments) {
		return jdbc.queryForObject(sql, Long.class, arguments);
	}
}

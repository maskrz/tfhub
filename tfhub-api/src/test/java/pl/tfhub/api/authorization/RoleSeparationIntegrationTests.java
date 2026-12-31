package pl.tfhub.api.authorization;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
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
import pl.tfhub.api.athlete.dto.request.ChangeAthleteStatusRequest;
import pl.tfhub.api.athlete.dto.request.SearchAthletesRequest;
import pl.tfhub.api.athlete.exception.AthleteNotFoundException;
import pl.tfhub.api.athlete.repository.AthleteRepository;
import pl.tfhub.api.athlete.service.AthleteService;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.competition.service.CompetitionEventService;
import pl.tfhub.api.result.dto.request.CreateResultRequest;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.result.exception.InactiveTestException;
import pl.tfhub.api.result.service.ResultService;
import pl.tfhub.api.support.TestData;
import pl.tfhub.api.training.dto.request.CreateFreeTextTrainingRequest;
import pl.tfhub.api.training.dto.request.CreateTrainingSectionRequest;
import pl.tfhub.api.result.dto.request.ResultSearch;
import pl.tfhub.api.training.dto.request.TrainingIdsRequest;
import pl.tfhub.api.training.dto.response.TrainingListItemResponse;
import pl.tfhub.api.training.enums.TrainingAssignmentType;
import pl.tfhub.api.training.exception.TrainingNotFoundException;
import pl.tfhub.api.training.service.FreeTextTrainingService;
import pl.tfhub.api.training.service.TrainingBulkService;
import pl.tfhub.api.training.service.TrainingDeletionService;
import pl.tfhub.api.training.service.TrainingDetailsService;
import pl.tfhub.api.training.service.TrainingJsonTransferService;
import pl.tfhub.api.training.service.TrainingPrintService;
import pl.tfhub.api.training.service.TrainingQueryService;
import pl.tfhub.api.traininggroup.service.TrainingGroupService;
import pl.tfhub.api.user.dto.request.UpdateAccountRequest;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.exception.InvalidAccountAssignmentException;
import pl.tfhub.api.user.service.AccountManagementService;
import pl.tfhub.api.user.service.AuthenticatedUser;

/** Group "own" is trained by {@code coach}; group "foreign" by {@code otherCoach}. */
@SpringBootTest
@Testcontainers
class RoleSeparationIntegrationTests {

	@Container
	private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:17-alpine");

	@DynamicPropertySource
	static void configureDatabase(DynamicPropertyRegistry registry) {
		registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
		registry.add("spring.datasource.username", POSTGRES::getUsername);
		registry.add("spring.datasource.password", POSTGRES::getPassword);
	}

	@Autowired private JdbcTemplate jdbc;
	@Autowired private AccessScopeService access;
	@Autowired private AthleteService athletes;
	@Autowired private AthleteRepository candidates;
	@Autowired private AccountManagementService accounts;
	@Autowired private ResultService results;
	@Autowired private CompetitionEventService events;
	@Autowired private TrainingGroupService groups;
	@Autowired private FreeTextTrainingService freeText;
	@Autowired private TrainingQueryService trainingQuery;
	@Autowired private TrainingDetailsService trainingDetails;
	@Autowired private TrainingDeletionService trainingDeletion;
	@Autowired private TrainingBulkService trainingBulk;
	@Autowired private TrainingPrintService trainingPrint;
	@Autowired private TrainingJsonTransferService trainingExport;

	private long coach;
	private long ownGroup;
	private long ownAthlete;
	private long foreignAthlete;
	private long ungroupedAthlete;
	private long test;
	private long ownTraining;
	private long foreignTraining;

	@BeforeEach
	void setUp() {
		jdbc.execute("TRUNCATE users, athletes, training_groups, tests RESTART IDENTITY CASCADE");
		coach = TestData.insertUser(jdbc, "coach", "hash", "COACH");
		long otherCoach = TestData.insertUser(jdbc, "other-coach", "hash", "COACH");
		ownGroup = TestData.insertGroup(jdbc, "own", coach);
		long foreignGroup = TestData.insertGroup(jdbc, "foreign", otherCoach);
		ownAthlete = athlete("Own", ownGroup);
		foreignAthlete = athlete("Foreign", foreignGroup);
		ungroupedAthlete = athlete("Ungrouped", null);
		test = jdbc.queryForObject("""
				INSERT INTO tests (name, unit, category, higher_is_better) VALUES ('Jump', 'm', 'DISTANCE', TRUE)
				RETURNING id
				""", Long.class);
		login(coach, UserRole.COACH);
		ownTraining = training(ownGroup);
		login(otherCoach, UserRole.COACH);
		foreignTraining = training(foreignGroup);
	}

	@AfterEach
	void clearSecurityContext() {
		SecurityContextHolder.clearContext();
	}

	@Test
	void administratorReadsAllSportsDataButCannotChangeIt() {
		login(99, UserRole.ADMIN);

		assertEquals(2, trainingQuery.listTrainings(true, null).size());
		assertTrue(trainingQuery.listTrainings(true, null).stream().noneMatch(TrainingListItemResponse::canManage));
		assertFalse(trainingDetails.getTraining(ownTraining).canManage());
		assertEquals(2, trainingPrint.getPrintData(List.of(ownTraining, foreignTraining)).trainings().size());
		assertTrue(trainingExport.export(new TrainingIdsRequest(List.of(ownTraining))).length > 0);
		assertTrue(results.searchResults(ResultSearch.all()).results().isEmpty());

		assertThrows(AccessDeniedException.class, () -> training(ownGroup));
		assertThrows(AccessDeniedException.class, () -> freeText.markCompleted(ownTraining));
		assertThrows(AccessDeniedException.class, () -> trainingDeletion.deleteTraining(ownTraining));
		assertThrows(AccessDeniedException.class, () -> trainingBulk.complete(List.of(ownTraining)));
		assertThrows(AccessDeniedException.class, () -> results.createResult(result(ownAthlete)));
	}

	@Test
	void administratorManagesEveryAthleteRecord() {
		login(99, UserRole.ADMIN);

		for (long id : List.of(ownAthlete, foreignAthlete, ungroupedAthlete)) {
			assertFalse(athletes.changeAthleteStatus(id, new ChangeAthleteStatusRequest(false)).active());
			access.requireAthleteManagement(id);
		}
		assertThrows(AthleteNotFoundException.class, () -> access.requireAthleteManagement(12345));
	}

	@Test
	void coachWorksOnlyWithAssignedGroups() {
		login(coach, UserRole.COACH);

		assertEquals(List.of(ownTraining), trainingQuery.listTrainings(true, null).stream()
				.map(TrainingListItemResponse::id).toList());
		assertTrue(trainingDetails.getTraining(ownTraining).canManage());
		assertThrows(TrainingNotFoundException.class, () -> trainingDetails.getTraining(foreignTraining));
		assertThrows(TrainingNotFoundException.class, () -> freeText.markCompleted(foreignTraining));
		assertTrue(athletes.getAthlete(ownAthlete).canTrain());
		results.createResult(result(ownAthlete));
		access.requireAthleteManagement(ownAthlete);
		access.requireGroupManagement(ownGroup);
		assertThrows(AthleteNotFoundException.class, () -> access.requireAthleteManagement(foreignAthlete));
		assertThrows(AccessDeniedException.class, () -> access.requireGroupManagement(ownGroup + 1));
		events.getEvents();
		assertThrows(AccessDeniedException.class, () -> groups.findAll());
	}

	@Test
	void administratorWhoAlsoTrainsSeesEverythingButChangesOnlyOwnGroups() {
		login(coach, UserRole.ADMIN, UserRole.COACH);

		List<TrainingListItemResponse> trainings = trainingQuery.listTrainings(true, null);
		assertEquals(List.of(foreignTraining, ownTraining), trainings.stream()
				.map(TrainingListItemResponse::id).toList());
		assertEquals(List.of(false, true), trainings.stream().map(TrainingListItemResponse::canManage).toList());
		assertEquals(2, groups.findAccessibleGroups().size());
		assertEquals(1, groups.findAssignedGroups().size());
		results.createResult(result(ownAthlete));
		assertThrows(AccessDeniedException.class, () -> results.createResult(result(foreignAthlete)));
		assertThrows(AccessDeniedException.class, () -> trainingDeletion.deleteTraining(foreignTraining));
		freeText.markCompleted(ownTraining);
	}

	@Test
	void coachWhoIsAnAthleteElsewhereReadsButCannotChangeOwnResults() {
		jdbc.update("INSERT INTO user_athlete_access (user_id, athlete_id) VALUES (?, ?)", coach, foreignAthlete);
		login(coach, UserRole.COACH, UserRole.ATHLETE);

		assertFalse(athletes.getAthlete(foreignAthlete).canTrain());
		assertEquals(2, trainingQuery.listTrainings(true, null).size());
		assertFalse(trainingDetails.getTraining(foreignTraining).canManage());
		assertEquals(2, trainingPrint.getPrintData(List.of(ownTraining, foreignTraining)).trainings().size());
		assertThrows(AccessDeniedException.class, () -> results.createResult(result(foreignAthlete)));
		assertThrows(TrainingNotFoundException.class, () -> freeText.markCompleted(foreignTraining));
		results.createResult(result(ownAthlete));
	}

	@Test
	void coachLearnsThatATestIsInactiveInsteadOfMissing() {
		jdbc.update("UPDATE tests SET active = FALSE WHERE id = ?", test);
		login(coach, UserRole.COACH);

		assertThrows(InactiveTestException.class, () -> results.createResult(result(ownAthlete)));
	}

	@Test
	void searchTreatsWildcardsAsOrdinaryCharacters() {
		login(99, UserRole.ADMIN);

		assertEquals(1, searchAthletes("own").size());
		assertTrue(searchAthletes("%").isEmpty());
		assertTrue(searchAthletes("_wn").isEmpty());
		assertEquals(2, accounts.listAccounts("coach", null, null).size());
		assertTrue(accounts.listAccounts("%", null, null).isEmpty());
		assertTrue(candidates.findCandidatesInTrainingGroup(ownGroup, "\\%").isEmpty());
		assertEquals(1, candidates.findCandidatesInTrainingGroup(ownGroup, "own").size());
	}

	@Test
	void inactiveAccountCannotBeAddedToAGroupButKeepsItsGroups() {
		long former = TestData.insertUser(jdbc, "former", "hash", "COACH");
		jdbc.update("INSERT INTO user_training_group (user_id, training_group_id) VALUES (?, ?)", former, ownGroup);
		jdbc.update("UPDATE users SET active = FALSE WHERE id = ?", former);
		TestData.insertUser(jdbc, "admin", "hash", "ADMIN");
		login(99, UserRole.ADMIN);

		accounts.updateAccount(former, account(List.of(ownGroup)));
		assertThrows(InvalidAccountAssignmentException.class,
				() -> accounts.updateAccount(former, account(List.of(ownGroup, ownGroup + 1))));
	}

	private UpdateAccountRequest account(List<Long> groupIds) {
		return new UpdateAccountRequest("former", "Former", "Trainer", Set.of(UserRole.COACH), groupIds, null);
	}

	private List<?> searchAthletes(String firstName) {
		return athletes.searchAthletes(new SearchAthletesRequest(firstName, null, null, null, null));
	}

	private long athlete(String firstName, Long groupId) {
		return jdbc.queryForObject("""
				INSERT INTO athletes (first_name, last_name, birth_year, gender, training_group_id)
				VALUES (?, 'Runner', 2000, 'MALE', ?) RETURNING id
				""", Long.class, firstName, groupId);
	}

	private long training(long groupId) {
		return freeText.create(new CreateFreeTextTrainingRequest("Training", LocalDate.parse("2026-12-01"),
				TrainingAssignmentType.GROUP, groupId, List.of(),
				List.of(new CreateTrainingSectionRequest("Section", "Content", 1)))).id();
	}

	private CreateResultRequest result(long athleteId) {
		return new CreateResultRequest(
				athleteId, test, LocalDate.parse("2026-12-01"), BigDecimal.ONE, ResultType.TRAINING);
	}

	private void login(long id, UserRole... roles) {
		var user = new AuthenticatedUser(id, "user", "", Set.of(roles), true);
		SecurityContextHolder.getContext().setAuthentication(
				UsernamePasswordAuthenticationToken.authenticated(user, null, user.getAuthorities()));
	}
}

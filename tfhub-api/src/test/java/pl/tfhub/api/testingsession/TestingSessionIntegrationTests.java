package pl.tfhub.api.testingsession;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.support.TestData;
import pl.tfhub.api.common.exception.InvalidSearchException;
import pl.tfhub.api.test.exception.ContactMatCodeConflictException;
import pl.tfhub.api.test.exception.InvalidTestDefinitionException;
import pl.tfhub.api.testingsession.exception.InvalidTestingSessionRequestException;
import pl.tfhub.api.testingsession.exception.TestingSessionConflictException;
import pl.tfhub.api.testingsession.exception.TestingSessionNotFoundException;
import pl.tfhub.api.testingsession.dto.TestingSessionDtos.*;
import pl.tfhub.api.testingsession.enums.ResultOmittedReason;
import pl.tfhub.api.testingsession.enums.TestingProtocol;
import pl.tfhub.api.testingsession.service.TestingSessionService;
import pl.tfhub.api.test.service.TestService;
import pl.tfhub.api.test.dto.request.CreateTestRequest;
import pl.tfhub.api.test.dto.request.UpdateTestRequest;
import pl.tfhub.api.test.enums.TestCategory;
import tools.jackson.databind.json.JsonMapper;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.service.AuthenticatedUser;
import pl.tfhub.api.user.service.UserSessionService;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class TestingSessionIntegrationTests {
	@Container static PostgreSQLContainer<?> db = new PostgreSQLContainer<>("postgres:17-alpine");
	@DynamicPropertySource static void database(DynamicPropertyRegistry registry) {
		registry.add("spring.datasource.url", db::getJdbcUrl);
		registry.add("spring.datasource.username", db::getUsername);
		registry.add("spring.datasource.password", db::getPassword);
	}
	@Autowired JdbcTemplate jdbc;
	@Autowired TestingSessionService service;
	@Autowired TestService testService;
	@Autowired MockMvc mockMvc;
	@Autowired UserSessionService userSessions;
	long coach, other, admin, group, athlete, athlete2, test;

	@BeforeEach void setup() {
		jdbc.execute("TRUNCATE testing_attempts, testing_participations, testing_sessions, test_results, "
				+ "user_training_group, user_athlete_access, athletes, training_groups, tests, users RESTART IDENTITY CASCADE");
		coach = user("coach", "COACH");
		other = user("other", "COACH");
		admin = user("admin", "ADMIN");
		group = TestData.insertGroup(jdbc, "Group");
		jdbc.update("INSERT INTO user_training_group(user_id, training_group_id) VALUES (?,?)", coach, group);
		athlete = athlete("One", group);
		athlete2 = athlete("Two", group);
		test = jdbc.queryForObject("INSERT INTO tests(name,unit,category,higher_is_better) VALUES ('Jump','m','DISTANCE',true) RETURNING id", Long.class);
		jdbc.update("UPDATE tests SET contact_mat_code='CMJ' WHERE id=?", test);
		login(coach, UserRole.COACH);
	}
	@AfterEach void cleanup() { SecurityContextHolder.clearContext(); }

	@Test void sessionOwnerAndAdminAccessAfterGroupChangeAndCoachScope() {
		long outside = athlete("Outside", null);
		assertThrows(RuntimeException.class, () -> create(TestingProtocol.CMJ, test, List.of(outside)));
		Session session = create(TestingProtocol.CMJ, test, List.of(athlete));
		jdbc.update("UPDATE athletes SET training_group_id=NULL WHERE id=?", athlete);
		assertEquals(1, service.detail(session.id()).participants().size());
		login(other, UserRole.COACH);
		assertThrows(TestingSessionNotFoundException.class, () -> service.detail(session.id()));
		login(admin, UserRole.ADMIN);
		assertEquals(session.id(), service.detail(session.id()).id());
		assertFalse(service.detail(session.id()).canManage());
		assertEquals(1, list().size());
		assertThrows(AccessDeniedException.class, () -> create(TestingProtocol.CMJ, test, List.of(outside)));
	}

	@Test void trainersOfAllSessionGroupsCanRunItButOnlyTheOwnerDeletes() {
		long second = TestData.insertGroup(jdbc, "Second");
		jdbc.update("INSERT INTO user_training_group(user_id, training_group_id) VALUES (?,?),(?,?)", coach, second, other, group);
		long inSecond = athlete("Three", second);
		Session one = create(TestingProtocol.CMJ, test, List.of(athlete));
		Session both = service.create(new CreateRequest(TestingProtocol.CMJ, test, LocalDate.now(), ResultType.TRAINING, 3,
				List.of(athlete, inSecond), List.of(), List.of(group, second)));
		assertEquals(List.of("Group", "Second"), both.groups().stream().map(SessionGroup::name).toList());
		assertThrows(InvalidTestingSessionRequestException.class, () -> create(TestingProtocol.CMJ, test, List.of(inSecond)));
		assertThrows(InvalidTestingSessionRequestException.class,
				() -> service.addParticipant(one.id(), new AddParticipantRequest(inSecond, null)));

		login(other, UserRole.COACH);
		assertEquals(List.of(one.id()), list().stream().map(SessionSummary::id).toList());
		assertTrue(list().getFirst().canManage());
		assertFalse(list().getFirst().canDelete());
		assertThrows(TestingSessionNotFoundException.class, () -> service.detail(both.id()));
		assertThrows(AccessDeniedException.class, () -> service.create(new CreateRequest(TestingProtocol.CMJ, test,
				LocalDate.now(), ResultType.TRAINING, 3, List.of(), List.of("Guest"), List.of(second))));
		Session active = service.start(one.id());
		assertEquals(List.of(one.id()), service.running().stream().map(SessionSummary::id).toList());
		saveAccepted(active, "00000000000000aa", "\"jump_height_m\":0.3");
		assertNotNull(service.end(one.id()).participants().getFirst().resultId());
		assertThrows(AccessDeniedException.class, () -> service.delete(one.id()));
		jdbc.update("DELETE FROM user_training_group WHERE user_id=?", other);
		assertThrows(TestingSessionNotFoundException.class, () -> service.detail(one.id()));
		login(coach, UserRole.COACH);
		service.delete(one.id());
	}

	@Test void listIsSearchedSortedAndReturnedInParts() throws Exception {
		long polish = TestData.insertGroup(jdbc, "Żabki");
		jdbc.update("INSERT INTO user_training_group(user_id, training_group_id) VALUES (?,?)", coach, polish);
		LocalDate day = LocalDate.now().minusDays(10);
		long first = create(TestingProtocol.CMJ, test, List.of(athlete, athlete2)).id();
		long second = service.create(new CreateRequest(TestingProtocol.CMJ, test, day, ResultType.TRAINING, 3,
				List.of(), List.of("Guest"), List.of(polish))).id();
		long third = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id()).id();
		jdbc.update("UPDATE testing_sessions SET session_date=? WHERE id=?", day.plusDays(1), first);
		jdbc.update("UPDATE testing_sessions SET session_date=? WHERE id=?", day.plusDays(2), third);

		assertEquals(List.of(third, first, second), sessionIds(null, null, null, null, SessionSort.DATE, false));
		assertEquals(List.of(second, first, third), sessionIds(null, null, null, null, SessionSort.DATE, true));
		assertEquals(List.of(first, third, second), sessionIds(null, null, null, null, SessionSort.PARTICIPANTS, false));
		assertEquals(List.of(first, second, third), sessionIds(null, null, null, null, SessionSort.TEST, true));
		assertEquals(List.of(second), sessionIds(" ŻABKI jump cmj coach", null, null, null, SessionSort.DATE, false));
		assertEquals(List.of(), sessionIds("%", null, null, null, SessionSort.DATE, false));
		assertEquals(List.of(third), sessionIds(null, SessionStatus.ACTIVE, null, null, SessionSort.DATE, false));
		assertEquals(List.of(first), sessionIds(null, null, day.plusDays(1), day.plusDays(1), SessionSort.DATE, false));

		var part = service.list(new SessionSearch(null, null, null, null, SessionSort.DATE, false, 1, 1));
		assertEquals(List.of(first), part.items().stream().map(SessionSummary::id).toList());
		assertEquals(3, part.total());
		assertEquals("Jump", part.items().getFirst().testName());
		assertEquals(List.of("Group"), part.items().getFirst().groups().stream().map(SessionGroup::name).toList());
		assertThrows(InvalidSearchException.class, () -> service.list(
				new SessionSearch(null, null, null, null, SessionSort.DATE, false, 0, 201)));
	}
	private List<Long> sessionIds(String query, SessionStatus status, LocalDate from, LocalDate to, SessionSort sort,
			boolean ascending) {
		var page = service.list(new SessionSearch(query, status, from, to, sort, ascending, 0, 25));
		assertEquals(page.items().size(), page.total());
		return page.items().stream().map(SessionSummary::id).toList();
	}

	@Test void administratorHandsASessionWithoutGroupsToAnotherActiveTrainer() {
		Session session = create(TestingProtocol.CMJ, test, List.of(athlete));
		jdbc.update("DELETE FROM testing_session_groups");
		jdbc.update("INSERT INTO user_training_group(user_id, training_group_id) VALUES (?,?)", other, group);
		assertThrows(AccessDeniedException.class, () -> service.changeOwner(session.id(), other));
		login(other, UserRole.COACH);
		assertThrows(TestingSessionNotFoundException.class, () -> service.detail(session.id()));
		login(admin, UserRole.ADMIN);
		assertThrows(InvalidTestingSessionRequestException.class, () -> service.changeOwner(session.id(), admin));
		jdbc.update("UPDATE users SET active=FALSE WHERE id=?", other);
		assertThrows(InvalidTestingSessionRequestException.class, () -> service.changeOwner(session.id(), other));
		jdbc.update("UPDATE users SET active=TRUE WHERE id=?", other);
		assertEquals("other", service.changeOwner(session.id(), other).ownerName());
		login(other, UserRole.COACH);
		assertTrue(service.start(session.id()).canDelete());
		login(coach, UserRole.COACH);
		assertThrows(TestingSessionNotFoundException.class, () -> service.detail(session.id()));
	}

	@Test void listsAreShortAndRunningSessionsAreOnlyThoseTheCoachCanContinue() throws Exception {
		Session draft = create(TestingProtocol.CMJ, test, List.of(athlete));
		Session active = service.start(create(TestingProtocol.CMJ, test, List.of(athlete, athlete2)).id());
		assertEquals(List.of(active.id(), draft.id()), list().stream().map(SessionSummary::id).toList());
		assertEquals(2, list().getFirst().participantCount());
		assertEquals(List.of(active.id()), service.running().stream().map(SessionSummary::id).toList());
		login(other, UserRole.COACH);
		assertTrue(list().isEmpty());
		assertTrue(service.running().isEmpty());
		login(admin, UserRole.ADMIN);
		assertEquals(2, list().size());
		assertFalse(list().getFirst().canManage());
		assertThrows(AccessDeniedException.class, () -> service.running());
		login(coach, UserRole.COACH);
		MockHttpSession httpSession = new MockHttpSession();
		httpSession.setAttribute("SPRING_SECURITY_CONTEXT", SecurityContextHolder.getContext());
		userSessions.register(httpSession, (AuthenticatedUser) SecurityContextHolder.getContext().getAuthentication().getPrincipal());
		mockMvc.perform(get("/api/testing-sessions/running").session(httpSession))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].participantCount").value(2))
				.andExpect(jsonPath("$[0].participants").doesNotExist());
	}

	@Test void guestsAndRegisteredAthletesKeepAttemptsButOnlyRegisteredAthletesCreateResults() {
		Session session = service.create(request(TestingProtocol.CMJ, test, LocalDate.now(),
				ResultType.TRAINING, 3, List.of(athlete), List.of("  Jan Guest  ", "Jan Guest")));
		assertEquals(3, session.participants().size());
		assertEquals("Jan Guest", session.participants().get(1).athleteName());
		assertNull(session.participants().get(1).athleteId());
		assertNull(session.participants().get(2).athleteId());
		session = service.start(session.id());
		for (int i = 0; i < session.participants().size(); i++) {
			Participant p = session.participants().get(i);
			UUID id = UUID.randomUUID();
			service.capture(session.id(), p.id(), new CaptureRequest(id, "mat"));
			service.measurement(session.id(), id, raw(String.format("%016x", 100 + i), "CMJ", "VALID", "\"jump_height_m\":0.23456"));
			service.acknowledge(session.id(), id);
			service.decision(session.id(), id, "ACCEPT");
		}
		Session completed = service.end(session.id());
		assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
		assertNotNull(completed.participants().getFirst().resultId());
		for (Participant guest : completed.participants().subList(1, 3)) {
			assertEquals("0.235", guest.finalValue().toPlainString());
			assertNull(guest.resultId());
			assertEquals("ACCEPT", guest.attempts().getFirst().decision());
		}
		assertEquals(3, service.detail(session.id()).participants().size());
		service.end(session.id());
		assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
		long unrelated = jdbc.queryForObject("INSERT INTO test_results(athlete_id,test_id,result_date,value,type) "
				+ "VALUES (?,?,CURRENT_DATE,0.5,'TRAINING') RETURNING id", Long.class, athlete, test);
		assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
				() -> jdbc.update("UPDATE testing_participations SET result_id=? WHERE id=?",
						unrelated, completed.participants().get(1).id()));
	}

	@Test void guestOnlySessionAndAddingGuestsPreserveAuthorizationAndLifecycle() {
		Session draft = service.create(request(TestingProtocol.CMJ, test, LocalDate.now(),
				ResultType.TRAINING, 3, List.of(), List.of("Guest")));
		Session active = service.start(draft.id());
		assertEquals(2, service.addParticipant(active.id(), new AddParticipantRequest(null, " Second ")).participants().size());
		assertEquals("Second", service.detail(active.id()).participants().getLast().athleteName());
		UUID attempt = UUID.randomUUID();
		service.capture(active.id(), active.participants().getFirst().id(), new CaptureRequest(attempt, "mat"));
		service.measurement(active.id(), attempt, raw("0000000000000101", "CMJ", "VALID", "\"jump_height_m\":0.3"));
		service.acknowledge(active.id(), attempt);
		service.decision(active.id(), attempt, "ACCEPT");
		login(other, UserRole.COACH);
		assertThrows(TestingSessionNotFoundException.class,
				() -> service.addParticipant(active.id(), new AddParticipantRequest(null, "Not allowed")));
		login(coach, UserRole.COACH);
		Session completed = service.end(active.id());
		assertEquals("0.300", completed.participants().getFirst().finalValue().toPlainString());
		assertNull(completed.participants().getFirst().resultId());
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
		assertThrows(TestingSessionConflictException.class,
				() -> service.addParticipant(active.id(), new AddParticipantRequest(null, "Too late")));
	}

	@Test void guestApiValidatesInputAndKeepsExistingAthleteRequestsCompatible() throws Exception {
		var context = SecurityContextHolder.createEmptyContext();
		context.setAuthentication(SecurityContextHolder.getContext().getAuthentication());
		MockHttpSession httpSession = new MockHttpSession();
		httpSession.setAttribute("SPRING_SECURITY_CONTEXT", context);
		userSessions.register(httpSession, (AuthenticatedUser) context.getAuthentication().getPrincipal());
		var token = mockMvc.perform(get("/api/csrf")).andExpect(status().isOk())
				.andReturn().getResponse().getCookie("XSRF-TOKEN");
		assertNotNull(token);
		String base = "{\"groupIds\":[" + group + "],\"protocol\":\"CMJ\",\"testId\":" + test
				+ ",\"date\":\"2026-12-21\",\"resultType\":\"TRAINING\",\"attemptTarget\":3,";
		var created = mockMvc.perform(post("/api/testing-sessions").session(httpSession).cookie(token)
				.header("X-XSRF-TOKEN", token.getValue()).contentType("application/json")
				.content(base + "\"guestNames\":[\"Guest\"]}"))
				.andExpect(status().isCreated()).andExpect(jsonPath("$.participants[0].athleteId").doesNotExist())
				.andReturn();
		long sessionId = JsonMapper.builder().build().readTree(created.getResponse().getContentAsString()).get("id").asLong();
		mockMvc.perform(post("/api/testing-sessions/{id}/participants", sessionId).session(httpSession).cookie(token)
				.header("X-XSRF-TOKEN", token.getValue()).contentType("application/json")
				.content("{\"athleteId\":" + athlete + "}")).andExpect(status().isOk());
		for (String body : List.of("{}", "{\"guestName\":\"   \"}",
				"{\"guestName\":\"x\",\"athleteId\":" + athlete + "}",
				"{\"guestName\":\"" + "x".repeat(202) + "\"}")) {
			mockMvc.perform(post("/api/testing-sessions/{id}/participants", sessionId).session(httpSession).cookie(token)
					.header("X-XSRF-TOKEN", token.getValue()).contentType("application/json").content(body))
					.andExpect(status().isBadRequest());
		}
		for (String body : List.of(base + "\"athleteIds\":[]}", base + "\"guestNames\":[\"  \"]}")) {
			mockMvc.perform(post("/api/testing-sessions").session(httpSession).cookie(token)
					.header("X-XSRF-TOKEN", token.getValue()).contentType("application/json").content(body))
					.andExpect(status().isBadRequest());
		}
		mockMvc.perform(post("/api/testing-sessions").session(httpSession).cookie(token)
				.header("X-XSRF-TOKEN", token.getValue()).contentType("application/json")
				.content(base + "\"athleteIds\":[" + athlete + "]}")).andExpect(status().isCreated());
	}

	@Test void deletionRemovesCompletedSessionAndLinkedResultsButNotOtherData() throws Exception {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		saveAccepted(session, "0000000000000091", "\"jump_height_m\":0.3");
		service.end(session.id());
		long unrelated = jdbc.queryForObject("INSERT INTO test_results(athlete_id,test_id,result_date,value,type) "
				+ "VALUES (?,?,CURRENT_DATE,0.5,'TRAINING') RETURNING id", Long.class, athlete, test);
		var context = SecurityContextHolder.createEmptyContext();
		context.setAuthentication(SecurityContextHolder.getContext().getAuthentication());
		MockHttpSession httpSession = new MockHttpSession();
		httpSession.setAttribute("SPRING_SECURITY_CONTEXT", context);
		userSessions.register(httpSession, (AuthenticatedUser) context.getAuthentication().getPrincipal());
		var token = mockMvc.perform(get("/api/csrf")).andExpect(status().isOk())
				.andReturn().getResponse().getCookie("XSRF-TOKEN");
		assertNotNull(token);
		mockMvc.perform(delete("/api/testing-sessions/{id}", session.id())
				.session(httpSession).cookie(token).header("X-XSRF-TOKEN", token.getValue()))
				.andExpect(status().isNoContent());
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM testing_sessions", Integer.class));
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM testing_participations", Integer.class));
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM testing_attempts", Integer.class));
		assertEquals(List.of(unrelated), jdbc.queryForList("SELECT id FROM test_results", Long.class));
		assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM athletes", Integer.class));
		assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM tests", Integer.class));
	}

	@Test void onlyOwnerCanDeleteIncludingUnresolvedAttempts() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		service.capture(session.id(), session.participants().getFirst().id(), new CaptureRequest(UUID.randomUUID(), "mat"));
		login(other, UserRole.COACH);
		assertThrows(TestingSessionNotFoundException.class, () -> service.delete(session.id()));
		assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM testing_attempts", Integer.class));
		login(admin, UserRole.ADMIN);
		assertThrows(AccessDeniedException.class, () -> service.delete(session.id()));
		login(coach, UserRole.COACH);
		service.delete(session.id());
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM testing_attempts", Integer.class));
		Session draft = create(TestingProtocol.CMJ, test, List.of(athlete));
		service.delete(draft.id());
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM testing_sessions", Integer.class));
	}

	@Test void deletionKeepsResultsOfAthletesTheOwnerNoLongerTrains() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete, athlete2)).id());
		for (Participant participant : session.participants()) {
			UUID id = UUID.randomUUID();
			service.capture(session.id(), participant.id(), new CaptureRequest(id, "mat"));
			service.measurement(session.id(), id, raw(participant.athleteId() == athlete
					? "0000000000000092" : "0000000000000093", "CMJ", "VALID", "\"jump_height_m\":0.3"));
			service.acknowledge(session.id(), id);
			service.decision(session.id(), id, "ACCEPT");
		}
		service.end(session.id());
		jdbc.update("UPDATE athletes SET training_group_id=NULL WHERE id=?", athlete2);
		service.delete(session.id());
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM testing_sessions", Integer.class));
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM testing_attempts", Integer.class));
		assertEquals(List.of(athlete2), jdbc.queryForList("SELECT athlete_id FROM test_results", Long.class));
	}

	@Test void deletionHandlesResultsAlreadyDeletedSeparately() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		saveAccepted(session, "0000000000000094", "\"jump_height_m\":0.3");
		service.end(session.id());
		jdbc.update("DELETE FROM test_results");
		service.delete(session.id());
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM testing_sessions", Integer.class));
	}

	@Test void capturesDecidesReordersAndEndsWithOneResult() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete, athlete2)).id());
		long p = session.participants().getFirst().id();
		long q = session.participants().getLast().id();
		Session reordered = service.reorder(session.id(), List.of(q, p));
		assertEquals(q, reordered.participants().getFirst().id());
		service.participantStatus(session.id(), q, "SKIPPED");
		UUID first = UUID.randomUUID();
		service.capture(session.id(), p, new CaptureRequest(first, "mat"));
		String raw = raw("0000000000000001", "CMJ", "VALID", "\"jump_height_m\":0.23456");
		service.measurement(session.id(), first, raw);
		service.measurement(session.id(), first, raw);
		assertThrows(TestingSessionConflictException.class, () -> service.measurement(session.id(), first, raw.replace("0.23456", "0.5")));
		service.decision(session.id(), first, "ACCEPT");
		assertThrows(TestingSessionConflictException.class, () -> service.capture(session.id(), p,
				new CaptureRequest(UUID.randomUUID(), "mat")));
		assertThrows(TestingSessionConflictException.class, () -> service.end(session.id()));
		service.acknowledge(session.id(), first);
		service.acknowledge(session.id(), first);
		service.decision(session.id(), first, "ACCEPT");
		UUID discarded = UUID.randomUUID();
		service.capture(session.id(), p, new CaptureRequest(discarded, "mat"));
		service.measurement(session.id(), discarded, raw("0000000000000002", "CMJ", "VALID", "\"jump_height_m\":0.9"));
		service.acknowledge(session.id(), discarded);
		service.decision(session.id(), discarded, "DISCARD");
		Session ended = service.end(session.id());
		assertEquals("COMPLETED", ended.status());
		assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
		assertEquals("0.235", jdbc.queryForObject("SELECT value::text FROM test_results", String.class));
		assertEquals(2, ended.participants().getLast().attempts().size());
		service.end(session.id());
		assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
	}

	@Test void persistedMeasurementAndDecisionSurviveRetriesWithoutDuplicates() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		long participantId = session.participants().getFirst().id();
		UUID id = UUID.randomUUID();
		String payload = raw("fedcba9876543210", "CMJ", "VALID", "\"jump_height_m\":0.23456");
		service.capture(session.id(), participantId, new CaptureRequest(id, "mat"));
		service.measurement(session.id(), id, payload);
		service.decision(session.id(), id, "DISCARD");
		service.measurement(session.id(), id, payload);
		Attempt restored = service.detail(session.id()).participants().getFirst().attempts().getFirst();
		assertEquals(payload, restored.rawJson());
		assertEquals("DISCARD", restored.decision());
		assertFalse(restored.acknowledged());
		assertThrows(TestingSessionConflictException.class, () -> service.capture(session.id(), participantId,
				new CaptureRequest(UUID.randomUUID(), "mat")));
		service.acknowledge(session.id(), id);
		service.acknowledge(session.id(), id);
		assertTrue(service.detail(session.id()).participants().getFirst().attempts().getFirst().acknowledged());
		assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM testing_attempts", Integer.class));
		UUID otherAttempt = UUID.randomUUID();
		service.capture(session.id(), participantId, new CaptureRequest(otherAttempt, "mat"));
		assertThrows(TestingSessionConflictException.class, () -> service.measurement(session.id(), otherAttempt, payload));
	}

	@Test void decisionCanBeChangedUntilTheSessionEnds() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		long participantId = session.participants().getFirst().id();
		UUID low = UUID.randomUUID(), high = UUID.randomUUID(), invalid = UUID.randomUUID();
		saveAccepted(session.id(), participantId, low, raw("0000000000000001", "CMJ", "VALID", "\"jump_height_m\":0.3"));
		saveAccepted(session.id(), participantId, high, raw("0000000000000002", "CMJ", "VALID", "\"jump_height_m\":0.5"));
		service.capture(session.id(), participantId, new CaptureRequest(invalid, "mat"));
		service.measurement(session.id(), invalid, raw("0000000000000003", "CMJ", "INVALID", "\"jump_height_m\":0.9"));
		service.acknowledge(session.id(), invalid);
		service.decision(session.id(), invalid, "DISCARD");
		assertThrows(TestingSessionConflictException.class, () -> service.decision(session.id(), invalid, "ACCEPT"));
		service.decision(session.id(), high, "DISCARD");
		service.decision(session.id(), low, "DISCARD");
		service.decision(session.id(), low, "ACCEPT");
		assertEquals("0.300", service.end(session.id()).participants().getFirst().finalValue().toPlainString());
		assertThrows(TestingSessionConflictException.class, () -> service.decision(session.id(), high, "ACCEPT"));
	}

	@Test void removesOnlyParticipantsWithoutMeasurementsAndKeepsTheOrder() {
		Session session = service.start(service.create(request(TestingProtocol.CMJ, test, LocalDate.now(),
				ResultType.TRAINING, 3, List.of(athlete, athlete2), List.of("Guest"))).id());
		long first = session.participants().get(0).id(), second = session.participants().get(1).id();
		UUID cancelled = UUID.randomUUID();
		service.capture(session.id(), first, new CaptureRequest(cancelled, "mat"));
		assertThrows(TestingSessionConflictException.class, () -> service.removeParticipant(session.id(), first));
		service.abandon(session.id(), cancelled);
		Session changed = service.removeParticipant(session.id(), first);
		assertEquals(List.of(1, 2), changed.participants().stream().map(Participant::sequenceNumber).toList());
		assertEquals(3, service.addParticipant(session.id(), new AddParticipantRequest(athlete, null)).participants().size());
		saveAccepted(session.id(), second, UUID.randomUUID(), raw("0000000000000009", "CMJ", "VALID", "\"jump_height_m\":0.3"));
		assertThrows(TestingSessionConflictException.class, () -> service.removeParticipant(session.id(), second));
		login(other, UserRole.COACH);
		assertThrows(TestingSessionNotFoundException.class, () -> service.removeParticipant(session.id(), second));
		login(coach, UserRole.COACH);
		Session single = create(TestingProtocol.CMJ, test, List.of(athlete));
		assertThrows(TestingSessionConflictException.class,
				() -> service.removeParticipant(single.id(), single.participants().getFirst().id()));
	}

	@Test void logsReceivedMeasurementsBeforeValidationAndPersistence() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		UUID attemptId = UUID.randomUUID();
		service.capture(session.id(), session.participants().getFirst().id(), new CaptureRequest(attemptId, "mat"));
		String malformed = "invalid\nforged log entry";
		String invalid = raw("0000000000000010", "CMJ", "INVALID", "\"jump_height_m\":0.23456");
		Logger logger = (Logger) LoggerFactory.getLogger(TestingSessionService.class);
		ListAppender<ILoggingEvent> appender = new ListAppender<>();
		appender.start();
		logger.addAppender(appender);
		try {
			assertThrows(RuntimeException.class, () -> service.measurement(session.id(), attemptId, malformed));
			service.measurement(session.id(), attemptId, invalid);
			assertThrows(TestingSessionConflictException.class, () -> service.measurement(session.id(), attemptId,
					invalid.replace("0.23456", "0.5")));
			assertEquals(3, appender.list.size());
			assertTrue(appender.list.get(0).getFormattedMessage().contains("invalid\\nforged log entry"));
			assertFalse(appender.list.get(0).getFormattedMessage().contains("\n"));
			assertTrue(appender.list.get(1).getFormattedMessage().contains("\\\"INVALID\\\""));
			assertTrue(appender.list.get(2).getFormattedMessage().contains("0.5"));
			assertTrue(appender.list.get(0).getFormattedMessage().contains(attemptId.toString()));
		} finally {
			logger.detachAppender(appender);
			appender.stop();
		}
	}

	@Test void incompletePogoCannotBeAccepted() {
		long pogoTest = jdbc.queryForObject("INSERT INTO tests(name,unit,category,higher_is_better) VALUES ('Pogo','s','TIME',false) RETURNING id", Long.class);
		jdbc.update("UPDATE tests SET contact_mat_code='POGO' WHERE id=?", pogoTest);
		Session session = service.start(create(TestingProtocol.POGO, pogoTest, List.of(athlete)).id());
		UUID id = UUID.randomUUID();
		service.capture(session.id(), session.participants().getFirst().id(), new CaptureRequest(id, "mat"));
		service.measurement(session.id(), id, raw("0000000000000003", "POGO", "VALID",
				"\"completed_jumps\":9,\"average_contact_time_ms\":100"));
		service.acknowledge(session.id(), id);
		assertThrows(TestingSessionConflictException.class, () -> service.decision(session.id(), id, "ACCEPT"));
		service.decision(session.id(), id, "DISCARD");
		service.end(session.id());
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
	}

	@Test void validSimulatedMeasurementCanBeAcceptedAndCreatesFinalResult() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		UUID id = UUID.randomUUID();
		service.capture(session.id(), session.participants().getFirst().id(), new CaptureRequest(id, "mat"));
		String payload = raw("e8e29b1f00000002", "CMJ", "VALID",
				"\"flight_time_ms\":400.000,\"jump_height_m\":0.196133")
				.replace("\"simulated\":false", "\"simulated\":true");
		Attempt attempt = service.measurement(session.id(), id, payload)
				.participants().getFirst().attempts().getFirst();
		assertTrue(attempt.acceptable());
		assertEquals(payload, attempt.rawJson());
		service.decision(session.id(), id, "ACCEPT");
		service.acknowledge(session.id(), id);
		Session completed = service.end(session.id());
		assertEquals("COMPLETED", completed.status());
		assertEquals("0.196", jdbc.queryForObject("SELECT value::text FROM test_results", String.class));
		assertEquals(payload, completed.participants().getFirst().attempts().getFirst().rawJson());
	}

	@Test void endingSkipsTheResultOfAnInactiveAthleteAndExplainsWhy() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete, athlete2)).id());
		for (Participant participant : session.participants()) {
			UUID id = UUID.randomUUID();
			service.capture(session.id(), participant.id(), new CaptureRequest(id, "mat"));
			service.measurement(session.id(), id, raw(participant.athleteId() == athlete ? "0000000000000011" : "0000000000000012",
					"CMJ", "VALID", "\"jump_height_m\":0.2"));
			service.acknowledge(session.id(), id);
			service.decision(session.id(), id, "ACCEPT");
		}
		jdbc.update("UPDATE athletes SET active=false WHERE id=?", athlete2);
		Session ended = service.end(session.id());
		assertEquals("COMPLETED", ended.status());
		assertEquals(List.of(athlete), jdbc.queryForList("SELECT athlete_id FROM test_results", Long.class));
		assertNull(ended.participants().getFirst().resultOmittedReason());
		Participant skipped = ended.participants().getLast();
		assertEquals("0.200", skipped.finalValue().toPlainString());
		assertNull(skipped.resultId());
		assertEquals(ResultOmittedReason.INACTIVE, skipped.resultOmittedReason());
	}

	@Test void resultFailureRollsBackAllResultsAndCompletion() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		saveAccepted(session, "0000000000000013", "\"jump_height_m\":0.2");
		jdbc.execute("ALTER TABLE testing_sessions ADD CONSTRAINT test_no_completion CHECK (status <> 'COMPLETED')");
		try {
			assertThrows(RuntimeException.class, () -> service.end(session.id()));
		} finally {
			jdbc.execute("ALTER TABLE testing_sessions DROP CONSTRAINT test_no_completion");
		}
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
		assertEquals("ACTIVE", service.detail(session.id()).status());
	}

	@Test void deactivatingTheTestDoesNotBlockAnActiveSession() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		saveAccepted(session, "0000000000000014", "\"jump_height_m\":0.2");
		Session draft = create(TestingProtocol.CMJ, test, List.of(athlete));
		jdbc.update("UPDATE tests SET active=false WHERE id=?", test);
		assertThrows(RuntimeException.class, () -> service.start(draft.id()));
		assertEquals("COMPLETED", service.end(session.id()).status());
		assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
	}

	@Test void missingOrUnconfirmedMeasurementCanBeClosedWithoutTheMat() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		long participant = session.participants().getFirst().id();
		UUID lost = UUID.randomUUID();
		service.capture(session.id(), participant, new CaptureRequest(lost, "broken-mat"));
		assertThrows(TestingSessionConflictException.class, () -> service.end(session.id()));
		service.abandon(session.id(), lost);
		UUID saved = UUID.randomUUID();
		service.capture(session.id(), participant, new CaptureRequest(saved, "other-mat"));
		service.measurement(session.id(), saved, raw("0000000000000015", "CMJ", "VALID", "\"jump_height_m\":0.2"));
		service.decision(session.id(), saved, "ACCEPT");
		service.acknowledge(session.id(), saved);
		assertEquals("COMPLETED", service.end(session.id()).status());
	}

	@Test void onlyTheOwnerCanEndAndNoResultIsCreatedForAnAthleteTheyNoLongerTrain() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		UUID id = UUID.randomUUID();
		service.capture(session.id(), session.participants().getFirst().id(), new CaptureRequest(id, "mat"));
		service.measurement(session.id(), id, raw("0000000000000021", "CMJ", "VALID", "\"jump_height_m\":0.3"));
		service.acknowledge(session.id(), id);
		service.decision(session.id(), id, "ACCEPT");
		jdbc.update("UPDATE athletes SET training_group_id=NULL WHERE id=?", athlete);
		login(admin, UserRole.ADMIN);
		assertThrows(AccessDeniedException.class, () -> service.end(session.id()));
		login(coach, UserRole.COACH);
		Participant participant = service.end(session.id()).participants().getFirst();
		assertEquals("0.300", participant.finalValue().toPlainString());
		assertNull(participant.resultId());
		assertEquals(ResultOmittedReason.NOT_TRAINED, participant.resultOmittedReason());
		jdbc.update("UPDATE athletes SET training_group_id=? WHERE id=?", group, athlete);
		service.end(session.id());
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM test_results", Integer.class));
	}

	@Test void linkedResultIsHiddenWhenTheAthleteLeavesLater() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		saveAccepted(session, "0000000000000022", "\"jump_height_m\":0.3");
		assertNotNull(service.end(session.id()).participants().getFirst().resultId());
		jdbc.update("UPDATE athletes SET training_group_id=NULL WHERE id=?", athlete);
		assertNull(service.detail(session.id()).participants().getFirst().resultId());
	}

	@Test void limitsMeasurementSizeAndAttemptTarget() {
		try (var factory = jakarta.validation.Validation.buildDefaultValidatorFactory()) {
			var validator = factory.getValidator();
			assertTrue(validator.validate(new MeasurementRequest("x".repeat(16 * 1024))).isEmpty());
			assertEquals(1, validator.validate(new MeasurementRequest("x".repeat(16 * 1024 + 1))).size());
			assertEquals(1, validator.validate(request(TestingProtocol.CMJ, test, LocalDate.now(),
					ResultType.TRAINING, 101, List.of(athlete))).size());
		}
	}

	@Test void dropJumpAndPogoFinalResultsUseCorrectUnitsAndSelection() {
		long djTest = jdbc.queryForObject("INSERT INTO tests(name,unit,category,higher_is_better) VALUES ('DJ','m/s','SPEED',true) RETURNING id", Long.class);
		long pogoTest = jdbc.queryForObject("INSERT INTO tests(name,unit,category,higher_is_better) VALUES ('Pogo','s','TIME',false) RETURNING id", Long.class);
		jdbc.update("UPDATE tests SET contact_mat_code='DJ' WHERE id=?", djTest);
		jdbc.update("UPDATE tests SET contact_mat_code='POGO' WHERE id=?", pogoTest);
		Session dj = service.start(create(TestingProtocol.DJ, djTest, List.of(athlete)).id());
		saveAccepted(dj, "0000000000000031", "\"rsi\":1.2345");
		saveAccepted(dj, "0000000000000032", "\"rsi\":1.1");
		assertEquals("1.235", service.end(dj.id()).participants().getFirst().finalValue().toPlainString());
		Session pogo = service.start(create(TestingProtocol.POGO, pogoTest, List.of(athlete)).id());
		String jumps = "\"completed_jumps\":10,\"jumps\":[{},{},{},{},{},{},{},{},{},{}],";
		saveAccepted(pogo, "0000000000000033", jumps + "\"average_contact_time_ms\":245.75");
		saveAccepted(pogo, "0000000000000034", jumps + "\"average_contact_time_ms\":123.5");
		assertEquals("0.124", service.end(pogo.id()).participants().getFirst().finalValue().toPlainString());
	}

	@Test void dateCanBeChangedByOwnerOnlyBeforeCompletion() {
		Session session = create(TestingProtocol.CMJ, test, List.of(athlete));
		LocalDate date = LocalDate.of(2026, 12, 22);
		assertEquals(date, service.changeDate(session.id(), date).date());
		service.start(session.id());
		login(other, UserRole.COACH);
		assertThrows(TestingSessionNotFoundException.class, () -> service.changeDate(session.id(), date.plusDays(1)));
		login(admin, UserRole.ADMIN);
		assertThrows(AccessDeniedException.class, () -> service.changeDate(session.id(), date.plusDays(1)));
		login(coach, UserRole.COACH);
		assertEquals(date.plusDays(1), service.changeDate(session.id(), date.plusDays(1)).date());
		service.end(session.id());
		assertThrows(TestingSessionConflictException.class, () -> service.changeDate(session.id(), date));
	}

	@Test void completionUsesEditedDateAndTrainingTypeForOlderActiveSessions() {
		Session session = service.start(create(TestingProtocol.CMJ, test, List.of(athlete)).id());
		jdbc.update("UPDATE testing_sessions SET result_type='COMPETITION' WHERE id=?", session.id());
		LocalDate date = LocalDate.of(2026, 12, 24);
		service.changeDate(session.id(), date);
		saveAccepted(session, "0000000000000041", "\"jump_height_m\":0.3");
		Session completed = service.end(session.id());
		assertEquals(ResultType.TRAINING, completed.resultType());
		assertEquals("TRAINING", jdbc.queryForObject("SELECT type FROM test_results", String.class));
		assertEquals(date, jdbc.queryForObject("SELECT result_date FROM test_results", LocalDate.class));
	}

	@Test void rejectsCompetitionAndMismatchedOrUnassignedCodes() {
		assertThrows(InvalidTestingSessionRequestException.class, () -> service.create(request(TestingProtocol.CMJ,
				test, LocalDate.now(), ResultType.COMPETITION, 3, List.of(athlete))));
		jdbc.update("UPDATE tests SET contact_mat_code=NULL WHERE id=?", test);
		assertThrows(TestingSessionConflictException.class, () -> create(TestingProtocol.CMJ, test, List.of(athlete)));
	}

	@Test void contactMatCodesAreAdminOnlyUniqueAndUnitCompatible() {
		long another = jdbc.queryForObject("INSERT INTO tests(name,unit,category,higher_is_better) "
				+ "VALUES ('Another','m','DISTANCE',true) RETURNING id", Long.class);
		assertThrows(org.springframework.security.access.AccessDeniedException.class,
				() -> testService.changeContactMatCode(another, "CMJ"));
		login(admin, UserRole.ADMIN);
		assertThrows(ContactMatCodeConflictException.class, () -> testService.changeContactMatCode(another, "CMJ"));
		assertThrows(ContactMatCodeConflictException.class, () -> testService.changeContactMatCode(another, "DJ"));
		testService.changeContactMatCode(test, null);
		assertEquals("CMJ", testService.changeContactMatCode(another, "CMJ").contactMatCode());
		assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
				() -> jdbc.update("UPDATE tests SET contact_mat_code='CMJ' WHERE id=?", test));
	}

	@Test void testDefinitionAndCodeAreSavedAtomicallyAndOmittedCodeIsPreserved() {
		login(admin, UserRole.ADMIN);
		var mapper = JsonMapper.builder().build();
		var created = testService.createTest(new CreateTestRequest("Drop", "m/s", TestCategory.SPEED, true, "DJ"));
		assertEquals("DJ", created.contactMatCode());
		assertThrows(ContactMatCodeConflictException.class, () -> testService.createTest(
				new CreateTestRequest("Duplicate", "m/s", TestCategory.SPEED, true, "DJ")));
		assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM tests WHERE name='Duplicate'", Integer.class));
		assertThrows(ContactMatCodeConflictException.class, () -> testService.updateTest(created.id(),
				new UpdateTestRequest("Changed", "m", TestCategory.DISTANCE, true, mapper.readTree("\"CMJ\""))));
		assertEquals("Drop", testService.getTest(created.id()).name());
		assertEquals("DJ", testService.updateTest(created.id(),
				new UpdateTestRequest("Renamed", "m/s", TestCategory.SPEED, true)).contactMatCode());
		assertNull(testService.updateTest(created.id(), new UpdateTestRequest("Renamed", "m", TestCategory.DISTANCE,
				true, mapper.readTree("null"))).contactMatCode());
		assertThrows(InvalidTestDefinitionException.class, () -> testService.updateTest(created.id(),
				new UpdateTestRequest("Invalid", "m", TestCategory.DISTANCE, true, mapper.readTree("12"))));
		assertEquals("Renamed", testService.getTest(created.id()).name());
	}

	private void saveAccepted(Session session, String resultId, String fields) {
		saveAccepted(session.id(), session.participants().getFirst().id(), UUID.randomUUID(),
				raw(resultId, session.protocol().name(), "VALID", fields));
	}
	private void saveAccepted(long sessionId, long participantId, UUID attemptId, String payload) {
		service.capture(sessionId, participantId, new CaptureRequest(attemptId, "mat"));
		service.measurement(sessionId, attemptId, payload);
		service.acknowledge(sessionId, attemptId);
		service.decision(sessionId, attemptId, "ACCEPT");
	}

	private CreateRequest request(TestingProtocol protocol, long testId, LocalDate date, ResultType type, int target, List<Long> athletes) {
		return request(protocol, testId, date, type, target, athletes, List.of());
	}
	private CreateRequest request(TestingProtocol protocol, long testId, LocalDate date, ResultType type, int target,
			List<Long> athletes, List<String> guests) {
		return new CreateRequest(protocol, testId, date, type, target, athletes, guests, List.of(group));
	}
	private List<SessionSummary> list() { return service.list(SessionSearch.first()).items(); }
	private Session create(TestingProtocol protocol, long testId, List<Long> ids) {
		return service.create(request(protocol, testId, LocalDate.of(2026, 12, 21), ResultType.TRAINING, 3, ids));
	}
	private long user(String name, String role) {
		return TestData.insertUser(jdbc, name, "hash", role);
	}
	private long athlete(String name, Long groupId) {
		return jdbc.queryForObject("INSERT INTO athletes(first_name,last_name,birth_year,gender,training_group_id) VALUES (?, 'Athlete', 2000, 'MALE', ?) RETURNING id", Long.class, name, groupId);
	}
	private void login(long id, UserRole role) {
		AuthenticatedUser user = new AuthenticatedUser(id, role.name(), "hash", role, true);
		SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
	}
	private String raw(String id, String protocol, String status, String fields) {
		return "{\"v\":1,\"type\":\"result\",\"id\":\"" + id + "\",\"test\":\"" + protocol
				+ "\",\"status\":\"" + status + "\",\"simulated\":false," + fields + "}";
	}
}

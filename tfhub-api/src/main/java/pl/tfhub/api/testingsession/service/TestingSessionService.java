package pl.tfhub.api.testingsession.service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.AccessDeniedException;
import pl.tfhub.api.user.entity.User;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.service.AccountManagementService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.athlete.dto.response.AthleteResponse;
import pl.tfhub.api.athlete.service.AthleteService;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.common.search.ListSearch;
import pl.tfhub.api.common.search.PageResponse;
import pl.tfhub.api.result.dto.request.CreateResultRequest;
import pl.tfhub.api.result.service.ResultService;
import pl.tfhub.api.test.dto.response.TestResponse;
import pl.tfhub.api.test.service.TestService;
import pl.tfhub.api.testingsession.dto.TestingSessionDtos.*;
import pl.tfhub.api.testingsession.enums.ResultOmittedReason;
import pl.tfhub.api.testingsession.enums.TestingProtocol;
import pl.tfhub.api.testingsession.exception.InvalidTestingSessionRequestException;
import pl.tfhub.api.testingsession.exception.TestingSessionConflictException;
import pl.tfhub.api.testingsession.exception.TestingSessionNotFoundException;
import pl.tfhub.api.testingsession.repository.TestingSessionRepository;
import pl.tfhub.api.testingsession.repository.TestingSessionRepository.AttemptRow;
import pl.tfhub.api.testingsession.repository.TestingSessionRepository.ParticipantRow;
import pl.tfhub.api.testingsession.repository.TestingSessionRepository.SessionListRow;
import pl.tfhub.api.testingsession.repository.TestingSessionRepository.SessionRow;
import tools.jackson.databind.json.JsonMapper;

@Service
public class TestingSessionService {
	private static final Logger LOGGER = LoggerFactory.getLogger(TestingSessionService.class);
	private static final JsonMapper LOG_JSON = JsonMapper.builder().build();
	private final TestingSessionRepository repository;
	private final AccountManagementService accounts;
	private final AccessScopeService access;
	private final AthleteService athletes;
	private final TestService tests;
	private final ResultService results;
	private final ContactMatMeasurementParser parser;
	private final TestingResultCalculator calculator;

	public TestingSessionService(TestingSessionRepository repository, AccountManagementService accounts, AccessScopeService access,
			AthleteService athletes, TestService tests, ResultService results,
			ContactMatMeasurementParser parser, TestingResultCalculator calculator) {
		this.repository = repository;
		this.accounts = accounts;
		this.access = access;
		this.athletes = athletes;
		this.tests = tests;
		this.results = results;
		this.parser = parser;
		this.calculator = calculator;
	}

	@Transactional
	public Session create(CreateRequest request) {
		access.requireCoach();
		TestResponse test = requireCompatibleTest(request.testId(), request.protocol());
		if (!request.protocol().name().equals(test.contactMatCode())) {
			throw new TestingSessionConflictException("Kod maty testu nie pasuje do protokołu sesji.");
		}
		if (request.resultType() != pl.tfhub.api.result.enums.ResultType.TRAINING) {
			throw new InvalidTestingSessionRequestException("Wyniki sesji testowej muszą być wynikami treningowymi.");
		}
		if (!request.isParticipantPresent()) throw new InvalidTestingSessionRequestException("Dodaj co najmniej jednego uczestnika.");
		if (new HashSet<>(request.athleteIds()).size() != request.athleteIds().size()) {
			throw new InvalidTestingSessionRequestException("Zawodnik nie może wystąpić na liście dwa razy.");
		}
		Set<Long> groupIds = new LinkedHashSet<>(request.groupIds());
		groupIds.forEach(access::requireGroupAssignment);
		List<AthleteResponse> selected = request.athleteIds().stream().map(athleteId -> eligibleAthlete(athleteId, groupIds)).toList();
		List<String> guests = request.guestNames().stream().map(this::guestName).toList();
		var user = access.currentUser();
		long id = repository.create(user.id(), user.username(), request.protocol(), request.testId(), request.date(),
				request.resultType(), request.attemptTarget());
		groupIds.forEach(groupId -> repository.addGroup(id, groupId));
		for (int i = 0; i < selected.size(); i++) {
			AthleteResponse athlete = selected.get(i);
			repository.addParticipant(id, athlete.id(), athlete.firstName() + " " + athlete.lastName(), i + 1);
		}
		for (int i = 0; i < guests.size(); i++) {
			repository.addParticipant(id, null, guests.get(i), selected.size() + i + 1);
		}
		return detail(id);
	}

	@Transactional(readOnly = true)
	public PageResponse<SessionSummary> list(SessionSearch search) {
		access.requireCoachOrAdmin();
		ListSearch.requireValid(search.offset(), search.limit(), search.fromDate(), search.toDate());
		var user = access.currentUser();
		boolean coach = user.hasRole(UserRole.COACH);
		return new PageResponse<>(summaries(repository.search(user.id(), coach, access.isAdmin(), search)),
				repository.count(user.id(), coach, access.isAdmin(), search));
	}

	/** Active sessions that the current user can continue. */
	@Transactional(readOnly = true)
	public List<SessionSummary> running() {
		access.requireCoach();
		return summaries(repository.running(access.currentUser().id()));
	}

	@Transactional(readOnly = true)
	public Session detail(long id) { return response(readable(id)); }

	@Transactional
	public void delete(long id) {
		// Deleting also removes results, so it stays with the owner.
		if (!canDelete(manageable(id))) throw new AccessDeniedException("Only the session's owner can delete it");
		List<Long> resultIds = repository.participants(id).stream()
				.map(ParticipantRow::resultId).filter(java.util.Objects::nonNull).toList();
		for (Long resultId : resultIds) {
			// Results of athletes the owner no longer trains stay in those athletes' history.
			if (results.canChangeResult(resultId)) results.deleteResult(resultId);
		}
		repository.deleteAttempts(id);
		repository.deleteParticipants(id);
		repository.deleteSession(id);
	}

	@Transactional
	public Session start(long id) {
		SessionRow session = manageable(id);
		if ("ACTIVE".equals(session.status())) return response(session);
		requireStatus(session, "DRAFT");
		requireCompatibleTest(session.testId(), session.protocol());
		if (repository.participants(id).isEmpty()) throw new TestingSessionConflictException("Dodaj co najmniej jednego zawodnika.");
		repository.status(id, "ACTIVE");
		return response(readable(id));
	}

	/** An administrator hands the session over, for example when its owner left. */
	@Transactional
	public Session changeOwner(long id, long userId) {
		access.requireAdmin();
		repository.session(id, true).orElseThrow(TestingSessionNotFoundException::new);
		User owner = accounts.getAccountEntity(userId);
		if (!owner.isActive() || !owner.getRoles().contains(UserRole.COACH)) {
			throw new InvalidTestingSessionRequestException("Nowy prowadzący musi mieć aktywne konto trenera.");
		}
		repository.owner(id, owner.getId(), owner.getUsername());
		return response(readable(id));
	}

	@Transactional
	public Session changeDate(long id, java.time.LocalDate date) {
		SessionRow session = manageable(id);
		if ("COMPLETED".equals(session.status())) throw new TestingSessionConflictException("Sesja jest już zakończona.");
		if (date == null) throw new InvalidTestingSessionRequestException("Podaj datę.");
		repository.date(id, date);
		return response(readable(id));
	}

	@Transactional
	public Session addParticipant(long id, AddParticipantRequest request) {
		SessionRow session = manageable(id);
		if ("COMPLETED".equals(session.status())) throw new TestingSessionConflictException("Sesja jest już zakończona.");
		if (!request.isParticipantValid()) throw new InvalidTestingSessionRequestException("Wybierz zawodnika albo podaj imię i nazwisko gościa.");
		List<ParticipantRow> current = repository.participants(id);
		if (request.athleteId() != null) {
			if (current.stream().anyMatch(p -> request.athleteId().equals(p.athleteId()))) throw new TestingSessionConflictException("Zawodnik jest już w tej sesji.");
			AthleteResponse athlete = eligibleAthlete(request.athleteId(),
					groups(id).stream().map(SessionGroup::id).collect(Collectors.toSet()));
			repository.addParticipant(id, athlete.id(), athlete.firstName() + " " + athlete.lastName(), current.size() + 1);
		} else {
			repository.addParticipant(id, null, guestName(request.guestName()), current.size() + 1);
		}
		return response(session);
	}

	/** Removes someone added by mistake; a participant with attempts can only be skipped. */
	@Transactional
	public Session removeParticipant(long id, long participantId) {
		SessionRow session = manageable(id);
		if ("COMPLETED".equals(session.status())) throw new TestingSessionConflictException("Sesja jest już zakończona.");
		participant(id, participantId);
		if (repository.attempts(participantId).stream().anyMatch(a -> !a.abandoned())) {
			throw new TestingSessionConflictException("Nie można usunąć uczestnika, który ma próby. Możesz go pominąć.");
		}
		List<ParticipantRow> remaining = repository.participants(id).stream().filter(p -> p.id() != participantId).toList();
		if (remaining.isEmpty()) throw new TestingSessionConflictException("W sesji musi zostać co najmniej jeden uczestnik.");
		repository.deleteParticipant(participantId);
		for (int i = 0; i < remaining.size(); i++) repository.order(remaining.get(i).id(), i + 1);
		return response(session);
	}

	@Transactional
	public Session reorder(long id, List<Long> order) {
		SessionRow session = manageable(id);
		if ("COMPLETED".equals(session.status())) throw new TestingSessionConflictException("Sesja jest już zakończona.");
		List<ParticipantRow> participants = repository.participants(id);
		Set<Long> expected = new HashSet<>(participants.stream().map(ParticipantRow::id).toList());
		if (order.size() != expected.size() || !expected.equals(new HashSet<>(order))) {
			throw new InvalidTestingSessionRequestException("Kolejność musi zawierać każdego uczestnika dokładnie raz.");
		}
		for (int i = 0; i < order.size(); i++) repository.order(order.get(i), i + 1);
		return response(session);
	}

	@Transactional
	public Session participantStatus(long id, long participantId, String status) {
		SessionRow session = manageable(id);
		requireStatus(session, "ACTIVE");
		ParticipantRow participant = participant(id, participantId);
		if (!Set.of("PENDING", "SKIPPED", "FINISHED").contains(status)) throw new InvalidTestingSessionRequestException("Nieprawidłowy status uczestnika.");
		if (hasOpenAttempt(participant.id())) throw new TestingSessionConflictException("Najpierw dokończ lub anuluj bieżącą próbę.");
		repository.participantStatus(participantId, status);
		return response(session);
	}

	@Transactional
	public Session capture(long id, long participantId, CaptureRequest request) {
		SessionRow session = manageable(id);
		requireStatus(session, "ACTIVE");
		ParticipantRow participant = participant(id, participantId);
		AttemptRow existing = repository.attempt(request.attemptId()).orElse(null);
		if (existing != null) {
			if (existing.participantId() != participantId || !existing.deviceId().equals(request.deviceId())) {
				throw new TestingSessionConflictException("Ta próba została już zapisana. Odśwież stronę.");
			}
			return response(session);
		}
		if (!"PENDING".equals(participant.status())) throw new TestingSessionConflictException("Wybierz uczestnika, który nie został zakończony ani pominięty.");
		if (repository.participants(id).stream().anyMatch(p -> hasOpenAttempt(p.id()))) {
			throw new TestingSessionConflictException("Najpierw dokończ lub anuluj bieżącą próbę.");
		}
		int sequence = repository.attempts(participantId).size() + 1;
		repository.addAttempt(request.attemptId(), participantId, sequence, request.deviceId());
		return response(session);
	}

	@Transactional
	public Session measurement(long id, UUID attemptId, String raw) {
		SessionRow session = manageable(id);
		LOGGER.info("Contact mat result received: sessionId={} attemptId={} payload={}",
				id, attemptId, LOG_JSON.writeValueAsString(raw));
		requireStatus(session, "ACTIVE");
		AttemptRow attempt = attempt(id, attemptId);
		if (attempt.abandoned()) throw new TestingSessionConflictException("Próba została anulowana.");
		ContactMatMeasurement measurement;
		try {
			measurement = parser.parse(raw, session.protocol());
		} catch (IllegalArgumentException ex) {
			throw new InvalidTestingSessionRequestException(ex.getMessage());
		}
		if (attempt.rawJson() != null) {
			if (!attempt.rawJson().equals(raw)) throw new TestingSessionConflictException("Próba ma już zapisany inny wynik.");
			return response(session);
		}
		if (repository.deviceResult(attempt.deviceId(), measurement.deviceResultId()).isPresent()) {
			throw new TestingSessionConflictException("Ten wynik z maty został już zapisany.");
		}
		try {
			repository.measurement(attemptId, measurement.deviceResultId(), raw, measurement.status());
		} catch (DataIntegrityViolationException ex) {
			if (ex.getMostSpecificCause().getMessage().contains("uq_testing_device_result")) {
				throw new TestingSessionConflictException("Ten wynik z maty został już zapisany.");
			}
			throw ex;
		}
		return response(session);
	}

	@Transactional
	public Session acknowledge(long id, UUID attemptId) {
		SessionRow session = manageable(id);
		requireStatus(session, "ACTIVE");
		AttemptRow attempt = attempt(id, attemptId);
		if (attempt.abandoned() || attempt.rawJson() == null) throw new TestingSessionConflictException("Nie otrzymano pomiaru.");
		repository.acknowledge(attemptId);
		return response(session);
	}

	@Transactional
	public Session decision(long id, UUID attemptId, String decision) {
		SessionRow session = manageable(id);
		requireStatus(session, "ACTIVE");
		AttemptRow attempt = attempt(id, attemptId);
		if (attempt.abandoned()) throw new TestingSessionConflictException("Próba została anulowana.");
		if (!Set.of("ACCEPT", "DISCARD").contains(decision)) throw new InvalidTestingSessionRequestException("Nieprawidłowa decyzja.");
		if (decision.equals(attempt.decision())) return response(session);
		if (attempt.rawJson() == null) throw new TestingSessionConflictException("Nie otrzymano pomiaru.");
		if ("ACCEPT".equals(decision) && !parser.parse(attempt.rawJson(), session.protocol()).canAccept()) {
			throw new TestingSessionConflictException("Tego pomiaru nie można zaakceptować, bo jest nieprawidłowy.");
		}
		repository.decision(attemptId, decision);
		return response(session);
	}

	@Transactional
	public Session abandon(long id, UUID attemptId) {
		SessionRow session = manageable(id);
		requireStatus(session, "ACTIVE");
		AttemptRow attempt = attempt(id, attemptId);
		if (attempt.rawJson() != null) throw new TestingSessionConflictException("Nie można anulować próby z zapisanym pomiarem.");
		if (!attempt.abandoned()) repository.abandon(attemptId);
		return response(session);
	}

	@Transactional
	public Session end(long id) {
		SessionRow session = manageable(id);
		if ("COMPLETED".equals(session.status())) return response(session);
		requireStatus(session, "ACTIVE");
		List<ParticipantRow> participants = repository.participants(id);
		if (participants.stream().anyMatch(p -> hasOpenAttempt(p.id()))) throw new TestingSessionConflictException("Najpierw dokończ lub anuluj bieżącą próbę.");
		// The test was checked when the session started; deactivating it later must not block the session.
		requireUnit(tests.getTestForResultUpdate(session.testId()), session.protocol());
		for (ParticipantRow participant : participants) {
			List<ContactMatMeasurement> accepted = repository.attempts(participant.id()).stream()
					.filter(a -> "ACCEPT".equals(a.decision()))
					.map(a -> parser.parse(a.rawJson(), session.protocol())).toList();
			java.util.Optional<java.math.BigDecimal> value;
			try {
				value = calculator.calculate(session.protocol(), accepted);
			} catch (IllegalArgumentException ex) {
				throw new TestingSessionConflictException(ex.getMessage());
			}
			if (value.isPresent()) {
				Long resultId = null;
				ResultOmittedReason omitted = participant.athleteId() == null
						? null : omittedReason(participant.athleteId());
				if (participant.athleteId() != null && omitted == null) {
					var result = results.createTestingSessionResult(new CreateResultRequest(participant.athleteId(), session.testId(),
							session.date(), value.get(), pl.tfhub.api.result.enums.ResultType.TRAINING));
					resultId = result.id();
				}
				repository.finalResult(participant.id(), value.get(), resultId, omitted);
			}
		}
		repository.trainingResultType(id);
		repository.status(id, "COMPLETED");
		return response(readable(id));
	}

	private List<SessionSummary> summaries(List<SessionListRow> rows) {
		Map<Long, List<SessionGroup>> groups = repository.groups(rows.stream().map(item -> item.session().id()).toList());
		return rows.stream()
				.map(item -> new SessionSummary(item.session().id(), item.session().ownerName(), item.session().protocol(),
						item.session().testId(), item.testName(), item.session().date(), item.session().status(),
						groups.getOrDefault(item.session().id(), List.of()), item.participantCount(), item.manageable(),
						canDelete(item.session())))
				.toList();
	}
	private SessionRow readable(long id) {
		access.requireCoachOrAdmin();
		return requireVisible(repository.session(id, false).orElseThrow(TestingSessionNotFoundException::new));
	}
	private SessionRow manageable(long id) {
		access.requireCoach();
		SessionRow row = requireVisible(repository.session(id, true).orElseThrow(TestingSessionNotFoundException::new));
		if (!canManage(row)) throw new AccessDeniedException("Only the session's trainers can change it");
		return row;
	}
	private SessionRow requireVisible(SessionRow row) {
		if (!access.isAdmin() && !canManage(row)) throw new TestingSessionNotFoundException();
		return row;
	}
	/** The owner, and coaches who train every group of the session. */
	private boolean canManage(SessionRow row) {
		var user = access.currentUser();
		return user.hasRole(UserRole.COACH) && (row.ownerId() == user.id() || repository.trainsAllGroups(row.id(), user.id()));
	}
	private boolean canDelete(SessionRow row) {
		var user = access.currentUser();
		return user.hasRole(UserRole.COACH) && row.ownerId() == user.id();
	}
	private List<SessionGroup> groups(long sessionId) {
		return repository.groups(List.of(sessionId)).getOrDefault(sessionId, List.of());
	}
	private ParticipantRow participant(long sessionId, long participantId) {
		return repository.participants(sessionId).stream().filter(p -> p.id() == participantId)
				.findFirst().orElseThrow(TestingSessionNotFoundException::new);
	}
	private AttemptRow attempt(long sessionId, UUID id) {
		AttemptRow attempt = repository.attempt(id).orElseThrow(TestingSessionNotFoundException::new);
		participant(sessionId, attempt.participantId());
		return attempt;
	}
	/** Athletes must belong to the session's groups, so every trainer who can open it may see them. */
	private AthleteResponse eligibleAthlete(long id, Set<Long> groupIds) {
		access.requireAthleteWriteAccess(id);
		AthleteResponse athlete = athletes.getAthlete(id);
		if (!athlete.active()) throw new TestingSessionConflictException("Zawodnik jest nieaktywny.");
		if (!groupIds.isEmpty() && !groupIds.contains(athlete.trainingGroupId())) {
			throw new InvalidTestingSessionRequestException("Zawodnik nie należy do grupy tej sesji.");
		}
		return athlete;
	}
	private String guestName(String name) {
		if (name == null || name.isBlank() || name.length() > 201) throw new InvalidTestingSessionRequestException("Imię i nazwisko gościa musi mieć od 1 do 201 znaków.");
		return name.strip();
	}
	private TestResponse requireCompatibleTest(long id, TestingProtocol protocol) {
		TestResponse test = tests.getTest(id);
		if (!test.active()) throw new TestingSessionConflictException("Test jest nieaktywny.");
		requireUnit(test, protocol);
		return test;
	}
	private void requireUnit(TestResponse test, TestingProtocol protocol) {
		String unit = switch (protocol) { case CMJ -> "m"; case DJ -> "m/s"; case POGO -> "s"; };
		if (!unit.equals(test.unit())) throw new TestingSessionConflictException("Test musi mieć jednostkę " + unit + ".");
	}
	private ResultOmittedReason omittedReason(long athleteId) {
		if (!access.trainsAthlete(athleteId)) return ResultOmittedReason.NOT_TRAINED;
		return athletes.getAthlete(athleteId).active() ? null : ResultOmittedReason.INACTIVE;
	}
	private boolean hasOpenAttempt(long participantId) {
		return repository.attempts(participantId).stream().anyMatch(a -> !a.abandoned()
				&& (a.decision() == null || (a.rawJson() != null && a.acknowledgedAt() == null)));
	}
	private void requireStatus(SessionRow row, String expected) {
		if (!expected.equals(row.status())) throw new TestingSessionConflictException("DRAFT".equals(expected) ? "Sesja została już rozpoczęta." : "Sesja nie jest aktywna.");
	}
	private Session response(SessionRow row) {
		List<Participant> participants = new ArrayList<>();
		for (ParticipantRow p : repository.participants(row.id())) {
			List<Attempt> attempts = repository.attempts(p.id()).stream().map(a -> new Attempt(a.id(), a.sequence(),
					a.deviceId(), a.resultId(), a.rawJson(), a.measurementStatus(), a.decision(), a.createdAt(),
					a.receivedAt(), a.decidedAt(), a.rawJson() != null && parser.parse(a.rawJson(), row.protocol()).canAccept(),
					a.abandoned(), a.acknowledgedAt() != null)).toList();
			Long visibleResultId = p.resultId() != null && results.canViewResult(p.resultId()) ? p.resultId() : null;
			participants.add(new Participant(p.id(), p.athleteId(), p.name(), p.order(), p.status(), p.finalValue(),
					visibleResultId, p.omittedReason(), attempts));
		}
		return new Session(row.id(), row.ownerId(), row.ownerName(), row.protocol(), row.testId(), row.date(),
				row.resultType(), row.target(), row.status(), row.createdAt(), row.completedAt(), groups(row.id()),
				participants, canManage(row), canDelete(row));
	}
}

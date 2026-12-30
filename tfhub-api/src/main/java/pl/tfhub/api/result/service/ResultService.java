package pl.tfhub.api.result.service;

import java.util.Map;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Subquery;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.athlete.service.AthleteService;
import pl.tfhub.api.athlete.entity.Athlete;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.result.dto.request.CreateMultipleResultsRequest;
import pl.tfhub.api.result.dto.request.CreateResultEntryRequest;
import pl.tfhub.api.result.dto.request.CreateResultRequest;
import pl.tfhub.api.result.dto.request.UpdateResultRequest;
import pl.tfhub.api.result.dto.response.AthleteResultHistoryResponse;
import pl.tfhub.api.result.dto.response.CreateMultipleResultsResponse;
import pl.tfhub.api.result.dto.response.ResultResponse;
import pl.tfhub.api.result.entity.TestResult;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.result.exception.InactiveAthleteException;
import pl.tfhub.api.result.exception.InactiveTestException;
import pl.tfhub.api.result.exception.InvalidResultSearchException;
import pl.tfhub.api.result.exception.MultipleResultsDuplicateAthleteException;
import pl.tfhub.api.result.exception.ResultNotFoundException;
import pl.tfhub.api.result.repository.AthleteProfileRepository;
import pl.tfhub.api.result.repository.ResultRepository;
import pl.tfhub.api.test.dto.response.TestResponse;
import pl.tfhub.api.test.service.TestService;
import pl.tfhub.api.user.enums.UserRole;

@Service
public class ResultService {

	private final AthleteService athleteService;
	private final TestService testService;
	private final ResultRepository resultRepository;
	private final AthleteProfileRepository athleteProfileRepository;
	private final AccessScopeService accessScopeService;

	public ResultService(
			AthleteService athleteService,
			TestService testService,
			ResultRepository resultRepository,
			AthleteProfileRepository athleteProfileRepository,
			AccessScopeService accessScopeService) {
		this.athleteService = athleteService;
		this.testService = testService;
		this.resultRepository = resultRepository;
		this.athleteProfileRepository = athleteProfileRepository;
		this.accessScopeService = accessScopeService;
	}

	@Transactional(readOnly = true)
	public List<TestResponse> getTestsWithResultsForAthlete(long athleteId) {
		athleteService.getAthlete(athleteId);
		return athleteProfileRepository.findTestsWithResultsForAthlete(athleteId);
	}

	@Transactional(readOnly = true)
	public List<AthleteResultHistoryResponse> getAthleteResultHistory(
			long athleteId,
			List<Long> testIds,
			LocalDate fromDate,
			LocalDate toDate) {
		if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
			throw new InvalidResultSearchException();
		}
		if (testIds != null && testIds.stream().anyMatch(testId -> testId == null || testId <= 0)) {
			throw new InvalidResultSearchException();
		}

		athleteService.getAthlete(athleteId);
		return athleteProfileRepository.findResultHistory(athleteId, testIds, fromDate, toDate);
	}

	@Transactional
	public ResultResponse createResult(CreateResultRequest request) {
		accessScopeService.requireCoach();
		accessScopeService.requireAthleteWriteAccess(request.athleteId());
		requireActiveAthlete(request.athleteId());
		return saveNewResult(request, requireActiveTest(request.testId()));
	}

	/** Saves a result of a testing session, whose test may have been deactivated after the session started. */
	@Transactional
	public ResultResponse createTestingSessionResult(CreateResultRequest request) {
		accessScopeService.requireCoach();
		accessScopeService.requireAthleteWriteAccess(request.athleteId());
		requireActiveAthlete(request.athleteId());
		return saveNewResult(request, testService.getTestForResultUpdate(request.testId()));
	}

	private ResultResponse saveNewResult(CreateResultRequest request, TestResponse test) {
		TestResult result = new TestResult(
				request.athleteId(),
				request.testId(),
				request.resultDate(),
				request.value(),
				request.type());
		return ResultResponse.from(resultRepository.saveAndFlush(result), test);
	}

	@Transactional(readOnly = true)
	public ResultResponse getResult(long id) {
		TestResult result = resultRepository.findById(id)
				.orElseThrow(() -> new ResultNotFoundException(id));
		accessScopeService.requireResultReadAccess(id, result.getAthleteId());
		return ResultResponse.from(
				result, testService.getTestsOfResults(List.of(result.getTestId())).get(result.getTestId()));
	}

	@Transactional(readOnly = true)
	public boolean canViewResult(long id) {
		return resultRepository.findById(id)
				.map(result -> accessScopeService.canAccessAthlete(result.getAthleteId()))
				.orElse(false);
	}

	@Transactional(readOnly = true)
	public boolean canChangeResult(long id) {
		return resultRepository.findById(id)
				.map(result -> accessScopeService.trainsAthlete(result.getAthleteId()))
				.orElse(false);
	}

	@Transactional
	public ResultResponse updateResult(long id, UpdateResultRequest request) {
		accessScopeService.requireCoach();
		TestResult result = resultRepository.findById(id)
				.orElseThrow(() -> new ResultNotFoundException(id));
		accessScopeService.requireResultReadAccess(id, result.getAthleteId());
		accessScopeService.requireAthleteWriteAccess(result.getAthleteId());
		accessScopeService.requireAthleteWriteAccess(request.athleteId());
		athleteService.getAthlete(request.athleteId());
		TestResponse test = request.testId().equals(result.getTestId())
				? testService.getTestForResultUpdate(request.testId())
				: requireActiveTest(request.testId());

		result.update(
				request.athleteId(),
				request.testId(),
				request.resultDate(),
				request.value(),
				request.type());
		return ResultResponse.from(resultRepository.saveAndFlush(result), test);
	}

	@Transactional
	public void deleteResult(long id) {
		accessScopeService.requireCoach();
		TestResult result = resultRepository.findById(id)
				.orElseThrow(() -> new ResultNotFoundException(id));
		accessScopeService.requireResultReadAccess(id, result.getAthleteId());
		accessScopeService.requireAthleteWriteAccess(result.getAthleteId());
		resultRepository.delete(result);
	}

	@Transactional(readOnly = true)
	public List<ResultResponse> searchResults(
			Long athleteId,
			Long testId,
			LocalDate fromDate,
			LocalDate toDate,
			ResultType type) {
		return searchResults(athleteId, testId, fromDate, toDate, type, null);
	}

	@Transactional(readOnly = true)
	public List<ResultResponse> searchResults(
			Long athleteId,
			Long testId,
			LocalDate fromDate,
			LocalDate toDate,
			ResultType type,
			List<Long> requestedGroupIds) {
		if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
			throw new InvalidResultSearchException();
		}
		var user = accessScopeService.currentUser();
		if (!user.isStaff()) {
			throw new org.springframework.security.access.AccessDeniedException(
					"Athlete accounts cannot access the global results list");
		}
		List<Long> groupIds = user.hasRole(UserRole.ADMIN)
				? requestedGroupIds
				: accessScopeService.effectiveGroupIds(requestedGroupIds);

		Specification<TestResult> specification = (root, query, criteriaBuilder) -> {
			List<Predicate> predicates = new ArrayList<>();
			if (athleteId != null) {
				predicates.add(criteriaBuilder.equal(root.get("athleteId"), athleteId));
			}
			if (testId != null) {
				predicates.add(criteriaBuilder.equal(root.get("testId"), testId));
			}
			if (fromDate != null) {
				predicates.add(criteriaBuilder.greaterThanOrEqualTo(root.get("resultDate"), fromDate));
			}
			if (toDate != null) {
				predicates.add(criteriaBuilder.lessThanOrEqualTo(root.get("resultDate"), toDate));
			}
			if (type != null) {
				predicates.add(criteriaBuilder.equal(root.get("type"), type));
			}
			if (groupIds != null) {
				Subquery<Long> athleteIds = query.subquery(Long.class);
				var athlete = athleteIds.from(Athlete.class);
				athleteIds.select(athlete.get("id"))
						.where(athlete.get("trainingGroup").get("id").in(groupIds));
				predicates.add(root.get("athleteId").in(athleteIds));
			}
			return criteriaBuilder.and(predicates.toArray(Predicate[]::new));
		};

		List<TestResult> results = resultRepository.findAll(specification, Sort.by(
				Sort.Order.desc("resultDate"),
				Sort.Order.desc("id")));
		Map<Long, TestResponse> tests = testService.getTestsOfResults(
				results.stream().map(TestResult::getTestId).toList());
		return results.stream()
				.map(result -> ResultResponse.from(result, tests.get(result.getTestId())))
				.toList();
	}

	@Transactional
	public CreateMultipleResultsResponse createMultipleResults(CreateMultipleResultsRequest request) {
		accessScopeService.requireCoach();
		TestResponse test = requireActiveTest(request.testId());

		Set<Long> athleteIds = new HashSet<>();
		for (CreateResultEntryRequest entry : request.results()) {
			if (!athleteIds.add(entry.athleteId())) {
				throw new MultipleResultsDuplicateAthleteException();
			}
		}

		for (CreateResultEntryRequest entry : request.results()) {
			accessScopeService.requireAthleteWriteAccess(entry.athleteId());
			requireActiveAthlete(entry.athleteId());
		}

		List<TestResult> results = request.results().stream()
				.map(entry -> new TestResult(
						entry.athleteId(),
						request.testId(),
						request.resultDate(),
						entry.value(),
						request.type()))
				.toList();

		resultRepository.saveAllAndFlush(results);
		List<ResultResponse> responseResults = results.stream()
				.map(result -> ResultResponse.from(result, test))
				.toList();
		return new CreateMultipleResultsResponse(responseResults.size(), responseResults);
	}

	private TestResponse requireActiveTest(long testId) {
		TestResponse test = testService.getTestForResultUpdate(testId);
		if (!test.active()) {
			throw new InactiveTestException(testId);
		}
		return test;
	}

	private void requireActiveAthlete(long athleteId) {
		if (!athleteService.getAthlete(athleteId).active()) {
			throw new InactiveAthleteException(athleteId);
		}
	}
}

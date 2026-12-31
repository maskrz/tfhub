package pl.tfhub.api.result.service;

import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.athlete.service.AthleteService;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.result.dto.request.CreateMultipleResultsRequest;
import pl.tfhub.api.result.dto.request.CreateResultEntryRequest;
import pl.tfhub.api.result.dto.request.CreateResultRequest;
import pl.tfhub.api.result.dto.request.ResultSearch;
import pl.tfhub.api.result.dto.request.UpdateResultRequest;
import pl.tfhub.api.result.dto.response.AthleteResultHistoryResponse;
import pl.tfhub.api.result.dto.response.CreateMultipleResultsResponse;
import pl.tfhub.api.result.dto.response.ResultPageResponse;
import pl.tfhub.api.result.dto.response.ResultResponse;
import pl.tfhub.api.result.entity.TestResult;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.result.exception.InactiveAthleteException;
import pl.tfhub.api.result.exception.InactiveTestException;
import pl.tfhub.api.result.exception.InvalidResultSearchException;
import pl.tfhub.api.result.exception.MultipleResultsDuplicateAthleteException;
import pl.tfhub.api.result.exception.ResultNotFoundException;
import pl.tfhub.api.result.repository.AthleteProfileRepository;
import pl.tfhub.api.result.repository.ResultListRepository;
import pl.tfhub.api.result.repository.ResultRepository;
import pl.tfhub.api.test.dto.response.TestResponse;
import pl.tfhub.api.test.service.TestService;

@Service
public class ResultService {

	private final AthleteService athleteService;
	private final TestService testService;
	private final ResultRepository resultRepository;
	private final AthleteProfileRepository athleteProfileRepository;
	private final ResultListRepository resultListRepository;
	private final AccessScopeService accessScopeService;

	public ResultService(
			AthleteService athleteService,
			TestService testService,
			ResultRepository resultRepository,
			AthleteProfileRepository athleteProfileRepository,
			ResultListRepository resultListRepository,
			AccessScopeService accessScopeService) {
		this.athleteService = athleteService;
		this.testService = testService;
		this.resultRepository = resultRepository;
		this.athleteProfileRepository = athleteProfileRepository;
		this.resultListRepository = resultListRepository;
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
	public ResultPageResponse searchResults(ResultSearch search) {
		if (!search.isValid()) {
			throw new InvalidResultSearchException();
		}
		ResultSearch visible = search.withGroupIds(readableGroupIds(search.groupIds()));
		return new ResultPageResponse(resultListRepository.find(visible), resultListRepository.count(visible));
	}

	/** Tests to choose from in the results list, including inactive ones that coaches no longer receive elsewhere. */
	@Transactional(readOnly = true)
	public List<TestResponse> getTestsWithResults() {
		return resultListRepository.findTestsWithResults(readableGroupIds(null));
	}

	private List<Long> readableGroupIds(List<Long> requestedGroupIds) {
		if (!accessScopeService.currentUser().isStaff()) {
			throw new AccessDeniedException("Athlete accounts cannot access the global results list");
		}
		return accessScopeService.effectiveGroupIds(requestedGroupIds);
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

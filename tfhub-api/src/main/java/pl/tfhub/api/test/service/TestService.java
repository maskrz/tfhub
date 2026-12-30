package pl.tfhub.api.test.service;

import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import pl.tfhub.api.test.dto.request.ChangeTestStatusRequest;
import pl.tfhub.api.test.dto.request.CreateTestRequest;
import pl.tfhub.api.test.dto.request.TestSearchRequest;
import pl.tfhub.api.test.dto.request.UpdateTestRequest;
import pl.tfhub.api.test.dto.response.TestResponse;
import pl.tfhub.api.test.entity.AthleticTest;
import pl.tfhub.api.test.exception.TestAlreadyExistsException;
import pl.tfhub.api.test.exception.TestHasResultsException;
import pl.tfhub.api.test.exception.TestNotFoundException;
import pl.tfhub.api.test.repository.TestRepository;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.common.search.LikePatterns;
import pl.tfhub.api.test.enums.TestCategory;
import pl.tfhub.api.user.enums.UserRole;

@Service
public class TestService {

	private static final String UNIQUE_CONSTRAINT = "uq_tests_normalized_name";

	private final TestRepository testRepository;
	private final AccessScopeService accessScopeService;

	@Autowired
	public TestService(TestRepository testRepository, AccessScopeService accessScopeService) {
		this.testRepository = testRepository;
		this.accessScopeService = accessScopeService;
	}

	@Transactional
	public TestResponse createTest(CreateTestRequest request) {
		accessScopeService.requireAdmin();
		if (testRepository.existsByNormalizedName(request.name())) {
			throw new TestAlreadyExistsException();
		}

		requireMatchingUnit(request.category(), request.unit());
		AthleticTest test = new AthleticTest(
				request.name(),
				request.unit(),
				request.category(),
				request.higherIsBetter());
		validateContactMatCode(request.contactMatCode(), request.unit(), null);
		test.setContactMatCode(request.contactMatCode());
		try {
			return TestResponse.from(testRepository.saveAndFlush(test));
		} catch (DataIntegrityViolationException exception) {
			if (isDuplicateTestConstraint(exception)) {
				throw new TestAlreadyExistsException();
			}
			throwIfDuplicateCode(exception);
			throw exception;
		}
	}

	@Transactional(readOnly = true)
	public TestResponse getTest(long id) {
		var user = accessScopeService.currentUser();
		if (!user.isStaff()) {
			throw new org.springframework.security.access.AccessDeniedException("Athlete accounts cannot browse tests");
		}
		AthleticTest test = testRepository.findById(id)
				.orElseThrow(() -> new TestNotFoundException(id));
		if (!user.hasRole(UserRole.ADMIN) && !test.isActive()) {
			throw new TestNotFoundException(id);
		}
		return TestResponse.from(test);
	}

	/** Definitions of results the caller has already authorized, including inactive tests. */
	@Transactional(readOnly = true)
	public Map<Long, TestResponse> getTestsOfResults(Collection<Long> ids) {
		return testRepository.findAllById(Set.copyOf(ids)).stream()
				.collect(Collectors.toMap(AthleticTest::getId, TestResponse::from));
	}

	@Transactional(readOnly = true)
	public TestResponse getTestForResultUpdate(long id) {
		accessScopeService.requireCoachOrAdmin();
		AthleticTest test = testRepository.findById(id)
				.orElseThrow(() -> new TestNotFoundException(id));
		return TestResponse.from(test);
	}

	@Transactional
	public TestResponse updateTest(long id, UpdateTestRequest request) {
		accessScopeService.requireAdmin();
		AthleticTest test = testRepository.findById(id)
				.orElseThrow(() -> new TestNotFoundException(id));

		if (testRepository.existsByNormalizedNameAndIdNot(request.name(), id)) {
			throw new TestAlreadyExistsException();
		}

		boolean measurementConfigurationChanged =
				!test.getUnit().equals(request.unit()) || test.getCategory() != request.category();
		String code = test.getContactMatCode();
		if (request.contactMatCode() != null) {
			if (request.contactMatCode().isNull()) code = null;
			else if (request.contactMatCode().isString()) code = request.contactMatCode().stringValue();
			else throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid contact mat code");
		}
		validateContactMatCode(code, request.unit(), id);
		if (measurementConfigurationChanged && testRepository.existsResultsByTestId(id)) {
			throw new TestHasResultsException();
		}
		// Older tests may have a mismatched pair; renaming them must stay possible.
		if (measurementConfigurationChanged) requireMatchingUnit(request.category(), request.unit());

		test.updateDefinition(request.name(), request.unit(), request.category(), request.higherIsBetter());
		test.setContactMatCode(code);
		try {
			return TestResponse.from(testRepository.saveAndFlush(test));
		} catch (DataIntegrityViolationException exception) {
			if (isDuplicateTestConstraint(exception)) {
				throw new TestAlreadyExistsException();
			}
			throwIfDuplicateCode(exception);
			throw exception;
		}
	}

	@Transactional
	public TestResponse changeContactMatCode(long id, String code) {
		accessScopeService.requireAdmin();
		AthleticTest test = testRepository.findById(id).orElseThrow(() -> new TestNotFoundException(id));
		validateContactMatCode(code, test.getUnit(), id);
		test.setContactMatCode(code);
		try {
			return TestResponse.from(testRepository.saveAndFlush(test));
		} catch (DataIntegrityViolationException exception) {
			throwIfDuplicateCode(exception);
			throw exception;
		}
	}

	private void requireMatchingUnit(TestCategory category, String unit) {
		if (!category.unit().equals(unit)) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unit does not match the test category");
		}
	}

	private void validateContactMatCode(String code, String unit, Long id) {
		if (code == null) return;
		if (!unitForCode(code).equals(unit)) {
			throw new ResponseStatusException(HttpStatus.CONFLICT, "Unit does not match contact mat code");
		}
		if (id == null ? testRepository.existsByContactMatCode(code)
				: testRepository.existsByContactMatCodeAndIdNot(code, id)) {
			throw new ResponseStatusException(HttpStatus.CONFLICT, "Contact mat code is already assigned");
		}
	}

	private void throwIfDuplicateCode(Throwable exception) {
		Throwable cause = exception;
		while (cause != null) {
			if (cause instanceof ConstraintViolationException violation
					&& "uq_tests_contact_mat_code".equals(violation.getConstraintName())) {
				throw new ResponseStatusException(HttpStatus.CONFLICT, "Contact mat code is already assigned");
			}
			cause = cause.getCause();
		}
	}

	private String unitForCode(String code) {
		return switch (code) {
			case "CMJ" -> "m";
			case "DJ" -> "m/s";
			case "POGO" -> "s";
			default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid contact mat code");
		};
	}

	@Transactional
	public TestResponse changeTestStatus(long id, ChangeTestStatusRequest request) {
		accessScopeService.requireAdmin();
		AthleticTest test = testRepository.findById(id)
				.orElseThrow(() -> new TestNotFoundException(id));
		test.changeStatus(request.active());
		return TestResponse.from(testRepository.saveAndFlush(test));
	}

	@Transactional(readOnly = true)
	public List<TestResponse> searchTests(TestSearchRequest request) {
		var user = accessScopeService.currentUser();
		if (!user.isStaff()) {
			throw new org.springframework.security.access.AccessDeniedException("Athlete accounts cannot browse tests");
		}
		Specification<AthleticTest> specification = (root, query, criteriaBuilder) -> {
			List<Predicate> predicates = new ArrayList<>();
			if (request.name() != null) {
				predicates.add(criteriaBuilder.like(
						criteriaBuilder.lower(root.get("name")),
						LikePatterns.contains(request.name()), LikePatterns.ESCAPE));
			}
			if (request.unit() != null) {
				predicates.add(criteriaBuilder.equal(root.get("unit"), request.unit()));
			}
			if (request.category() != null) {
				predicates.add(criteriaBuilder.equal(root.get("category"), request.category()));
			}
			if (request.higherIsBetter() != null) {
				predicates.add(criteriaBuilder.equal(root.get("higherIsBetter"), request.higherIsBetter()));
			}
			if (!user.hasRole(UserRole.ADMIN)) {
				predicates.add(criteriaBuilder.isTrue(root.get("active")));
			} else if (request.active() != null) {
				predicates.add(criteriaBuilder.equal(root.get("active"), request.active()));
			}
			return criteriaBuilder.and(predicates.toArray(Predicate[]::new));
		};

		return testRepository.findAll(specification)
				.stream()
				.map(TestResponse::from)
				.toList();
	}

	private boolean isDuplicateTestConstraint(Throwable exception) {
		Throwable cause = exception;
		while (cause != null) {
			if (cause instanceof ConstraintViolationException violation
					&& UNIQUE_CONSTRAINT.equals(violation.getConstraintName())) {
				return true;
			}
			cause = cause.getCause();
		}
		return false;
	}
}

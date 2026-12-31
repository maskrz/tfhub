package pl.tfhub.api.athlete.service;

import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Set;
import java.util.stream.Collectors;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.athlete.dto.request.ChangeAthleteStatusRequest;
import pl.tfhub.api.athlete.dto.request.CreateAthleteRequest;
import pl.tfhub.api.athlete.dto.request.SearchAthletesRequest;
import pl.tfhub.api.athlete.dto.request.UpdateAthleteRequest;
import pl.tfhub.api.athlete.dto.request.UpdateAthletePzlaIdRequest;
import pl.tfhub.api.athlete.dto.response.AthleteResponse;
import pl.tfhub.api.athlete.entity.Athlete;
import pl.tfhub.api.athlete.entity.AthleteAlias;
import pl.tfhub.api.athlete.exception.AthleteAlreadyExistsException;
import pl.tfhub.api.athlete.exception.AthleteAliasConflictException;
import pl.tfhub.api.athlete.exception.AthleteNotFoundException;
import pl.tfhub.api.athlete.exception.InvalidAthleteAliasException;
import pl.tfhub.api.athlete.exception.PzlaIdConflictException;
import pl.tfhub.api.athlete.repository.AthleteAliasRepository;
import pl.tfhub.api.athlete.repository.AthleteRepository;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.common.search.LikePatterns;
import pl.tfhub.api.competition.service.ImportedCompetitionResultService;
import pl.tfhub.api.traininggroup.entity.TrainingGroup;
import pl.tfhub.api.traininggroup.service.TrainingGroupService;

@Service
public class AthleteService {

	private static final String UNIQUE_CONSTRAINT = "uq_athletes_name_birth_year";

	private final AthleteRepository athleteRepository;
	private final TrainingGroupService trainingGroupService;
	private final AccessScopeService accessScopeService;
	private final AthleteAliasRepository athleteAliasRepository;
	private final ImportedCompetitionResultService importedResultService;

	@Autowired
	public AthleteService(
			AthleteRepository athleteRepository,
			TrainingGroupService trainingGroupService,
			AccessScopeService accessScopeService,
			AthleteAliasRepository athleteAliasRepository,
			ImportedCompetitionResultService importedResultService) {
		this.athleteRepository = athleteRepository;
		this.trainingGroupService = trainingGroupService;
		this.accessScopeService = accessScopeService;
		this.athleteAliasRepository = athleteAliasRepository;
		this.importedResultService = importedResultService;
	}

	@Transactional
	public AthleteResponse createAthlete(CreateAthleteRequest request) {
		accessScopeService.requireCoachOrAdmin();
		accessScopeService.requireGroupWhenMissing(request.trainingGroupId() != null);
		TrainingGroup trainingGroup = null;
		if (request.trainingGroupId() != null) {
			accessScopeService.requireGroupManagement(request.trainingGroupId());
			trainingGroup = trainingGroupService.getTrainingGroupEntity(request.trainingGroupId());
		}
		if (athleteRepository.existsByFirstNameAndLastNameAndBirthYear(
				request.firstName(), request.lastName(), request.birthYear())) {
			throw new AthleteAlreadyExistsException();
		}

		Athlete athlete = new Athlete(
				request.firstName(),
				request.lastName(),
				request.birthYear(),
				request.gender(),
				trainingGroup);

		try {
			List<String> aliases = validateAliases(request.aliases());
			Athlete saved = athleteRepository.saveAndFlush(athlete);
			replaceAliases(saved, aliases);
			return toResponse(saved, aliases);
		} catch (DataIntegrityViolationException exception) {
			throw translateConstraint(exception);
		}
	}

	@Transactional(readOnly = true)
	public AthleteResponse getAthlete(long id) {
		accessScopeService.requireAthleteAccess(id);
		Athlete athlete = athleteRepository.findById(id)
				.orElseThrow(() -> new AthleteNotFoundException(id));
		return toResponse(athlete, aliasesFor(List.of(athlete)).getOrDefault(id, List.of()));
	}

	@Transactional(readOnly = true)
	public List<PzlaSyncTarget> getPzlaSyncTargetsForGroup(long groupId) {
		accessScopeService.requireGroupManagement(groupId);
		return athleteRepository
				.findByTrainingGroup_IdOrderByLastNameAscFirstNameAscIdAsc(groupId)
				.stream()
				.map(athlete -> new PzlaSyncTarget(athlete.getId(), athlete.getPzlaId()))
				.toList();
	}

	@Transactional
	public AthleteResponse updateAthlete(long id, UpdateAthleteRequest request) {
		accessScopeService.requireAthleteManagement(id);
		Athlete athlete = athleteRepository.findById(id)
				.orElseThrow(() -> new AthleteNotFoundException(id));

		if (athleteRepository.existsByFirstNameAndLastNameAndBirthYearAndIdNot(
				request.firstName(), request.lastName(), request.birthYear(), id)) {
			throw new AthleteAlreadyExistsException();
		}

		accessScopeService.requireGroupWhenMissing(!request.removesTrainingGroup());
		TrainingGroup newGroup = null;
		Long newGroupId = request.newTrainingGroupId();
		if (newGroupId != null) {
			accessScopeService.requireGroupManagement(newGroupId);
			newGroup = trainingGroupService.getTrainingGroupEntity(newGroupId);
		}

		try {
			List<String> aliases = request.aliases() == null ? null : validateAliases(request.aliases());
			if (aliases != null) {
				athleteAliasRepository.deleteByAthleteId(id);
				athleteAliasRepository.flush();
			}
			athlete.updatePersonalInformation(
					request.firstName(), request.lastName(), request.birthYear(), request.gender());
			if (newGroup != null || request.removesTrainingGroup()) {
				athlete.changeTrainingGroup(newGroup);
			}
			Athlete saved = athleteRepository.saveAndFlush(athlete);
			if (aliases != null) {
				replaceAliases(saved, aliases);
			} else {
				aliases = aliasesFor(List.of(saved)).getOrDefault(id, List.of());
			}
			return toResponse(saved, aliases);
		} catch (DataIntegrityViolationException exception) {
			throw translateConstraint(exception);
		}
	}

	@Transactional
	public AthleteResponse changeAthleteStatus(long id, ChangeAthleteStatusRequest request) {
		accessScopeService.requireAthleteManagement(id);
		Athlete athlete = athleteRepository.findById(id)
				.orElseThrow(() -> new AthleteNotFoundException(id));
		athlete.changeStatus(request.active());
		try {
			Athlete saved = athleteRepository.saveAndFlush(athlete);
			return toResponse(saved, aliasesFor(List.of(saved)).getOrDefault(id, List.of()));
		} catch (DataIntegrityViolationException exception) {
			throw translateConstraint(exception);
		}
	}

	@Transactional(readOnly = true)
	public List<AthleteResponse> searchAthletes(SearchAthletesRequest request) {
		accessScopeService.requireCoachOrAdmin();
		Specification<Athlete> specification = (root, query, criteriaBuilder) -> {
			List<Predicate> predicates = new ArrayList<>();
			if (request.firstName() != null) {
				predicates.add(criteriaBuilder.like(
						criteriaBuilder.lower(root.get("firstName")),
						LikePatterns.contains(request.firstName()), LikePatterns.ESCAPE));
			}
			if (request.lastName() != null) {
				predicates.add(criteriaBuilder.like(
						criteriaBuilder.lower(root.get("lastName")),
						LikePatterns.contains(request.lastName()), LikePatterns.ESCAPE));
			}
			if (request.active() != null) {
				predicates.add(criteriaBuilder.equal(root.get("active"), request.active()));
			}
			if (request.gender() != null) {
				predicates.add(criteriaBuilder.equal(root.get("gender"), request.gender()));
			}
			if (request.birthYear() != null) {
				predicates.add(criteriaBuilder.equal(root.get("birthYear"), request.birthYear()));
			}
			if (!accessScopeService.isAdmin()) {
				List<Long> groupIds = accessScopeService.querySafeIds(accessScopeService.assignedGroupIds());
				predicates.add(root.get("trainingGroup").get("id").in(groupIds));
			}
			return criteriaBuilder.and(predicates.toArray(Predicate[]::new));
		};

		Sort sort = Sort.by(
				Sort.Order.asc("lastName").ignoreCase(),
				Sort.Order.asc("firstName").ignoreCase(),
				Sort.Order.asc("id"));
		List<Athlete> athletes = athleteRepository.findAll(specification, sort);
		Map<Long, List<String>> aliases = aliasesFor(athletes);
		List<Long> trainedGroupIds = accessScopeService.assignedGroupIds();
		return athletes.stream()
				.map(athlete -> AthleteResponse.from(athlete, aliases.getOrDefault(athlete.getId(), List.of()),
						isInGroups(athlete, trainedGroupIds)))
				.toList();
	}

	@Transactional(readOnly = true)
	public void validateActiveTrainingAssignees(List<Long> athleteIds) {
		accessScopeService.requireCoach();
		Set<Long> activeIds = athleteRepository.findAllByIdInAndActiveTrue(athleteIds).stream()
				.map(Athlete::getId)
				.collect(Collectors.toSet());
		for (Long athleteId : athleteIds) {
			if (!activeIds.contains(athleteId)) {
				throw new AthleteNotFoundException(athleteId);
			}

			accessScopeService.requireAthleteWriteAccess(athleteId);
		}
	}

	@Transactional(readOnly = true)
	public Athlete getActiveTrainingAssignee(long athleteId) {
		validateActiveTrainingAssignees(List.of(athleteId));
		return athleteRepository.findById(athleteId)
				.orElseThrow(() -> new AthleteNotFoundException(athleteId));
	}

	/**
	 * Athletes of a group for matching rows of an import, including inactive ones. The caller has already checked
	 * access to the group. An empty query returns all of them.
	 */
	@Transactional(readOnly = true)
	public List<Athlete> findCandidatesInGroup(long groupId, String query) {
		return query == null || query.isBlank()
				? athleteRepository.findAllCandidatesInTrainingGroup(groupId)
				: athleteRepository.findCandidatesInTrainingGroup(
						groupId, LikePatterns.escape(query.strip().toLowerCase(Locale.ROOT)));
	}

	/** The caller has already checked access to the group. */
	@Transactional(readOnly = true)
	public Set<Long> findActiveIdsInGroup(long groupId) {
		return athleteRepository.findByTrainingGroup_IdOrderByLastNameAscFirstNameAscIdAsc(groupId).stream()
				.filter(Athlete::isActive)
				.map(Athlete::getId)
				.collect(Collectors.toSet());
	}

	/** The caller has already checked access to the group. */
	@Transactional(readOnly = true)
	public Optional<Athlete> findInGroup(long athleteId, long groupId) {
		return athleteRepository.findByIdAndTrainingGroup_Id(athleteId, groupId);
	}

	/** The caller has already checked access to the group. */
	@Transactional(readOnly = true)
	public boolean isInGroup(long athleteId, long groupId) {
		return athleteRepository.existsByIdAndTrainingGroup_Id(athleteId, groupId);
	}

	/** Links new rows to an athlete that the caller has already checked, without loading the athlete. */
	@Transactional(readOnly = true)
	public Athlete getReference(long athleteId) {
		return athleteRepository.getReferenceById(athleteId);
	}

	private AthleteResponse toResponse(Athlete athlete, List<String> aliases) {
		return AthleteResponse.from(athlete, aliases, isInGroups(athlete, accessScopeService.assignedGroupIds()));
	}

	private boolean isInGroups(Athlete athlete, List<Long> groupIds) {
		return athlete.getTrainingGroup() != null && groupIds.contains(athlete.getTrainingGroup().getId());
	}

	private Map<Long, List<String>> aliasesFor(List<Athlete> athletes) {
		List<Long> ids = athletes.stream().map(Athlete::getId).filter(java.util.Objects::nonNull).toList();
		if (ids.isEmpty()) {
			return Map.of();
		}
		return athleteAliasRepository.findByAthleteIdInOrderByIdAsc(ids).stream()
				.collect(Collectors.groupingBy(alias -> alias.getAthlete().getId(),
						Collectors.mapping(AthleteAlias::getAlias, Collectors.toList())));
	}

	@Transactional(readOnly = true)
	public List<ImportCandidate> findImportCandidates(long groupId) {
		Map<Long, ImportCandidate> candidates = new LinkedHashMap<>();
		for (AthleteRepository.ImportCandidateRow row : athleteRepository.findImportCandidateRows(groupId)) {
			ImportCandidate candidate = candidates.computeIfAbsent(row.getId(), id -> new ImportCandidate(
					id, row.getFirstName(), row.getLastName(), row.getNormalizedFullName(), new ArrayList<>()));
			if (row.getNormalizedAlias() != null) {
				candidate.normalizedAliases().add(row.getNormalizedAlias());
			}
		}
		return candidates.values().stream().map(candidate -> new ImportCandidate(
				candidate.id(), candidate.firstName(), candidate.lastName(), candidate.normalizedFullName(),
				List.copyOf(candidate.normalizedAliases()))).toList();
	}

	@Transactional(readOnly = true)
	public String normalizeImportName(String name) {
		return athleteAliasRepository.normalize(name);
	}

	public record ImportCandidate(long id, String firstName, String lastName,
			String normalizedFullName, List<String> normalizedAliases) {
	}

	public record PzlaSyncTarget(long athleteId, String pzlaId) {
	}

	private List<String> validateAliases(List<String> aliases) {
		if (aliases == null) {
			return List.of();
		}
		Set<String> keys = new HashSet<>();
		for (String alias : aliases) {
			String key = athleteAliasRepository.normalize(alias);
			if (key == null || key.isEmpty() || key.codePointCount(0, key.length()) > 255) {
				throw new InvalidAthleteAliasException();
			}
			if (!keys.add(key)) {
				throw new AthleteAliasConflictException();
			}
		}
		return List.copyOf(aliases);
	}

	private void replaceAliases(Athlete athlete, List<String> aliases) {
		if (!aliases.isEmpty()) {
			athleteAliasRepository.saveAllAndFlush(aliases.stream()
					.map(alias -> new AthleteAlias(athlete, alias)).toList());
		}
	}

	/** Locks the athlete until the end of the transaction, so the returned PZLA ID stays current. */
	@Transactional(propagation = Propagation.MANDATORY)
	public String lockPzlaId(long id) {
		return athleteRepository.findByIdForUpdate(id)
				.orElseThrow(() -> new AthleteNotFoundException(id))
				.getPzlaId();
	}

	/** Replacing an ID with a different one deletes the results imported so far: they belong to another person. */
	@Transactional
	public AthleteResponse updatePzlaId(long id, UpdateAthletePzlaIdRequest request) {
		accessScopeService.requireAthleteManagement(id);
		Athlete athlete = athleteRepository.findByIdForUpdate(id)
				.orElseThrow(() -> new AthleteNotFoundException(id));
		String previousPzlaId = athlete.getPzlaId();
		boolean replaced = previousPzlaId != null && request.pzlaId() != null
				&& !previousPzlaId.equals(request.pzlaId());
		athlete.changePzlaId(request.pzlaId());
		try {
			Athlete saved = athleteRepository.saveAndFlush(athlete);
			AthleteResponse response = toResponse(saved, aliasesFor(List.of(saved)).getOrDefault(id, List.of()));
			if (replaced) {
				importedResultService.deleteImportedResults(id);
			}
			return response;
		} catch (DataIntegrityViolationException exception) {
			throw translateConstraint(exception);
		}
	}

	private RuntimeException translateConstraint(DataIntegrityViolationException exception) {
		Throwable cause = exception;
		while (cause != null) {
			if (cause instanceof ConstraintViolationException violation) {
				String name = violation.getConstraintName();
				if (UNIQUE_CONSTRAINT.equals(name)) {
					return new AthleteAlreadyExistsException();
				}
				if ("uq_athlete_alias_active_group".equals(name) || "uq_athlete_alias_athlete".equals(name)) {
					return new AthleteAliasConflictException();
				}
				if ("uq_athletes_pzla_id".equals(name)) {
					return new PzlaIdConflictException();
				}
			}
			cause = cause.getCause();
		}
		return exception;
	}
}

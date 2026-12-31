package pl.tfhub.api.traininggroup.service;

import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.traininggroup.dto.request.SaveTrainingGroupRequest;
import pl.tfhub.api.traininggroup.dto.response.TrainingGroupManagementResponse;
import pl.tfhub.api.traininggroup.dto.response.TrainingGroupResponse;
import pl.tfhub.api.traininggroup.entity.TrainingGroup;
import pl.tfhub.api.traininggroup.exception.TrainingGroupNotFoundException;
import pl.tfhub.api.traininggroup.exception.TrainingGroupInUseException;
import pl.tfhub.api.traininggroup.repository.TrainingGroupRepository;
import pl.tfhub.api.traininggroup.dto.response.TrainingGroupManagementResponse.Trainer;
import pl.tfhub.api.traininggroup.exception.InvalidTrainingGroupTrainersException;
import pl.tfhub.api.traininggroup.exception.MainTrainerRequiredException;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.service.AccountMutationLock;

@Service
public class TrainingGroupService {

	private final JdbcClient jdbcClient;
	private final AccessScopeService accessScopeService;
	private final TrainingGroupRepository trainingGroupRepository;
	private final AccountMutationLock accountMutationLock;

	public TrainingGroupService(
			JdbcClient jdbcClient,
			AccessScopeService accessScopeService,
			TrainingGroupRepository trainingGroupRepository,
			AccountMutationLock accountMutationLock) {
		this.jdbcClient = jdbcClient;
		this.accessScopeService = accessScopeService;
		this.trainingGroupRepository = trainingGroupRepository;
		this.accountMutationLock = accountMutationLock;
	}

	@Transactional(readOnly = true)
	public TrainingGroup getTrainingGroupEntity(long id) {
		return trainingGroupRepository.findById(id).orElseThrow(() -> new TrainingGroupNotFoundException(id));
	}

	@Transactional(readOnly = true)
	public List<TrainingGroupResponse> findAccessibleGroups() {
		if (accessScopeService.isAdmin()) {
			return jdbcClient.sql("SELECT id, name FROM training_groups ORDER BY lower(name), id")
					.query((rs, row) -> new TrainingGroupResponse(rs.getLong("id"), rs.getString("name")))
					.list();
		}
		return findAssignedGroups();
	}

	/** Groups the current user trains, and may therefore edit training data for. */
	@Transactional(readOnly = true)
	public List<TrainingGroupResponse> findAssignedGroups() {
		var user = accessScopeService.currentUser();
		if (!user.hasRole(UserRole.COACH)) {
			return List.of();
		}
		return jdbcClient.sql("""
						SELECT g.id, g.name
						FROM training_groups g
						JOIN user_training_group ug ON ug.training_group_id = g.id
						WHERE ug.user_id = :userId
						ORDER BY lower(g.name), g.id
						""")
				.param("userId", user.id())
				.query((rs, row) -> new TrainingGroupResponse(rs.getLong("id"), rs.getString("name")))
				.list();
	}

	@Transactional(readOnly = true)
	public List<TrainingGroupManagementResponse> findAll() {
		accessScopeService.requireAdmin();
		Map<Long, List<Trainer>> trainers = findTrainers();
		Map<Long, Usage> usage = findUsage();
		return trainingGroupRepository.findAll().stream()
				.sorted(Comparator.comparing(TrainingGroup::getName, String.CASE_INSENSITIVE_ORDER)
						.thenComparing(TrainingGroup::getId))
				.map(group -> toManagementResponse(group, trainers, usage))
				.toList();
	}

	@Transactional
	public TrainingGroupManagementResponse create(SaveTrainingGroupRequest request) {
		accessScopeService.requireAdmin();
		accountMutationLock.acquire();
		validateTrainers(request, Set.of());
		TrainingGroup group = trainingGroupRepository.saveAndFlush(
				new TrainingGroup(request.name().trim(), request.mainTrainerId()));
		replaceTrainers(group.getId(), request.trainerIds());
		return toManagementResponse(group, findTrainers(), findUsage());
	}

	@Transactional
	public TrainingGroupManagementResponse update(long id, SaveTrainingGroupRequest request) {
		accessScopeService.requireAdmin();
		accountMutationLock.acquire();
		TrainingGroup group = getTrainingGroupEntity(id);
		validateTrainers(request, Set.copyOf(findTrainers().getOrDefault(id, List.of()).stream()
				.map(Trainer::id).toList()));
		group.update(request.name().trim(), request.mainTrainerId());
		trainingGroupRepository.flush();
		replaceTrainers(id, request.trainerIds());
		return toManagementResponse(group, findTrainers(), findUsage());
	}

	/** Rejects a change that would leave a group without its main trainer. */
	@Transactional(readOnly = true)
	public void requireReplacedAsMainTrainer(long userId, List<Long> remainingGroupIds) {
		List<String> groupNames = trainingGroupRepository.findByMainTrainerIdOrderByNameAsc(userId).stream()
				.filter(group -> !remainingGroupIds.contains(group.getId()))
				.map(TrainingGroup::getName)
				.toList();
		if (!groupNames.isEmpty()) {
			throw new MainTrainerRequiredException(groupNames);
		}
	}

	@Transactional
	public void delete(long id) {
		accessScopeService.requireAdmin();
		accountMutationLock.acquire();
		TrainingGroup group = getTrainingGroupEntity(id);
		replaceTrainers(id, Set.of());
		try {
			trainingGroupRepository.delete(group);
			trainingGroupRepository.flush();
		} catch (DataIntegrityViolationException exception) {
			for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
				if (cause instanceof SQLException sqlException && "23503".equals(sqlException.getSQLState())) {
					throw new TrainingGroupInUseException();
				}
			}
			throw exception;
		}
	}

	private void validateTrainers(SaveTrainingGroupRequest request, Set<Long> currentTrainerIds) {
		if (!request.trainerIds().contains(request.mainTrainerId())) {
			throw new InvalidTrainingGroupTrainersException("The main trainer must be one of the group's trainers");
		}
		Map<Long, Boolean> activeByCoachId = new HashMap<>();
		jdbcClient.sql("""
						SELECT u.id, u.active
						FROM users u
						JOIN user_roles r ON r.user_id = u.id AND r.role = 'COACH'
						WHERE u.id IN (:trainerIds)
						""")
				.param("trainerIds", request.trainerIds())
				.query((rs, row) -> activeByCoachId.put(rs.getLong("id"), rs.getBoolean("active")))
				.list();
		if (!activeByCoachId.keySet().containsAll(request.trainerIds())) {
			throw new InvalidTrainingGroupTrainersException("Every trainer must have a COACH account");
		}
		if (!activeByCoachId.get(request.mainTrainerId())) {
			throw new InvalidTrainingGroupTrainersException("The main trainer's account must be active");
		}
		if (activeByCoachId.entrySet().stream()
				.anyMatch(trainer -> !trainer.getValue() && !currentTrainerIds.contains(trainer.getKey()))) {
			throw new InvalidTrainingGroupTrainersException("New trainers must have active accounts");
		}
	}

	private void replaceTrainers(long groupId, Set<Long> trainerIds) {
		jdbcClient.sql("DELETE FROM user_training_group WHERE training_group_id = :groupId")
				.param("groupId", groupId)
				.update();
		for (Long trainerId : trainerIds) {
			jdbcClient.sql("""
							INSERT INTO user_training_group (user_id, training_group_id)
							VALUES (:trainerId, :groupId)
							""")
					.param("trainerId", trainerId)
					.param("groupId", groupId)
					.update();
		}
	}

	private Map<Long, List<Trainer>> findTrainers() {
		Map<Long, List<Trainer>> trainers = new HashMap<>();
		jdbcClient.sql("""
						SELECT ug.training_group_id, u.id, u.username, u.first_name, u.last_name, u.active
						FROM user_training_group ug
						JOIN users u ON u.id = ug.user_id
						ORDER BY u.id
						""")
				.query((rs, row) -> trainers
						.computeIfAbsent(rs.getLong("training_group_id"), ignored -> new ArrayList<>())
						.add(new Trainer(rs.getLong("id"), rs.getString("username"), rs.getString("first_name"),
								rs.getString("last_name"), rs.getBoolean("active"))))
				.list();
		return trainers;
	}

	private TrainingGroupManagementResponse toManagementResponse(
			TrainingGroup group, Map<Long, List<Trainer>> trainers, Map<Long, Usage> usage) {
		Usage groupUsage = usage.get(group.getId());
		return new TrainingGroupManagementResponse(group.getId(), group.getName(), group.getMainTrainerId(),
				List.copyOf(trainers.getOrDefault(group.getId(), List.of())),
				groupUsage.activeAthletes(), !groupUsage.inUse());
	}

	/** Checks the same references that the restrictive foreign keys guard when a group is deleted. */
	private Map<Long, Usage> findUsage() {
		Map<Long, Usage> usage = new HashMap<>();
		jdbcClient.sql("""
						SELECT g.id,
							(SELECT COUNT(*) FROM athletes a WHERE a.training_group_id = g.id AND a.active) AS active_athletes,
							EXISTS (SELECT 1 FROM athletes a WHERE a.training_group_id = g.id)
							OR EXISTS (SELECT 1 FROM athlete_aliases l WHERE l.training_group_id = g.id)
							OR EXISTS (SELECT 1 FROM training_sessions t WHERE t.training_group_id = g.id)
							OR EXISTS (SELECT 1 FROM training_imports i WHERE i.training_group_id = g.id)
							OR EXISTS (SELECT 1 FROM testing_session_groups s WHERE s.training_group_id = g.id) AS in_use
						FROM training_groups g
						""")
				.query((org.springframework.jdbc.core.RowCallbackHandler) rs -> usage.put(rs.getLong("id"),
						new Usage(rs.getLong("active_athletes"), rs.getBoolean("in_use"))));
		return usage;
	}

	private record Usage(long activeAthletes, boolean inUse) {
	}
}

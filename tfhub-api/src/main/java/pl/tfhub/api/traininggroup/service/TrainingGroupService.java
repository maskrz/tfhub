package pl.tfhub.api.traininggroup.service;

import java.sql.SQLException;
import java.util.Comparator;
import java.util.List;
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
import pl.tfhub.api.user.enums.UserRole;

@Service
public class TrainingGroupService {

	private final JdbcClient jdbcClient;
	private final AccessScopeService accessScopeService;
	private final TrainingGroupRepository trainingGroupRepository;

	public TrainingGroupService(
			JdbcClient jdbcClient,
			AccessScopeService accessScopeService,
			TrainingGroupRepository trainingGroupRepository) {
		this.jdbcClient = jdbcClient;
		this.accessScopeService = accessScopeService;
		this.trainingGroupRepository = trainingGroupRepository;
	}

	@Transactional(readOnly = true)
	public TrainingGroup getTrainingGroupEntity(long id) {
		return trainingGroupRepository.findById(id).orElseThrow(() -> new TrainingGroupNotFoundException(id));
	}

	@Transactional(readOnly = true)
	public List<TrainingGroupResponse> findAccessibleGroups() {
		var user = accessScopeService.currentUser();
		if (user.role() == UserRole.ADMIN) {
			return jdbcClient.sql("SELECT id, name FROM training_groups ORDER BY lower(name), id")
					.query((rs, row) -> new TrainingGroupResponse(rs.getLong("id"), rs.getString("name")))
					.list();
		}
		if (user.role() != UserRole.COACH) {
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
		return trainingGroupRepository.findAll().stream()
				.sorted(Comparator.comparing(TrainingGroup::getName, String.CASE_INSENSITIVE_ORDER)
						.thenComparing(TrainingGroup::getId))
				.map(this::toManagementResponse)
				.toList();
	}

	@Transactional
	public TrainingGroupManagementResponse create(SaveTrainingGroupRequest request) {
		accessScopeService.requireAdmin();
		TrainingGroup group = new TrainingGroup(request.name().trim(), normalizeCoachName(request.coachName()));
		return toManagementResponse(trainingGroupRepository.save(group));
	}

	@Transactional
	public TrainingGroupManagementResponse update(long id, SaveTrainingGroupRequest request) {
		accessScopeService.requireAdmin();
		TrainingGroup group = getTrainingGroupEntity(id);
		group.update(request.name().trim(), normalizeCoachName(request.coachName()));
		return toManagementResponse(group);
	}

	@Transactional
	public void delete(long id) {
		accessScopeService.requireAdmin();
		TrainingGroup group = getTrainingGroupEntity(id);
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

	private TrainingGroupManagementResponse toManagementResponse(TrainingGroup group) {
		return new TrainingGroupManagementResponse(group.getId(), group.getName(), group.getCoachName());
	}

	private String normalizeCoachName(String coachName) {
		if (coachName == null || coachName.isBlank()) {
			return null;
		}
		return coachName.trim();
	}
}

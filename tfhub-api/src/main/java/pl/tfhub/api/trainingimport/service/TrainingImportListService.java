package pl.tfhub.api.trainingimport.service;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.trainingimport.dto.response.TrainingImportListItemResponse;
import pl.tfhub.api.trainingimport.enums.TrainingImportStatus;
import pl.tfhub.api.trainingimport.repository.TrainingImportRepository;

@Service
public class TrainingImportListService {

	private static final List<TrainingImportStatus> ACTIVE_STATUSES = List.of(
			TrainingImportStatus.PENDING,
			TrainingImportStatus.PROCESSING,
			TrainingImportStatus.REVIEW_REQUIRED,
			TrainingImportStatus.FAILED);

	private final TrainingImportRepository importRepository;
	private final AccessScopeService accessScopeService;

	public TrainingImportListService(
			TrainingImportRepository importRepository,
			AccessScopeService accessScopeService) {
		this.importRepository = importRepository;
		this.accessScopeService = accessScopeService;
	}

	@Transactional(readOnly = true)
	public List<TrainingImportListItemResponse> listActive() {
		accessScopeService.requireCoachOrAdmin();
		List<Long> groupIds = accessScopeService.querySafeIds(accessScopeService.assignedGroupIds());
		List<TrainingImportListItemResponse> manageable = importRepository
				.findActiveForGroups(ACTIVE_STATUSES, false, groupIds).stream()
				.map(item -> item.withCanManage(true))
				.toList();
		if (!accessScopeService.isAdmin()) {
			return manageable;
		}
		Set<Long> manageableIds = manageable.stream()
				.map(TrainingImportListItemResponse::id)
				.collect(Collectors.toSet());
		return importRepository.findActiveForGroups(ACTIVE_STATUSES, true, groupIds).stream()
				.map(item -> item.withCanManage(manageableIds.contains(item.id())))
				.toList();
	}
}

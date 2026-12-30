package pl.tfhub.api.trainingimport.service;

import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.trainingimport.entity.TrainingImport;
import pl.tfhub.api.trainingimport.exception.InvalidTrainingImportIdException;
import pl.tfhub.api.trainingimport.exception.TrainingImportNotFoundException;
import pl.tfhub.api.trainingimport.repository.TrainingImportRepository;

@Service
public class TrainingImportAccessService {

	private final TrainingImportRepository importRepository;
	private final AccessScopeService accessScopeService;

	public TrainingImportAccessService(
			TrainingImportRepository importRepository,
			AccessScopeService accessScopeService) {
		this.importRepository = importRepository;
		this.accessScopeService = accessScopeService;
	}

	@Transactional(readOnly = true)
	public TrainingImport getAccessibleImport(long importId) {
		return findAccessibleImport(importId, false);
	}

	@Transactional
	public TrainingImport getAccessibleImportForUpdate(long importId) {
		return findAccessibleImport(importId, true);
	}

	private TrainingImport findAccessibleImport(long importId, boolean forUpdate) {
		if (importId <= 0) {
			throw new InvalidTrainingImportIdException();
		}
		if (forUpdate) {
			accessScopeService.requireCoach();
		} else {
			accessScopeService.requireCoachOrAdmin();
		}
		TrainingImport trainingImport = (forUpdate
				? importRepository.findByIdForUpdate(importId)
				: importRepository.findById(importId))
				.orElseThrow(() -> new TrainingImportNotFoundException(importId));
		if (!canManage(trainingImport)) {
			if (!accessScopeService.isAdmin()) {
				throw new TrainingImportNotFoundException(importId);
			}
			if (forUpdate) {
				throw new AccessDeniedException("Only the group's coaches can change this import");
			}
		}
		return trainingImport;
	}

	/** Whether the current user coaches the group or athlete the import is for. */
	public boolean canManage(TrainingImport trainingImport) {
		return trainingImport.getTrainingGroup() != null
				? accessScopeService.assignedGroupIds().contains(trainingImport.getTrainingGroup().getId())
				: accessScopeService.trainsAthlete(trainingImport.getAthlete().getId());
	}
}

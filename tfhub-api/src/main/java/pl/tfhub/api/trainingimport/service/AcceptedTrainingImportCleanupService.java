package pl.tfhub.api.trainingimport.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.training.service.AcceptedTrainingImportCleanup;
import pl.tfhub.api.trainingimport.repository.TrainingImportRepository;

@Service
public class AcceptedTrainingImportCleanupService implements AcceptedTrainingImportCleanup {

	private final TrainingImportRepository importRepository;
	private final TrainingImportDeletionService deletionService;

	public AcceptedTrainingImportCleanupService(
			TrainingImportRepository importRepository,
			TrainingImportDeletionService deletionService) {
		this.importRepository = importRepository;
		this.deletionService = deletionService;
	}

	@Override
	@Transactional
	public void deleteForTraining(long trainingId) {
		importRepository.findByAcceptedTrainingSessionIdForUpdate(trainingId).ifPresent(deletionService::delete);
	}
}

package pl.tfhub.api.trainingimport.service;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import pl.tfhub.api.trainingimport.repository.TrainingImportRepository;

@Component
public class RejectedTrainingImportCleanupScheduler {

	static final Duration RETENTION = Duration.ofDays(30);

	private static final Logger LOGGER = LoggerFactory.getLogger(RejectedTrainingImportCleanupScheduler.class);

	private final TrainingImportRepository importRepository;
	private final TrainingImportDeletionService deletionService;

	public RejectedTrainingImportCleanupScheduler(
			TrainingImportRepository importRepository,
			TrainingImportDeletionService deletionService) {
		this.importRepository = importRepository;
		this.deletionService = deletionService;
	}

	@Scheduled(initialDelay = 10, fixedDelay = 360, timeUnit = TimeUnit.MINUTES)
	public void deleteExpired() {
		for (long importId : importRepository.findIdsRejectedBefore(
				OffsetDateTime.now(ZoneOffset.UTC).minus(RETENTION))) {
			try {
				deletionService.deleteRejected(importId);
			} catch (RuntimeException exception) {
				LOGGER.error("Rejected training import {} could not be deleted: {}",
						importId, exception.getClass().getSimpleName());
			}
		}
	}
}

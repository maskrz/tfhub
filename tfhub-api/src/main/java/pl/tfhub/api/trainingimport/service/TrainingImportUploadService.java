package pl.tfhub.api.trainingimport.service;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import pl.tfhub.api.athlete.entity.Athlete;
import pl.tfhub.api.athlete.service.AthleteService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.traininggroup.entity.TrainingGroup;
import pl.tfhub.api.traininggroup.service.TrainingGroupService;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.trainingimport.dto.response.TrainingImportUploadResponse;
import pl.tfhub.api.trainingimport.entity.TrainingImport;
import pl.tfhub.api.trainingimport.entity.TrainingImportSourceImage;
import pl.tfhub.api.trainingimport.exception.InvalidTrainingImportUploadException;
import pl.tfhub.api.trainingimport.exception.TrainingImportImageStorageException;
import pl.tfhub.api.trainingimport.repository.TrainingImportRepository;
import pl.tfhub.api.trainingimport.repository.TrainingImportSourceImageRepository;
import pl.tfhub.api.user.entity.User;
import pl.tfhub.api.user.service.AccountManagementService;
import pl.tfhub.api.user.service.AuthenticatedUser;

@Service
public class TrainingImportUploadService {

	private static final Logger LOGGER = LoggerFactory.getLogger(TrainingImportUploadService.class);

	private final TrainingImportRepository trainingImportRepository;
	private final TrainingImportSourceImageRepository sourceImageRepository;
	private final TrainingImportImageProcessor imageProcessor;
	private final TrainingImportImageStorage imageStorage;
	private final TrainingGroupService trainingGroupService;
	private final AccountManagementService accountManagementService;
	private final AccessScopeService accessScopeService;
	private final AthleteService athleteService;

	public TrainingImportUploadService(
			TrainingImportRepository trainingImportRepository,
			TrainingImportSourceImageRepository sourceImageRepository,
			TrainingImportImageProcessor imageProcessor,
			TrainingImportImageStorage imageStorage,
			TrainingGroupService trainingGroupService,
			AccountManagementService accountManagementService,
			AccessScopeService accessScopeService,
			AthleteService athleteService) {
		this.trainingImportRepository = trainingImportRepository;
		this.sourceImageRepository = sourceImageRepository;
		this.imageProcessor = imageProcessor;
		this.imageStorage = imageStorage;
		this.trainingGroupService = trainingGroupService;
		this.accountManagementService = accountManagementService;
		this.accessScopeService = accessScopeService;
		this.athleteService = athleteService;
	}

	@Transactional
	public TrainingImportUploadResponse upload(long trainingGroupId, MultipartFile upload) {
		return upload(trainingGroupId, TrainingType.TEMPO, upload);
	}

	@Transactional
	public TrainingImportUploadResponse upload(
			long trainingGroupId,
			TrainingType trainingType,
			MultipartFile upload) {
		return upload(Long.valueOf(trainingGroupId), null, trainingType, upload);
	}

	@Transactional
	public TrainingImportUploadResponse upload(
			Long trainingGroupId, Long athleteId, TrainingType trainingType, MultipartFile upload) {
		if (trainingType == null) {
			throw new InvalidTrainingImportUploadException("Training type is required");
		}
		if ((trainingGroupId == null) == (athleteId == null)
				|| (trainingGroupId != null && trainingGroupId <= 0)
				|| (athleteId != null && (athleteId <= 0 || trainingType != TrainingType.FREE_TEXT))) {
			throw new InvalidTrainingImportUploadException(
					"Select one group, or one athlete for a FREE_TEXT import");
		}
		accessScopeService.requireCoachOrAdmin();
		AuthenticatedUser authenticatedUser = accessScopeService.currentUser();
		TrainingGroup group = null;
		Athlete athlete = null;
		if (trainingGroupId != null) {
			accessScopeService.requireGroupAssignment(trainingGroupId);
			group = trainingGroupService.getTrainingGroupEntity(trainingGroupId);
		} else {
			athlete = athleteService.getActiveTrainingAssignee(athleteId);
		}
		User initiator = accountManagementService.getAccountEntity(authenticatedUser.id());

		OptimizedTrainingImage optimized = imageProcessor.optimize(upload);
		boolean possibleDuplicate = sourceImageRepository.existsBySha256(optimized.sha256());
		byte[] jpegContents = optimized.contents();
		String storageKey = imageStorage.store(jpegContents);
		registerRollbackCleanup(storageKey);

		OffsetDateTime createdAt = OffsetDateTime.now(ZoneOffset.UTC);
		TrainingImport trainingImport = trainingImportRepository.saveAndFlush(group != null
				? new TrainingImport(group, initiator, createdAt, possibleDuplicate, trainingType)
				: new TrainingImport(athlete, initiator, createdAt, possibleDuplicate));
		sourceImageRepository.saveAndFlush(new TrainingImportSourceImage(
				trainingImport,
				storageKey,
				optimized.originalFilename(),
				jpegContents.length,
				optimized.width(),
				optimized.height(),
				optimized.sha256()));

		return new TrainingImportUploadResponse(
				trainingImport.getId(),
				trainingGroupId,
				trainingImport.getStatus(),
				trainingImport.isPossibleDuplicate());
	}

	private void registerRollbackCleanup(String storageKey) {
		if (!TransactionSynchronizationManager.isSynchronizationActive()) {
			imageStorage.deleteStored(storageKey);
			throw new IllegalStateException("Training import upload requires an active transaction");
		}
		TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
			@Override
			public void afterCompletion(int status) {
				if (status != STATUS_COMMITTED) {
					try {
						imageStorage.deleteStored(storageKey);
					} catch (TrainingImportImageStorageException exception) {
						LOGGER.error("Could not remove image after failed training import persistence", exception);
					}
				}
			}
		});
	}
}

package pl.tfhub.api.trainingimport.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import pl.tfhub.api.trainingimport.enums.TrainingImportStatus;
import pl.tfhub.api.training.enums.TrainingType;

public record TrainingImportListItemResponse(
		long id,
		Long trainingGroupId,
		String trainingGroupName,
		TrainingType trainingType,
		TrainingImportStatus status,
		OffsetDateTime nextRetryAt,
		OffsetDateTime createdAt,
		boolean possibleDuplicate,
		String name,
		LocalDate trainingDate,
		String failureMessage,
		@JsonInclude(JsonInclude.Include.NON_NULL) Long athleteId,
		@JsonInclude(JsonInclude.Include.NON_NULL) String athleteName,
		boolean canManage) {

	public TrainingImportListItemResponse(
			long id,
			Long trainingGroupId,
			String trainingGroupName,
			TrainingType trainingType,
			TrainingImportStatus status,
			OffsetDateTime nextRetryAt,
			OffsetDateTime createdAt,
			boolean possibleDuplicate,
			String name,
			LocalDate trainingDate,
			String failureMessage,
			Long athleteId,
			String athleteName) {
		this(id, trainingGroupId, trainingGroupName, trainingType, status, nextRetryAt, createdAt,
				possibleDuplicate, name, trainingDate, failureMessage, athleteId, athleteName, false);
	}

	public TrainingImportListItemResponse withCanManage(boolean manageable) {
		return new TrainingImportListItemResponse(id, trainingGroupId, trainingGroupName, trainingType, status,
				nextRetryAt, createdAt, possibleDuplicate, name, trainingDate, failureMessage, athleteId, athleteName,
				manageable);
	}

	public TrainingImportListItemResponse(
			long id,
			long trainingGroupId,
			String trainingGroupName,
			TrainingImportStatus status,
			OffsetDateTime nextRetryAt,
			OffsetDateTime createdAt,
			boolean possibleDuplicate,
			String name,
			LocalDate trainingDate,
			String failureMessage) {
		this(id, trainingGroupId, trainingGroupName, TrainingType.TEMPO, status,
				nextRetryAt, createdAt, possibleDuplicate, name, trainingDate, failureMessage, null, null);
	}
}

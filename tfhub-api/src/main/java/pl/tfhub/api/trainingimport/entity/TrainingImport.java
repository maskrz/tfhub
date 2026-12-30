package pl.tfhub.api.trainingimport.entity;

import java.time.OffsetDateTime;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import pl.tfhub.api.traininggroup.entity.TrainingGroup;
import pl.tfhub.api.athlete.entity.Athlete;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.trainingimport.enums.TrainingImportStatus;
import pl.tfhub.api.user.entity.User;

@Entity
@Table(name = "training_imports")
public class TrainingImport {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@ManyToOne(fetch = FetchType.LAZY)
	@JoinColumn(name = "training_group_id", updatable = false)
	private TrainingGroup trainingGroup;

	@ManyToOne(fetch = FetchType.LAZY)
	@JoinColumn(name = "athlete_id", updatable = false)
	private Athlete athlete;

	@Enumerated(EnumType.STRING)
	@Column(name = "training_type", nullable = false, updatable = false, length = 32)
	private TrainingType trainingType;

	@ManyToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "initiated_by_user_id", nullable = false, updatable = false)
	private User initiatedBy;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false, length = 32)
	private TrainingImportStatus status;

	@Column(name = "created_at", nullable = false, updatable = false)
	private OffsetDateTime createdAt;

	@Column(name = "possible_duplicate", nullable = false, updatable = false)
	private boolean possibleDuplicate;

	@Column(name = "automatic_retry_count", nullable = false)
	private int automaticRetryCount;

	@Column(name = "next_retry_at")
	private OffsetDateTime nextRetryAt;

	@Column(name = "rejected_at")
	private OffsetDateTime rejectedAt;

	@Column(name = "accepted_training_session_id")
	private Long acceptedTrainingSessionId;

	@OneToOne(mappedBy = "trainingImport", fetch = FetchType.LAZY, optional = false)
	private TrainingImportSourceImage sourceImage;

	protected TrainingImport() {
	}

	public TrainingImport(
			TrainingGroup trainingGroup,
			User initiatedBy,
			OffsetDateTime createdAt,
			boolean possibleDuplicate) {
		this(trainingGroup, initiatedBy, createdAt, possibleDuplicate, TrainingType.TEMPO);
	}

	public TrainingImport(
			TrainingGroup trainingGroup,
			User initiatedBy,
			OffsetDateTime createdAt,
			boolean possibleDuplicate,
			TrainingType trainingType) {
		this.trainingGroup = trainingGroup;
		this.initiatedBy = initiatedBy;
		this.trainingType = trainingType;
		this.status = TrainingImportStatus.PENDING;
		this.createdAt = createdAt;
		this.possibleDuplicate = possibleDuplicate;
	}

	public TrainingImport(Athlete athlete, User initiatedBy, OffsetDateTime createdAt, boolean possibleDuplicate) {
		this((TrainingGroup) null, initiatedBy, createdAt, possibleDuplicate, TrainingType.FREE_TEXT);
		this.athlete = athlete;
	}

	public Long getId() {
		return id;
	}

	public TrainingGroup getTrainingGroup() {
		return trainingGroup;
	}

	public Athlete getAthlete() {
		return athlete;
	}

	public TrainingType getTrainingType() {
		return trainingType;
	}

	public User getInitiatedBy() {
		return initiatedBy;
	}

	public TrainingImportStatus getStatus() {
		return status;
	}

	public OffsetDateTime getCreatedAt() {
		return createdAt;
	}

	public boolean isPossibleDuplicate() {
		return possibleDuplicate;
	}

	public int getAutomaticRetryCount() {
		return automaticRetryCount;
	}

	public OffsetDateTime getNextRetryAt() {
		return nextRetryAt;
	}

	public Long getAcceptedTrainingSessionId() {
		return acceptedTrainingSessionId;
	}

	public TrainingImportSourceImage getSourceImage() {
		return sourceImage;
	}

	public void changeStatus(TrainingImportStatus status) {
		if (status == TrainingImportStatus.ACCEPTED || status == TrainingImportStatus.REJECTED) {
			throw new IllegalArgumentException("Use an explicit finalization transition for terminal import states");
		}
		this.status = status;
	}

	public void accept(long trainingId) {
		if (status != TrainingImportStatus.REVIEW_REQUIRED || trainingId <= 0) {
			throw new IllegalStateException("Only a reviewed import can be accepted with a training session");
		}
		this.status = TrainingImportStatus.ACCEPTED;
		this.acceptedTrainingSessionId = trainingId;
	}

	public void reject(OffsetDateTime rejectedAt) {
		if (!canBeRejected()) {
			throw new IllegalStateException("Only a reviewed or failed import can be rejected");
		}
		this.status = TrainingImportStatus.REJECTED;
		this.rejectedAt = rejectedAt;
		this.nextRetryAt = null;
	}

	public boolean canBeRejected() {
		return status == TrainingImportStatus.REVIEW_REQUIRED || status == TrainingImportStatus.FAILED;
	}

	public void scheduleAutomaticRetry(OffsetDateTime nextRetryAt) {
		if (status != TrainingImportStatus.FAILED || nextRetryAt == null) {
			throw new IllegalStateException("Only a failed import can have a scheduled retry");
		}
		this.automaticRetryCount++;
		this.nextRetryAt = nextRetryAt;
	}

	public void clearScheduledRetry() {
		this.nextRetryAt = null;
	}

	public void resetAutomaticRetries() {
		this.automaticRetryCount = 0;
		this.nextRetryAt = null;
	}

	void attachSourceImage(TrainingImportSourceImage sourceImage) {
		this.sourceImage = sourceImage;
	}
}

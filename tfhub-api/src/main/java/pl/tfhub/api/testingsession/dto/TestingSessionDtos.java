package pl.tfhub.api.testingsession.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import jakarta.validation.constraints.AssertTrue;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import pl.tfhub.api.common.search.ListSearch;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.testingsession.enums.ResultOmittedReason;
import pl.tfhub.api.testingsession.enums.TestingProtocol;

public final class TestingSessionDtos {
	private TestingSessionDtos() {}

	public record CreateRequest(@NotNull TestingProtocol protocol, @NotNull @Positive Long testId,
			@NotNull LocalDate date, @NotNull ResultType resultType, @NotNull @Positive @Max(100) Integer attemptTarget,
			List<@NotNull @Positive Long> athleteIds, List<@NotBlank @Size(max = 201) String> guestNames,
			@NotEmpty(message = "Wybierz co najmniej jedną grupę.") List<@NotNull @Positive Long> groupIds) {
		public CreateRequest {
			if (attemptTarget == null) attemptTarget = 3;
			if (athleteIds == null) athleteIds = List.of();
			if (guestNames == null) guestNames = List.of();
		}
		@AssertTrue(message = "Dodaj co najmniej jednego uczestnika.")
		public boolean isParticipantPresent() { return !athleteIds.isEmpty() || !guestNames.isEmpty(); }
	}
	public record AddParticipantRequest(@Positive Long athleteId, @Size(max = 201) String guestName) {
		@AssertTrue(message = "Wybierz zawodnika albo podaj imię i nazwisko gościa.")
		public boolean isParticipantValid() {
			return (athleteId != null && guestName == null)
					|| (athleteId == null && guestName != null && !guestName.isBlank());
		}
	}
	public record DateRequest(@NotNull LocalDate date) {}
	public record ReorderRequest(@NotEmpty List<@NotNull @Positive Long> participationIds) {}
	public record OwnerRequest(@NotNull @Positive Long userId) {}
	public record StatusRequest(@NotBlank String status) {}
	public record CaptureRequest(@NotNull UUID attemptId, @NotBlank @Size(max = 256) String deviceId) {}
	public record MeasurementRequest(@NotBlank @Size(max = 16 * 1024) String rawJson) {}
	public record DecisionRequest(@NotBlank String decision) {}
	public record Attempt(UUID id, int sequenceNumber, String deviceId, String deviceResultId,
			String rawJson, String measurementStatus, String decision, Instant createdAt, Instant receivedAt,
			Instant decidedAt, boolean acceptable, boolean abandoned, boolean acknowledged) {}
	public record Participant(long id, Long athleteId, String athleteName, int sequenceNumber, String status,
			BigDecimal finalValue, Long resultId, ResultOmittedReason resultOmittedReason, List<Attempt> attempts) {}
	public record SessionGroup(long id, String name) {}
	public enum SessionStatus { DRAFT, ACTIVE, COMPLETED }
	public enum SessionSort { TEST, DATE, PARTICIPANTS }
	/** Filters, order and requested part of the sessions list; null filters are not applied. */
	public record SessionSearch(String query, SessionStatus status, LocalDate fromDate, LocalDate toDate,
			SessionSort sort, boolean ascending, int offset, int limit) {
		/** The newest sessions. */
		public static SessionSearch first() {
			return new SessionSearch(null, null, null, null, SessionSort.DATE, false, 0, ListSearch.DEFAULT_LIMIT);
		}
	}
	/** A session on a list: without participants and attempts, which only an open session needs. */
	public record SessionSummary(long id, String ownerName, TestingProtocol protocol, long testId, String testName, LocalDate date,
			String status, List<SessionGroup> groups, int participantCount, boolean canManage, boolean canDelete) {}
	public record Session(long id, long ownerId, String ownerName, TestingProtocol protocol, long testId,
			LocalDate date, ResultType resultType, int attemptTarget, String status, Instant createdAt,
			Instant completedAt, List<SessionGroup> groups, List<Participant> participants, boolean canManage,
			boolean canDelete) {}
}

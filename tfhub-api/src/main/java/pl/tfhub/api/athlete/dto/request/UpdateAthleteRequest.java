package pl.tfhub.api.athlete.dto.request;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import pl.tfhub.api.athlete.dto.request.ValidBirthYear;
import pl.tfhub.api.athlete.enums.Gender;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.annotation.JsonDeserialize;
import tools.jackson.databind.node.LongNode;

/** An omitted {@code trainingGroupId} keeps the current group; an explicit null removes the athlete from it. */
public record UpdateAthleteRequest(
		@NotBlank @Size(max = 100) String firstName,
		@NotBlank @Size(max = 100) String lastName,
		@NotNull @Min(1900) @ValidBirthYear
		@JsonDeserialize(using = StrictIntegerDeserializer.class) Integer birthYear,
		@NotNull Gender gender,
		JsonNode trainingGroupId,
		List<@NotBlank @Size(max = 255) String> aliases) {

	public UpdateAthleteRequest {
		firstName = trim(firstName);
		lastName = trim(lastName);
		if (trainingGroupId != null && !trainingGroupId.isNull()
				&& !(trainingGroupId.isIntegralNumber() && trainingGroupId.canConvertToLong()
						&& trainingGroupId.longValue() > 0)) {
			throw new IllegalArgumentException("Training group ID must be a positive integer or null");
		}
	}

	public UpdateAthleteRequest(String firstName, String lastName, Integer birthYear, Gender gender) {
		this(firstName, lastName, birthYear, gender, (Long) null, null);
	}

	public UpdateAthleteRequest(String firstName, String lastName, Integer birthYear, Gender gender, Long trainingGroupId) {
		this(firstName, lastName, birthYear, gender, trainingGroupId, null);
	}

	public UpdateAthleteRequest(String firstName, String lastName, Integer birthYear, Gender gender,
			Long trainingGroupId, List<String> aliases) {
		this(firstName, lastName, birthYear, gender,
				trainingGroupId == null ? null : LongNode.valueOf(trainingGroupId), aliases);
	}

	/** The requested new group, or null when the group is omitted or removed. */
	public Long newTrainingGroupId() {
		return trainingGroupId == null || trainingGroupId.isNull() ? null : trainingGroupId.longValue();
	}

	public boolean removesTrainingGroup() {
		return trainingGroupId != null && trainingGroupId.isNull();
	}

	private static String trim(String value) {
		return value == null ? null : value.strip();
	}
}

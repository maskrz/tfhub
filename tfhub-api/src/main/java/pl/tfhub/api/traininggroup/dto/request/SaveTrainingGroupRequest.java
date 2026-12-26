package pl.tfhub.api.traininggroup.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record SaveTrainingGroupRequest(
		@NotBlank @Size(max = 150) String name,
		@Size(max = 150) String coachName) {
}

package pl.tfhub.api.traininggroup.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.util.Set;

public record SaveTrainingGroupRequest(
		@NotBlank @Size(max = 150) String name,
		@NotEmpty Set<@NotNull @Positive Long> trainerIds,
		@NotNull @Positive Long mainTrainerId) {
}

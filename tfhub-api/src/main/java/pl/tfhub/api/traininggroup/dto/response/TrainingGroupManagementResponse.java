package pl.tfhub.api.traininggroup.dto.response;

import java.util.List;

/** {@code athleteCount} counts active athletes; {@code canDelete} is false while any record refers to the group. */
public record TrainingGroupManagementResponse(
		Long id, String name, long mainTrainerId, List<Trainer> trainers, long athleteCount, boolean canDelete) {

	public record Trainer(long id, String username, String firstName, String lastName, boolean active) {
	}
}

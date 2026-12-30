package pl.tfhub.api.traininggroup.dto.response;

import java.util.List;

public record TrainingGroupManagementResponse(Long id, String name, long mainTrainerId, List<Trainer> trainers) {

	public record Trainer(long id, String username, String firstName, String lastName, boolean active) {
	}
}

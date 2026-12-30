package pl.tfhub.api.user.dto.response;

import java.util.List;
import java.util.Set;
import pl.tfhub.api.user.enums.UserRole;

public record AccountResponse(
		long id,
		String username,
		String firstName,
		String lastName,
		Set<UserRole> roles,
		boolean active,
		List<TrainingGroupAssignment> trainingGroups,
		AthleteAssignment athlete) {

	public record TrainingGroupAssignment(long id, String name, boolean mainTrainer) {
	}

	public record AthleteAssignment(
			long id,
			String firstName,
			String lastName,
			int birthYear,
			Long trainingGroupId,
			String trainingGroupName) {
	}
}

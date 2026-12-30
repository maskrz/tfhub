package pl.tfhub.api.user.dto.response;

import java.util.Set;
import pl.tfhub.api.user.enums.UserRole;

public record AuthenticatedUserResponse(
		boolean authenticated,
		long userId,
		String username,
		String firstName,
		String lastName,
		Set<UserRole> roles,
		Long athleteId) {
}

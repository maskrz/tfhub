package pl.tfhub.api.user.service;

import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.user.dto.response.AuthenticatedUserResponse;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.repository.UserRepository;

/** The account behind a session: whether it is still valid, and its data shown in the application. */
@Service
public class SessionUserService {

	private final UserRepository userRepository;
	private final JdbcClient jdbcClient;

	public SessionUserService(UserRepository userRepository, JdbcClient jdbcClient) {
		this.userRepository = userRepository;
		this.jdbcClient = jdbcClient;
	}

	/** False when the account was deactivated or its roles or password changed since the user signed in. */
	@Transactional(readOnly = true)
	public boolean isUpToDate(AuthenticatedUser user) {
		return userRepository.findById(user.id())
				.map(account -> account.isActive()
						// Also ends sessions opened with the old password while it was being changed.
						&& account.getPasswordHash().equals(user.passwordHash())
						&& account.getRoles().equals(user.roles()))
				.orElse(false);
	}

	@Transactional(readOnly = true)
	public AuthenticatedUserResponse describe(AuthenticatedUser user) {
		Long athleteId = user.hasRole(UserRole.ATHLETE) ? linkedAthleteId(user.id()) : null;
		return jdbcClient.sql("SELECT first_name, last_name FROM users WHERE id = :userId")
				.param("userId", user.id())
				.query((resultSet, rowNumber) -> new AuthenticatedUserResponse(true, user.id(), user.username(),
						resultSet.getString("first_name"), resultSet.getString("last_name"), user.roles(), athleteId))
				.single();
	}

	private Long linkedAthleteId(long userId) {
		List<Long> athleteIds = jdbcClient.sql("SELECT athlete_id FROM user_athlete_access WHERE user_id = :userId")
				.param("userId", userId)
				.query(Long.class)
				.list();
		if (athleteIds.size() != 1) {
			throw new IllegalStateException("ATHLETE accounts must be linked to exactly one athlete");
		}
		return athleteIds.getFirst();
	}
}

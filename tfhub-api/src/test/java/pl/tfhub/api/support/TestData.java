package pl.tfhub.api.support;

import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.service.AuthenticatedUser;

/** Inserts accounts and training groups that satisfy the role and main-trainer constraints. */
public final class TestData {

	/** Main trainer of every group created here; far from generated IDs so tests can keep using 1, 2, 3. */
	public static final long HEAD_COACH_ID = 1_000_001;

	private TestData() {
	}

	/** An administrator who also trains every group created by {@link #insertGroup}. */
	public static AuthenticatedUser headCoach() {
		return new AuthenticatedUser(HEAD_COACH_ID, "head-trainer", "", Set.of(UserRole.ADMIN, UserRole.COACH), true);
	}

	public static long insertUser(JdbcTemplate jdbc, String username, String passwordHash, String... roles) {
		long id = jdbc.queryForObject(
				"INSERT INTO users (username, password_hash) VALUES (?, ?) RETURNING id",
				Long.class, username, passwordHash);
		for (String role : roles) {
			jdbc.update("INSERT INTO user_roles (user_id, role) VALUES (?, ?)", id, role);
		}
		return id;
	}

	public static long insertGroup(JdbcTemplate jdbc, String name) {
		jdbc.update("""
				INSERT INTO users (id, username, password_hash) VALUES (?, 'head-trainer', 'not-used')
				ON CONFLICT DO NOTHING
				""", HEAD_COACH_ID);
		jdbc.update("INSERT INTO user_roles (user_id, role) VALUES (?, 'COACH') ON CONFLICT DO NOTHING", HEAD_COACH_ID);
		return insertGroup(jdbc, name, HEAD_COACH_ID);
	}

	/** One statement, because the group and its main trainer assignment reference each other. */
	public static long insertGroup(JdbcTemplate jdbc, String name, long mainTrainerId) {
		return jdbc.queryForObject("""
				WITH created AS (
					INSERT INTO training_groups (name, main_trainer_id) VALUES (?, ?) RETURNING id, main_trainer_id
				)
				INSERT INTO user_training_group (user_id, training_group_id)
				SELECT main_trainer_id, id FROM created
				RETURNING training_group_id
				""", Long.class, name, mainTrainerId);
	}
}

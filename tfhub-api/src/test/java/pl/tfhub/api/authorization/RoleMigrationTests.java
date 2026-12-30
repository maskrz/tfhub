package pl.tfhub.api.authorization;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers
class RoleMigrationTests {

	@Container
	private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:17-alpine");

	private JdbcTemplate jdbc;

	@BeforeEach
	void migrateToPreviousVersion() {
		jdbc = new JdbcTemplate(new DriverManagerDataSource(
				POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()));
		jdbc.execute("DROP SCHEMA public CASCADE");
		jdbc.execute("CREATE SCHEMA public");
		migrate("24");
	}

	@Test
	void keepsTrainersAndAssignsFirstActiveAdministratorOnlyToGroupsWithoutActiveTrainer() {
		jdbc.update("""
				INSERT INTO users (id, username, password_hash, role, active) VALUES
					(1, 'old-admin', 'x', 'ADMIN', FALSE), (2, 'admin', 'x', 'ADMIN', TRUE),
					(3, 'second-admin', 'x', 'ADMIN', TRUE), (4, 'coach', 'x', 'COACH', TRUE),
					(5, 'second-coach', 'x', 'COACH', TRUE), (6, 'inactive-coach', 'x', 'COACH', FALSE),
					(7, 'athlete', 'x', 'ATHLETE', TRUE)
				""");
		jdbc.update("""
				INSERT INTO training_groups (id, name, coach_name) VALUES
					(1, 'one', 'Free text'), (2, 'several', NULL), (3, 'none', NULL), (4, 'inactive', NULL)
				""");
		jdbc.update("INSERT INTO user_training_group VALUES (4, 1), (5, 2), (4, 2), (6, 4)");

		migrate("25");

		assertEquals(List.of(4L, 4L, 2L, 2L), jdbc.queryForList(
				"SELECT main_trainer_id FROM training_groups ORDER BY id", Long.class));
		assertEquals(List.of("1:4", "2:4", "2:5", "3:2", "4:2", "4:6"), jdbc.queryForList("""
				SELECT training_group_id || ':' || user_id FROM user_training_group
				ORDER BY training_group_id, user_id
				""", String.class));
		assertEquals(List.of("ADMIN", "COACH"), jdbc.queryForList(
				"SELECT role FROM user_roles WHERE user_id = 2 ORDER BY role", String.class));
		assertEquals(List.of("ATHLETE"), jdbc.queryForList(
				"SELECT role FROM user_roles WHERE user_id = 7", String.class));
		assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
				"UPDATE training_groups SET main_trainer_id = 5 WHERE id = 1"));
		assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
				"DELETE FROM user_training_group WHERE user_id = 4 AND training_group_id = 1"));
	}

	@Test
	void migratesEmptyDatabase() {
		migrate("25");

		assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM user_roles", Integer.class));
	}

	private void migrate(String version) {
		Flyway.configure()
				.dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
				.target(version)
				.load()
				.migrate();
	}
}

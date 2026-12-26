package pl.tfhub.api.traininggroup;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class TrainingGroupManagementIntegrationTests {

	@Container
	private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:17-alpine");

	@DynamicPropertySource
	static void configureDatabase(DynamicPropertyRegistry registry) {
		registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
		registry.add("spring.datasource.username", POSTGRES::getUsername);
		registry.add("spring.datasource.password", POSTGRES::getPassword);
	}

	@Autowired private MockMvc mockMvc;
	@Autowired private JdbcTemplate jdbc;
	@Autowired private PasswordEncoder passwords;

	@BeforeEach
	void setup() {
		jdbc.execute("TRUNCATE TABLE users, athletes, training_groups RESTART IDENTITY CASCADE");
		jdbc.update("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)",
				"admin", passwords.encode("password"), "ADMIN");
		jdbc.update("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)",
				"coach", passwords.encode("password"), "COACH");
		jdbc.update("INSERT INTO training_groups (name, coach_name) VALUES ('Existing', 'Coach')");
		jdbc.update("INSERT INTO user_training_group (user_id, training_group_id) VALUES (2, 1)");
	}

	@Test
	void adminCanCreateEditListAndDeleteUnreferencedGroups() throws Exception {
		MockHttpSession admin = login("admin");
		Cookie csrf = csrf(admin);
		mockMvc.perform(post("/api/training-groups").session(admin).cookie(csrf)
						.header("X-XSRF-TOKEN", csrf.getValue()).contentType("application/json")
						.content("{\"name\":\" LA_JS1 \",\"coachName\":\" Jacek Skrzypiński \"}"))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.id").value(2))
				.andExpect(jsonPath("$.name").value("LA_JS1"))
				.andExpect(jsonPath("$.coachName").value("Jacek Skrzypiński"));
		mockMvc.perform(put("/api/training-groups/2").session(admin).cookie(csrf)
						.header("X-XSRF-TOKEN", csrf.getValue()).contentType("application/json")
						.content("{\"name\":\"Sprint\",\"coachName\":\" \"}"))
				.andExpect(status().isOk()).andExpect(jsonPath("$.coachName").isEmpty());
		mockMvc.perform(get("/api/training-groups").session(admin))
				.andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
				.andExpect(jsonPath("$[1].name").value("Sprint"));
		mockMvc.perform(put("/api/training-groups/1").session(admin).cookie(csrf)
						.header("X-XSRF-TOKEN", csrf.getValue()).contentType("application/json")
						.content("{\"name\":\"Existing\",\"coachName\":\"Another trainer\"}"))
				.andExpect(status().isOk());
		assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM user_training_group WHERE user_id = 2 AND training_group_id = 1", Integer.class));
		mockMvc.perform(delete("/api/training-groups/2").session(admin).cookie(csrf)
						.header("X-XSRF-TOKEN", csrf.getValue()))
				.andExpect(status().isNoContent());
		mockMvc.perform(delete("/api/training-groups/2").session(admin).cookie(csrf)
						.header("X-XSRF-TOKEN", csrf.getValue()))
				.andExpect(status().isNotFound());
	}

	@Test
	void rejectsInvalidInputAndNonAdminManagementWithoutChangingAccessibleGroups() throws Exception {
		MockHttpSession admin = login("admin");
		MockHttpSession coach = login("coach");
		Cookie adminCsrf = csrf(admin);
		Cookie coachCsrf = csrf(coach);
		mockMvc.perform(post("/api/training-groups").session(admin).cookie(adminCsrf)
						.header("X-XSRF-TOKEN", adminCsrf.getValue()).contentType("application/json")
						.content("{\"name\":\"  \",\"coachName\":null}"))
				.andExpect(status().isBadRequest());
		mockMvc.perform(post("/api/training-groups").session(admin).cookie(adminCsrf)
						.header("X-XSRF-TOKEN", adminCsrf.getValue()).contentType("application/json")
						.content("{\"name\":\"%s\"}".formatted("x".repeat(151))))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/training-groups")).andExpect(status().isUnauthorized());
		mockMvc.perform(post("/api/training-groups").session(admin).contentType("application/json")
						.content("{\"name\":\"Group\"}"))
				.andExpect(status().isForbidden());
		mockMvc.perform(get("/api/training-groups").session(coach)).andExpect(status().isForbidden());
		mockMvc.perform(post("/api/training-groups").session(coach).cookie(coachCsrf)
						.header("X-XSRF-TOKEN", coachCsrf.getValue()).contentType("application/json")
						.content("{\"name\":\"Group\"}"))
				.andExpect(status().isForbidden());
		mockMvc.perform(put("/api/training-groups/1").session(coach).cookie(coachCsrf)
						.header("X-XSRF-TOKEN", coachCsrf.getValue()).contentType("application/json")
						.content("{\"name\":\"Group\"}"))
				.andExpect(status().isForbidden());
		mockMvc.perform(delete("/api/training-groups/1").session(coach).cookie(coachCsrf)
						.header("X-XSRF-TOKEN", coachCsrf.getValue()))
				.andExpect(status().isForbidden());
		mockMvc.perform(get("/api/training-groups/accessible").session(coach))
				.andExpect(status().isOk()).andExpect(jsonPath("$[0].name").value("Existing"));
	}

	@Test
	void referencedGroupsCannotBeDeletedAndRelationshipsRemain() throws Exception {
		MockHttpSession admin = login("admin");
		Cookie csrf = csrf(admin);
		assertInUse(admin, csrf, 1);
		jdbc.update("DELETE FROM user_training_group WHERE training_group_id = 1");
		jdbc.update("""
				INSERT INTO athletes (first_name, last_name, birth_year, gender, training_group_id)
				VALUES ('A', 'Runner', 2000, 'MALE', 1)
				""");
		assertInUse(admin, csrf, 1);
		jdbc.update("UPDATE athletes SET training_group_id = NULL WHERE training_group_id = 1");
		jdbc.update("INSERT INTO training_sessions (name, training_date, training_group_id) VALUES ('Session', CURRENT_DATE, 1)");
		assertInUse(admin, csrf, 1);
		assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM training_sessions", Integer.class));
		jdbc.update("DELETE FROM training_sessions WHERE training_group_id = 1");
		jdbc.update("INSERT INTO training_imports (training_group_id, initiated_by_user_id) VALUES (1, 1)");
		assertInUse(admin, csrf, 1);
		assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM training_groups WHERE id = 1", Integer.class));
	}

	private void assertInUse(MockHttpSession admin, Cookie csrf, int id) throws Exception {
		mockMvc.perform(delete("/api/training-groups/{id}", id).session(admin).cookie(csrf)
						.header("X-XSRF-TOKEN", csrf.getValue()))
				.andExpect(status().isConflict()).andExpect(jsonPath("$.title").value("Training group is in use"));
	}

	private MockHttpSession login(String username) throws Exception {
		Cookie token = csrf(null);
		var result = mockMvc.perform(post("/api/auth/login").cookie(token)
						.header("X-XSRF-TOKEN", token.getValue()).contentType("application/json")
						.content("{\"username\":\"%s\",\"password\":\"password\"}".formatted(username)))
				.andExpect(status().isOk()).andReturn();
		return (MockHttpSession) result.getRequest().getSession(false);
	}

	private Cookie csrf(MockHttpSession session) throws Exception {
		var request = get("/api/csrf");
		if (session != null) request.session(session);
		return mockMvc.perform(request).andExpect(status().isOk()).andReturn().getResponse().getCookie("XSRF-TOKEN");
	}
}

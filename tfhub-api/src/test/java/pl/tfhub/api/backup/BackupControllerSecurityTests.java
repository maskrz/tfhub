package pl.tfhub.api.backup;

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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import pl.tfhub.api.support.TestData;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class BackupControllerSecurityTests {

	private static final String PASSWORD = "backup-test-password";

	@Container
	private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:17-alpine");

	@DynamicPropertySource
	static void configureDatabase(DynamicPropertyRegistry registry) {
		registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
		registry.add("spring.datasource.username", POSTGRES::getUsername);
		registry.add("spring.datasource.password", POSTGRES::getPassword);
	}

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private JdbcTemplate jdbcTemplate;

	@Autowired
	private PasswordEncoder passwordEncoder;

	@MockitoBean
	private DatabaseBackupService databaseBackupService;

	@BeforeEach
	void resetUsers() {
		jdbcTemplate.execute(
				"TRUNCATE TABLE test_results, athletes, training_groups RESTART IDENTITY CASCADE");
		jdbcTemplate.execute("TRUNCATE TABLE users RESTART IDENTITY CASCADE");
		insertUser("admin", "ADMIN");
		insertUser("coach", "COACH");
		insertUser("athlete", "ATHLETE");
		Long athleteId = jdbcTemplate.queryForObject("""
				INSERT INTO athletes (first_name, last_name, birth_year, gender)
				VALUES ('Backup', 'Athlete', 2000, 'MALE')
				RETURNING id
				""", Long.class);
		jdbcTemplate.update(
				"INSERT INTO user_athlete_access (user_id, athlete_id) VALUES (3, ?)", athleteId);
	}

	@Test
	void databaseBackupEndpointsAreAdminOnly() throws Exception {
		MockHttpSession admin = authenticate("admin");
		Csrf adminCsrf = csrfToken(admin);
		when(databaseBackupService.status()).thenReturn(new DatabaseBackupService.DatabaseBackupStatus(
				"NEVER", null, null, null, 0));
		mockMvc.perform(get("/api/admin/database-backups").session(admin)).andExpect(status().isOk());
		mockMvc.perform(post("/api/admin/database-backups").session(admin).cookie(adminCsrf.cookie())
				.header("X-XSRF-TOKEN", adminCsrf.value())).andExpect(status().isAccepted());
		verify(databaseBackupService).start();
		for (String username : new String[] {"coach", "athlete"}) {
			MockHttpSession session = authenticate(username);
			Csrf csrf = csrfToken(session);
			mockMvc.perform(get("/api/admin/database-backups").session(session)).andExpect(status().isForbidden());
			mockMvc.perform(post("/api/admin/database-backups").session(session).cookie(csrf.cookie())
					.header("X-XSRF-TOKEN", csrf.value())).andExpect(status().isForbidden());
		}
		mockMvc.perform(get("/api/admin/database-backups")).andExpect(status().isUnauthorized());
		mockMvc.perform(post("/api/admin/database-backups").session(admin)).andExpect(status().isForbidden());
	}

	private void insertUser(String username, String role) {
		TestData.insertUser(jdbcTemplate,
				username, passwordEncoder.encode(PASSWORD), role);
	}

	private MockHttpSession authenticate(String username) throws Exception {
		Csrf csrf = csrfToken(null);
		MvcResult result = mockMvc.perform(post("/api/auth/login")
						.cookie(csrf.cookie())
						.header("X-XSRF-TOKEN", csrf.value())
						.contentType("application/json")
						.content("""
								{"username":"%s","password":"%s"}
								""".formatted(username, PASSWORD)))
				.andExpect(status().isOk())
				.andReturn();
		return (MockHttpSession) result.getRequest().getSession(false);
	}

	private Csrf csrfToken(MockHttpSession session) throws Exception {
		var request = get("/api/csrf");
		if (session != null) {
			request.session(session);
		}
		MvcResult result = mockMvc.perform(request).andExpect(status().isOk()).andReturn();
		Cookie cookie = result.getResponse().getCookie("XSRF-TOKEN");
		return new Csrf(cookie, cookie.getValue());
	}

	private record Csrf(Cookie cookie, String value) {
	}
}

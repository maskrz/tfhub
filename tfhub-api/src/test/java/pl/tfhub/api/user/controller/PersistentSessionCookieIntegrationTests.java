package pl.tfhub.api.user.controller;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import pl.tfhub.api.support.TestData;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.ObjectMapper;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
		"server.servlet.session.cookie.name=__Host-TFHUBSESSION",
		"server.servlet.session.cookie.secure=true",
		"tfhub.training-import.processing-enabled=false"
})
@TestPropertySource(locations = "file:src/main/resources/application.properties")
@Testcontainers
class PersistentSessionCookieIntegrationTests {

	private static final String COOKIE_NAME = "__Host-TFHUBSESSION";
	private static final String PASSWORD = "test-password";

	@Container
	private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:17-alpine");

	@DynamicPropertySource
	static void configureDatabase(DynamicPropertyRegistry registry) {
		registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
		registry.add("spring.datasource.username", POSTGRES::getUsername);
		registry.add("spring.datasource.password", POSTGRES::getPassword);
	}

	@LocalServerPort
	private int port;

	@Autowired
	private JdbcTemplate jdbcTemplate;

	@Autowired
	private PasswordEncoder passwordEncoder;

	@Autowired
	private ObjectMapper objectMapper;

	private final HttpClient client = HttpClient.newHttpClient();

	@BeforeEach
	void createUser() {
		jdbcTemplate.update("DELETE FROM users WHERE username = ?", "persistent-cookie-test");
		TestData.insertUser(jdbcTemplate, "persistent-cookie-test", passwordEncoder.encode(PASSWORD), "COACH");
	}

	@Test
	void persistentCookieSurvivesClientRestartAndRenewsOnActivity() throws Exception {
		HttpResponse<String> csrfResponse = get("/api/csrf", "");
		assertTrue(cookieHeader(csrfResponse, "XSRF-TOKEN").contains("Secure"));
		String csrf = cookieValue(csrfResponse.headers().allValues("Set-Cookie"), "XSRF-TOKEN");
		HttpResponse<String> login = send("POST", "/api/auth/login", "XSRF-TOKEN=" + csrf, csrf,
				"{\"username\":\"persistent-cookie-test\",\"password\":\"" + PASSWORD + "\"}");
		assertEquals(200, login.statusCode());
		String loginCookie = cookieHeader(login, COOKIE_NAME);
		assertPersistentSecureCookie(loginCookie);
		String sessionId = cookieValue(List.of(loginCookie), COOKIE_NAME);

		// A new client represents a reopened browser retaining only its persistent cookie.
		HttpClient reopenedBrowser = HttpClient.newHttpClient();
		HttpResponse<String> session = reopenedBrowser.send(HttpRequest.newBuilder(uri("/api/auth/session"))
				.header("Cookie", COOKIE_NAME + "=" + sessionId).GET().build(), HttpResponse.BodyHandlers.ofString());
		assertEquals(200, session.statusCode());
		String renewed = cookieHeader(session, COOKIE_NAME);
		assertPersistentSecureCookie(renewed);
		assertEquals(sessionId, cookieValue(List.of(renewed), COOKIE_NAME));

		HttpResponse<String> secondActivity = get("/api/auth/session", COOKIE_NAME + "=" + sessionId);
		assertEquals(200, secondActivity.statusCode());
		assertPersistentSecureCookie(cookieHeader(secondActivity, COOKIE_NAME));

		String refreshedCsrf = cookieValue(get("/api/csrf", COOKIE_NAME + "=" + sessionId)
				.headers().allValues("Set-Cookie"), "XSRF-TOKEN");
		HttpResponse<String> logout = send("POST", "/api/auth/logout",
				COOKIE_NAME + "=" + sessionId + "; XSRF-TOKEN=" + refreshedCsrf, refreshedCsrf, "{}");
		assertEquals(204, logout.statusCode());
		List<String> logoutCookies = logout.headers().allValues("Set-Cookie");
		String lastSessionCookie = logoutCookies.stream().filter(value -> value.startsWith(COOKIE_NAME + "="))
				.reduce((first, second) -> second).orElseThrow();
		assertTrue(lastSessionCookie.contains("Max-Age=0"));
		HttpResponse<String> afterLogout = get("/api/auth/session", COOKIE_NAME + "=" + sessionId);
		assertEquals(401, afterLogout.statusCode());
		assertTrue(afterLogout.headers().allValues("Set-Cookie").stream()
				.noneMatch(value -> value.startsWith(COOKIE_NAME + "=" + sessionId + ";")));
	}

	@Test
	void revokedPersistentCookieCannotAuthenticate() throws Exception {
		String csrf = cookieValue(get("/api/csrf", "").headers().allValues("Set-Cookie"), "XSRF-TOKEN");
		HttpResponse<String> login = send("POST", "/api/auth/login", "XSRF-TOKEN=" + csrf, csrf,
				"{\"username\":\"persistent-cookie-test\",\"password\":\"" + PASSWORD + "\"}");
		String sessionId = cookieValue(login.headers().allValues("Set-Cookie"), COOKIE_NAME);
		String sessionCookie = COOKIE_NAME + "=" + sessionId;
		HttpResponse<String> sessions = get("/api/auth/sessions", sessionCookie);
		String handle = objectMapper.readTree(sessions.body()).get(0).get("id").asText();
		assertNotEquals(sessionId, handle);
		String refreshedCsrf = cookieValue(get("/api/csrf", sessionCookie).headers().allValues("Set-Cookie"),
				"XSRF-TOKEN");
		HttpResponse<String> revoke = send("DELETE", "/api/auth/sessions/" + handle,
				sessionCookie + "; XSRF-TOKEN=" + refreshedCsrf, refreshedCsrf, "");
		assertEquals(204, revoke.statusCode());
		String lastSessionCookie = revoke.headers().allValues("Set-Cookie").stream()
				.filter(value -> value.startsWith(COOKIE_NAME + "=")).reduce((first, second) -> second).orElseThrow();
		assertTrue(lastSessionCookie.contains("Max-Age=0"));
		assertEquals(401, get("/api/auth/session", sessionCookie).statusCode());
	}

	@Test
	void passwordChangeClearsThePersistentCookie() throws Exception {
		String csrf = cookieValue(get("/api/csrf", "").headers().allValues("Set-Cookie"), "XSRF-TOKEN");
		HttpResponse<String> login = send("POST", "/api/auth/login", "XSRF-TOKEN=" + csrf, csrf,
				"{\"username\":\"persistent-cookie-test\",\"password\":\"" + PASSWORD + "\"}");
		String sessionId = cookieValue(login.headers().allValues("Set-Cookie"), COOKIE_NAME);
		String sessionCookie = COOKIE_NAME + "=" + sessionId;
		String refreshedCsrf = cookieValue(get("/api/csrf", sessionCookie).headers().allValues("Set-Cookie"),
				"XSRF-TOKEN");
		HttpResponse<String> changePassword = send("POST", "/api/auth/change-password",
				sessionCookie + "; XSRF-TOKEN=" + refreshedCsrf, refreshedCsrf,
				"{\"currentPassword\":\"" + PASSWORD + "\",\"newPassword\":\"new-test-password\"}");
		assertEquals(204, changePassword.statusCode());
		String lastSessionCookie = changePassword.headers().allValues("Set-Cookie").stream()
				.filter(value -> value.startsWith(COOKIE_NAME + "=")).reduce((first, second) -> second).orElseThrow();
		assertTrue(lastSessionCookie.contains("Max-Age=0"));
		assertEquals(401, get("/api/auth/session", sessionCookie).statusCode());
	}

	@Test
	void administratorResettingOwnPasswordClearsThePersistentCookie() throws Exception {
		jdbcTemplate.update("UPDATE user_roles SET role = 'ADMIN' WHERE user_id = (SELECT id FROM users WHERE username = ?)", "persistent-cookie-test");
		Long id = jdbcTemplate.queryForObject("SELECT id FROM users WHERE username = ?", Long.class,
				"persistent-cookie-test");
		String csrf = cookieValue(get("/api/csrf", "").headers().allValues("Set-Cookie"), "XSRF-TOKEN");
		HttpResponse<String> login = send("POST", "/api/auth/login", "XSRF-TOKEN=" + csrf, csrf,
				"{\"username\":\"persistent-cookie-test\",\"password\":\"" + PASSWORD + "\"}");
		String sessionId = cookieValue(login.headers().allValues("Set-Cookie"), COOKIE_NAME);
		String sessionCookie = COOKIE_NAME + "=" + sessionId;
		String refreshedCsrf = cookieValue(get("/api/csrf", sessionCookie).headers().allValues("Set-Cookie"),
				"XSRF-TOKEN");
		HttpResponse<String> reset = send("POST", "/api/accounts/" + id + "/password",
				sessionCookie + "; XSRF-TOKEN=" + refreshedCsrf, refreshedCsrf,
				"{\"newPassword\":\"new-test-password\"}");
		assertEquals(204, reset.statusCode());
		String lastSessionCookie = reset.headers().allValues("Set-Cookie").stream()
				.filter(value -> value.startsWith(COOKIE_NAME + "=")).reduce((first, second) -> second).orElseThrow();
		assertTrue(lastSessionCookie.contains("Max-Age=0"));
		assertEquals(401, get("/api/auth/session", sessionCookie).statusCode());
	}

	private void assertPersistentSecureCookie(String cookie) {
		assertTrue(cookie.contains("Max-Age=1209600"));
		assertTrue(cookie.contains("Path=/"));
		assertTrue(cookie.contains("HttpOnly"));
		assertTrue(cookie.contains("Secure"));
		assertTrue(cookie.contains("SameSite=Lax"));
		assertFalse(cookie.toLowerCase().contains("domain="));
	}

	private HttpResponse<String> get(String path, String cookies) throws Exception {
		return client.send(HttpRequest.newBuilder(uri(path)).header("Cookie", cookies).GET().build(),
				HttpResponse.BodyHandlers.ofString());
	}

	private HttpResponse<String> send(String method, String path, String cookies, String csrf, String body)
			throws Exception {
		return client.send(HttpRequest.newBuilder(uri(path))
						.header("Cookie", cookies)
						.header("X-XSRF-TOKEN", csrf)
						.header("Content-Type", "application/json")
						.method(method, HttpRequest.BodyPublishers.ofString(body)).build(),
				HttpResponse.BodyHandlers.ofString());
	}

	private URI uri(String path) {
		return URI.create("http://localhost:" + port + path);
	}

	private String cookieHeader(HttpResponse<String> response, String name) {
		return response.headers().allValues("Set-Cookie").stream()
				.filter(value -> value.startsWith(name + "="))
				.reduce((first, second) -> second).orElseThrow();
	}

	private String cookieValue(List<String> cookies, String name) {
		String cookie = cookies.stream().filter(value -> value.startsWith(name + "="))
				.reduce((first, second) -> second).orElseThrow();
		return cookie.substring(name.length() + 1).split(";", 2)[0];
	}
}

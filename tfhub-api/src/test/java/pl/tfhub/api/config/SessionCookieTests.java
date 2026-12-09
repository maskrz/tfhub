package pl.tfhub.api.config;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SessionCookieTests {

	@Test
	void renewsCookieForLocalHttpUsingTheSessionIdleTimeout() {
		SessionCookie sessionCookie = new SessionCookie("TFHUBSESSION", false);
		MockHttpSession session = new MockHttpSession();
		session.setMaxInactiveInterval((int) Duration.ofDays(14).toSeconds());
		MockHttpServletResponse response = new MockHttpServletResponse();

		sessionCookie.renew(response, session);

		String header = response.getHeader("Set-Cookie");
		assertTrue(header.contains("Max-Age=1209600"));
		assertTrue(header.contains("Path=/"));
		assertTrue(header.contains("HttpOnly"));
		assertTrue(header.contains("SameSite=Lax"));
		assertFalse(header.contains("Secure"));
		assertFalse(header.toLowerCase().contains("domain="));
	}

	@Test
	void clearsProductionCookieWithMatchingSecurityAttributes() {
		SessionCookie sessionCookie = new SessionCookie("__Host-TFHUBSESSION", true);
		MockHttpServletResponse response = new MockHttpServletResponse();

		sessionCookie.clear(response);

		String header = response.getHeader("Set-Cookie");
		assertTrue(header.startsWith("__Host-TFHUBSESSION="));
		assertTrue(header.contains("Max-Age=0"));
		assertTrue(header.contains("Path=/"));
		assertTrue(header.contains("HttpOnly"));
		assertTrue(header.contains("Secure"));
		assertTrue(header.contains("SameSite=Lax"));
		assertFalse(header.toLowerCase().contains("domain="));
	}
}

package pl.tfhub.api.config;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

@Component
public class SessionCookie {

	private final String name;
	private final boolean secure;

	public SessionCookie(
			@Value("${server.servlet.session.cookie.name:TFHUBSESSION}") String name,
			@Value("${server.servlet.session.cookie.secure:false}") boolean secure) {
		this.name = name;
		this.secure = secure;
	}

	public void renew(HttpServletResponse response, HttpSession session) {
		write(response, session.getId(), Duration.ofSeconds(session.getMaxInactiveInterval()));
	}

	public void clear(HttpServletResponse response) {
		write(response, "", Duration.ZERO);
	}

	private void write(HttpServletResponse response, String value, Duration maxAge) {
		ResponseCookie cookie = ResponseCookie.from(name, value)
				.httpOnly(true)
				.secure(secure)
				.sameSite("Lax")
				.path("/")
				.maxAge(maxAge)
				.build();
		response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
	}
}

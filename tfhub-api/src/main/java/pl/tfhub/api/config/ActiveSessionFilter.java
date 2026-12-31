package pl.tfhub.api.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import pl.tfhub.api.user.service.AuthenticatedUser;
import pl.tfhub.api.user.service.SessionUserService;
import pl.tfhub.api.user.service.UserSessionService;

final class ActiveSessionFilter extends OncePerRequestFilter {

	private final SessionUserService sessionUserService;
	private final UserSessionService userSessionService;
	private final SessionCookie sessionCookie;

	ActiveSessionFilter(SessionUserService sessionUserService, UserSessionService userSessionService, SessionCookie sessionCookie) {
		this.sessionUserService = sessionUserService;
		this.userSessionService = userSessionService;
		this.sessionCookie = sessionCookie;
	}

	@Override
	protected void doFilterInternal(
			HttpServletRequest request,
			HttpServletResponse response,
			FilterChain filterChain) throws ServletException, IOException {
		Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
		if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedUser user) {
			var session = request.getSession(false);
			boolean valid = userSessionService.isRegistered(session, user.id())
					&& sessionUserService.isUpToDate(user);
			if (!valid) {
				if (session != null) {
					userSessionService.unregister(session);
					session.invalidate();
				}
				SecurityContextHolder.clearContext();
				sessionCookie.clear(response);
				SecurityErrorResponse.write(response, 401, "Unauthorized", "Authentication is required");
				return;
			}
			sessionCookie.renew(response, session);
		}
		filterChain.doFilter(request, response);
	}
}

package pl.tfhub.api.user.controller;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import pl.tfhub.api.config.SecurityErrorResponse;
import pl.tfhub.api.config.SessionCookie;
import pl.tfhub.api.user.dto.request.ChangePasswordRequest;
import pl.tfhub.api.user.dto.request.LoginRequest;
import pl.tfhub.api.user.dto.response.AuthenticatedUserResponse;
import pl.tfhub.api.user.dto.response.UserSessionResponse;
import pl.tfhub.api.user.service.AuthenticatedUser;
import pl.tfhub.api.user.service.LoginAttemptService;
import pl.tfhub.api.user.service.PasswordChangeService;
import pl.tfhub.api.user.service.UserSessionService;
import pl.tfhub.api.user.enums.UserRole;

@RestController
@RequestMapping("/api")
public class AuthController {

	private static final Logger LOGGER = LoggerFactory.getLogger(AuthController.class);

	private final AuthenticationManager authenticationManager;
	private final SecurityContextRepository securityContextRepository;
	private final SessionAuthenticationStrategy sessionAuthenticationStrategy;
	private final CsrfTokenRepository csrfTokenRepository;
	private final LoginAttemptService loginAttemptService;
	private final PasswordChangeService passwordChangeService;
	private final UserSessionService userSessionService;
	private final SessionCookie sessionCookie;
	private final JdbcClient jdbcClient;

	public AuthController(
			AuthenticationManager authenticationManager,
			SecurityContextRepository securityContextRepository,
			SessionAuthenticationStrategy sessionAuthenticationStrategy,
			CsrfTokenRepository csrfTokenRepository,
			LoginAttemptService loginAttemptService,
			PasswordChangeService passwordChangeService,
			UserSessionService userSessionService,
			SessionCookie sessionCookie,
			JdbcClient jdbcClient) {
		this.authenticationManager = authenticationManager;
		this.securityContextRepository = securityContextRepository;
		this.sessionAuthenticationStrategy = sessionAuthenticationStrategy;
		this.csrfTokenRepository = csrfTokenRepository;
		this.loginAttemptService = loginAttemptService;
		this.passwordChangeService = passwordChangeService;
		this.userSessionService = userSessionService;
		this.sessionCookie = sessionCookie;
		this.jdbcClient = jdbcClient;
	}

	@GetMapping("/csrf")
	public ResponseEntity<Void> csrf(CsrfToken csrfToken) {
		csrfToken.getToken();
		return ResponseEntity.ok().build();
	}

	@PostMapping("/auth/login")
	public ResponseEntity<?> login(
			@Valid @RequestBody LoginRequest request,
			HttpServletRequest servletRequest,
			HttpServletResponse servletResponse) throws Exception {
		String address = servletRequest.getRemoteAddr();
		if (loginAttemptService.isBlocked(address)) {
			return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
					.body(new LoginError("Too many failed login attempts"));
		}

		Authentication authentication;
		try {
			authentication = authenticationManager.authenticate(
					UsernamePasswordAuthenticationToken.unauthenticated(request.username(), request.password()));
		} catch (AuthenticationException exception) {
			loginAttemptService.recordFailure(address);
			LOGGER.warn("Failed login attempt");
			return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
					.body(new LoginError("Invalid username or password"));
		}

		loginAttemptService.recordSuccess(address);
		LOGGER.info("User {} authenticated", ((AuthenticatedUser) authentication.getPrincipal()).id());
		HttpSession session = servletRequest.getSession(true);
		userSessionService.unregister(session);
		sessionAuthenticationStrategy.onAuthentication(authentication, servletRequest, servletResponse);
		userSessionService.register(session, (AuthenticatedUser) authentication.getPrincipal());
		SecurityContext context = SecurityContextHolder.createEmptyContext();
		context.setAuthentication(authentication);
		SecurityContextHolder.setContext(context);
		securityContextRepository.saveContext(context, servletRequest, servletResponse);
		csrfTokenRepository.saveToken(null, servletRequest, servletResponse);
		return ResponseEntity.ok(toResponse((AuthenticatedUser) authentication.getPrincipal()));
	}

	@GetMapping("/auth/session")
	public AuthenticatedUserResponse session(Authentication authentication) {
		return toResponse((AuthenticatedUser) authentication.getPrincipal());
	}

	@GetMapping("/auth/sessions")
	public List<UserSessionResponse> sessions(
			Authentication authentication,
			HttpServletRequest request) {
		AuthenticatedUser user = (AuthenticatedUser) authentication.getPrincipal();
		return userSessionService.getSessions(user.id(), request.getSession(false));
	}

	@DeleteMapping("/auth/sessions/{sessionHandle}")
	public ResponseEntity<Void> revokeSession(
			@PathVariable String sessionHandle,
			Authentication authentication,
			HttpServletRequest request,
			HttpServletResponse response) {
		AuthenticatedUser user = (AuthenticatedUser) authentication.getPrincipal();
		HttpSession currentSession = request.getSession(false);
		var revoked = userSessionService.revoke(user.id(), sessionHandle, currentSession);
		if (revoked.isEmpty()) {
			return ResponseEntity.notFound().build();
		}
		if (revoked.get()) {
			SecurityContextHolder.clearContext();
			securityContextRepository.saveContext(SecurityContextHolder.createEmptyContext(), request, response);
			csrfTokenRepository.saveToken(null, request, response);
			sessionCookie.clear(response);
		}
		return ResponseEntity.noContent().build();
	}

	@PostMapping("/auth/change-password")
	public ResponseEntity<Void> changePassword(
			@Valid @RequestBody ChangePasswordRequest request,
			Authentication authentication,
			HttpServletRequest servletRequest,
			HttpServletResponse servletResponse) {
		AuthenticatedUser user = (AuthenticatedUser) authentication.getPrincipal();
		passwordChangeService.changePassword(user.id(), request);

		HttpSession session = servletRequest.getSession(false);
		if (session != null) {
			userSessionService.unregister(session);
			session.invalidate();
		}
		SecurityContextHolder.clearContext();
		sessionCookie.clear(servletResponse);
		return ResponseEntity.noContent().build();
	}

	@PostMapping("/auth/logout")
	public ResponseEntity<Void> logout(
			HttpServletRequest request,
			HttpServletResponse response,
			Authentication authentication) {
		HttpSession session = request.getSession(false);
		if (session != null) {
			userSessionService.unregister(session);
			session.invalidate();
		}
		SecurityContextHolder.clearContext();
		securityContextRepository.saveContext(SecurityContextHolder.createEmptyContext(), request, response);
		csrfTokenRepository.saveToken(null, request, response);
		sessionCookie.clear(response);
		if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedUser user) {
			LOGGER.info("User {} logged out", user.id());
		}
		return ResponseEntity.noContent().build();
	}

	private AuthenticatedUserResponse toResponse(AuthenticatedUser user) {
		Long athleteId = null;
		if (user.hasRole(UserRole.ATHLETE)) {
			List<Long> athleteIds = jdbcClient.sql("""
							SELECT athlete_id
							FROM user_athlete_access
							WHERE user_id = :userId
							ORDER BY athlete_id
							""")
					.param("userId", user.id())
					.query(Long.class)
					.list();
			if (athleteIds.size() != 1) {
				throw new IllegalStateException("ATHLETE accounts must be linked to exactly one athlete");
			}
			athleteId = athleteIds.getFirst();
		}
		Long linkedAthleteId = athleteId;
		return jdbcClient.sql("SELECT first_name, last_name FROM users WHERE id = :userId")
				.param("userId", user.id())
				.query((resultSet, rowNumber) -> new AuthenticatedUserResponse(true, user.id(), user.username(),
						resultSet.getString("first_name"), resultSet.getString("last_name"), user.roles(), linkedAthleteId))
				.single();
	}

	private record LoginError(String title) {
	}
}

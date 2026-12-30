package pl.tfhub.api.user.service;

import java.util.Collection;
import java.util.Set;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import pl.tfhub.api.user.enums.UserRole;

public record AuthenticatedUser(
		long id,
		String username,
		String passwordHash,
		Set<UserRole> roles,
		boolean active) implements UserDetails {

	public AuthenticatedUser {
		roles = Set.copyOf(roles);
	}

	public AuthenticatedUser(long id, String username, String passwordHash, UserRole role, boolean active) {
		this(id, username, passwordHash, Set.of(role), active);
	}

	/** Leaves out the password hash, so that it cannot end up in a log. */
	@Override
	public String toString() {
		return "AuthenticatedUser[id=" + id + ", roles=" + roles + ", active=" + active + "]";
	}

	public boolean hasRole(UserRole role) {
		return roles.contains(role);
	}

	/** Administrators and coaches may browse sports data; athletes only see their own. */
	public boolean isStaff() {
		return hasRole(UserRole.ADMIN) || hasRole(UserRole.COACH);
	}

	@Override
	public Collection<? extends GrantedAuthority> getAuthorities() {
		return roles.stream().map(role -> new SimpleGrantedAuthority("ROLE_" + role.name())).toList();
	}

	@Override
	public String getPassword() {
		return passwordHash;
	}

	@Override
	public String getUsername() {
		return username;
	}

	@Override
	public boolean isEnabled() {
		return active;
	}
}

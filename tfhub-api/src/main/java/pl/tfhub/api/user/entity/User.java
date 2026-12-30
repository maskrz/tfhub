package pl.tfhub.api.user.entity;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.Set;
import pl.tfhub.api.user.enums.UserRole;

@Entity
@Table(name = "users")
public class User {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@Column(nullable = false, length = 100)
	private String username;

	@Column(name = "password_hash", nullable = false, length = 255)
	private String passwordHash;

	@Column(name = "first_name", length = 100)
	private String firstName;

	@Column(name = "last_name", length = 100)
	private String lastName;

	@ElementCollection(fetch = FetchType.EAGER)
	@CollectionTable(name = "user_roles", joinColumns = @JoinColumn(name = "user_id"))
	@Enumerated(EnumType.STRING)
	@Column(name = "role", nullable = false, length = 20)
	private Set<UserRole> roles = new HashSet<>();

	@Column(nullable = false)
	private boolean active = true;

	@Column(name = "created_at", nullable = false)
	private OffsetDateTime createdAt;

	@Column(name = "password_changed_at", nullable = false)
	private OffsetDateTime passwordChangedAt;

	protected User() {
	}

	public User(
			String username,
			String passwordHash,
			String firstName,
			String lastName,
			Set<UserRole> roles,
			OffsetDateTime createdAt) {
		this.username = username;
		this.passwordHash = passwordHash;
		this.firstName = firstName;
		this.lastName = lastName;
		this.roles.addAll(roles);
		this.active = true;
		this.createdAt = createdAt;
		this.passwordChangedAt = createdAt;
	}

	public Long getId() {
		return id;
	}

	public String getUsername() {
		return username;
	}

	public String getPasswordHash() {
		return passwordHash;
	}

	public String getFirstName() {
		return firstName;
	}

	public String getLastName() {
		return lastName;
	}

	public Set<UserRole> getRoles() {
		return Set.copyOf(roles);
	}

	public boolean isActive() {
		return active;
	}

	public void updateAccount(String username, String firstName, String lastName, Set<UserRole> roles) {
		this.username = username;
		this.firstName = firstName;
		this.lastName = lastName;
		this.roles.retainAll(roles);
		this.roles.addAll(roles);
	}

	public void changeStatus(boolean active) {
		this.active = active;
	}

	public void changePassword(String passwordHash, OffsetDateTime passwordChangedAt) {
		this.passwordHash = passwordHash;
		this.passwordChangedAt = passwordChangedAt;
	}
}

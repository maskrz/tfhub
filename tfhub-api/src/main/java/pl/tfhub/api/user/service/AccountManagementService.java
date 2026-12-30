package pl.tfhub.api.user.service;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.athlete.service.AthleteService;
import pl.tfhub.api.common.search.LikePatterns;
import pl.tfhub.api.traininggroup.exception.TrainingGroupNotFoundException;
import pl.tfhub.api.traininggroup.service.TrainingGroupService;
import pl.tfhub.api.user.dto.request.CreateAccountRequest;
import pl.tfhub.api.user.dto.request.ResetAccountPasswordRequest;
import pl.tfhub.api.user.dto.request.UpdateAccountRequest;
import pl.tfhub.api.user.dto.response.AccountResponse;
import pl.tfhub.api.user.entity.User;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.exception.AccountNotFoundException;
import pl.tfhub.api.user.exception.DuplicateAthleteAccountException;
import pl.tfhub.api.user.exception.DuplicateUsernameException;
import pl.tfhub.api.user.exception.InvalidAccountAssignmentException;
import pl.tfhub.api.user.exception.LastActiveAdministratorException;
import pl.tfhub.api.user.repository.UserRepository;

@Service
public class AccountManagementService {

	private final UserRepository userRepository;
	private final TrainingGroupService trainingGroupService;
	private final AthleteService athleteService;
	private final JdbcTemplate jdbcTemplate;
	private final JdbcClient jdbcClient;
	private final PasswordEncoder passwordEncoder;
	private final AccountMutationLock accountMutationLock;

	public AccountManagementService(
			UserRepository userRepository,
			TrainingGroupService trainingGroupService,
			AthleteService athleteService,
			JdbcTemplate jdbcTemplate,
			JdbcClient jdbcClient,
			PasswordEncoder passwordEncoder,
			AccountMutationLock accountMutationLock) {
		this.userRepository = userRepository;
		this.trainingGroupService = trainingGroupService;
		this.athleteService = athleteService;
		this.jdbcTemplate = jdbcTemplate;
		this.jdbcClient = jdbcClient;
		this.passwordEncoder = passwordEncoder;
		this.accountMutationLock = accountMutationLock;
	}

	@Transactional(readOnly = true)
	public List<AccountResponse> listAccounts(String username, UserRole role, Boolean active) {
		String filter = username == null || username.isBlank() ? null : username.trim();
		StringBuilder query = new StringBuilder("""
				SELECT id, username, first_name, last_name, active
				FROM users
				WHERE TRUE
				""");
		if (filter != null) {
			query.append(" AND lower(trim(username)) LIKE '%' || lower(:username) || '%'");
		}
		if (role != null) {
			query.append(" AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = users.id AND r.role = :role)");
		}
		if (active != null) {
			query.append(" AND active = :active");
		}
		query.append(" ORDER BY id");
		var accountQuery = jdbcClient.sql(query.toString());
		if (filter != null) {
			accountQuery.param("username", LikePatterns.escape(filter));
		}
		if (role != null) {
			accountQuery.param("role", role.name());
		}
		if (active != null) {
			accountQuery.param("active", active);
		}
		List<AccountResponse> accounts = accountQuery
				.query((resultSet, rowNumber) -> new AccountResponse(
						resultSet.getLong("id"),
						resultSet.getString("username"),
						resultSet.getString("first_name"),
						resultSet.getString("last_name"),
						Set.of(),
						resultSet.getBoolean("active"),
						List.of(),
						null))
				.list();
		if (accounts.isEmpty()) {
			return accounts;
		}

		List<Long> accountIds = accounts.stream().map(AccountResponse::id).toList();
		Map<Long, Set<UserRole>> roles = new HashMap<>();
		jdbcClient.sql("SELECT user_id, role FROM user_roles WHERE user_id IN (:accountIds)")
				.param("accountIds", accountIds)
				.query((resultSet, rowNumber) -> Map.entry(
						resultSet.getLong("user_id"), UserRole.valueOf(resultSet.getString("role"))))
				.list()
				.forEach(entry -> roles.computeIfAbsent(entry.getKey(), ignored -> EnumSet.noneOf(UserRole.class))
						.add(entry.getValue()));

		Map<Long, List<AccountResponse.TrainingGroupAssignment>> groups = new HashMap<>();
		jdbcClient.sql("""
						SELECT utg.user_id, tg.id, tg.name, tg.main_trainer_id = utg.user_id AS main_trainer
						FROM user_training_group utg
						JOIN training_groups tg ON tg.id = utg.training_group_id
						WHERE utg.user_id IN (:accountIds)
						ORDER BY tg.id
						""")
				.param("accountIds", accountIds)
				.query((resultSet, rowNumber) -> Map.entry(
						resultSet.getLong("user_id"),
						new AccountResponse.TrainingGroupAssignment(
								resultSet.getLong("id"),
								resultSet.getString("name"),
								resultSet.getBoolean("main_trainer"))))
				.list()
				.forEach(entry -> groups.computeIfAbsent(entry.getKey(), ignored -> new ArrayList<>())
						.add(entry.getValue()));

		Map<Long, AccountResponse.AthleteAssignment> athletes = new HashMap<>();
		jdbcClient.sql("""
						SELECT uaa.user_id, a.id, a.first_name, a.last_name, a.birth_year,
							a.training_group_id, tg.name AS training_group_name
						FROM user_athlete_access uaa
						JOIN athletes a ON a.id = uaa.athlete_id
						LEFT JOIN training_groups tg ON tg.id = a.training_group_id
						WHERE uaa.user_id IN (:accountIds)
						ORDER BY a.id
						""")
				.param("accountIds", accountIds)
				.query((resultSet, rowNumber) -> Map.entry(
						resultSet.getLong("user_id"),
						new AccountResponse.AthleteAssignment(
								resultSet.getLong("id"),
								resultSet.getString("first_name"),
								resultSet.getString("last_name"),
								resultSet.getInt("birth_year"),
								(resultSet.getObject("training_group_id", Long.class)),
								resultSet.getString("training_group_name"))))
				.list()
				.forEach(entry -> athletes.put(entry.getKey(), entry.getValue()));

		return accounts.stream()
				.map(account -> new AccountResponse(
						account.id(),
						account.username(),
						account.firstName(),
						account.lastName(),
						roles.getOrDefault(account.id(), Set.of()),
						account.active(),
						List.copyOf(groups.getOrDefault(account.id(), List.of())),
						athletes.get(account.id())))
				.toList();
	}

	@Transactional
	public AccountResponse createAccount(CreateAccountRequest request) {
		String username = normalizeUsername(request.username());
		String passwordHash = passwordEncoder.encode(request.password());
		accountMutationLock.acquire();
		if (userRepository.existsByNormalizedUsername(username)) {
			throw new DuplicateUsernameException();
		}
		Assignments assignments = validateAssignments(
				request.roles(), request.trainingGroupIds(), request.athleteId(), null);

		OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
		User user = userRepository.saveAndFlush(new User(
				username, passwordHash, request.firstName().trim(), request.lastName().trim(), request.roles(), now));
		replaceAssignments(user.getId(), assignments);
		ensureActiveAdministrator();
		return listAccountsById(user.getId());
	}

	@Transactional
	public AccountResponse updateAccount(long id, UpdateAccountRequest request) {
		String username = normalizeUsername(request.username());
		accountMutationLock.acquire();
		User user = getAccount(id);
		if (userRepository.existsByNormalizedUsernameAndIdNot(username, id)) {
			throw new DuplicateUsernameException();
		}
		Assignments assignments = validateAssignments(
				request.roles(), request.trainingGroupIds(), request.athleteId(), id);

		if (!user.isActive() && !currentGroupIds(id).containsAll(assignments.groupIds())) {
			throw new InvalidAccountAssignmentException("New trainers must have active accounts");
		}
		trainingGroupService.requireReplacedAsMainTrainer(id, assignments.groupIds());
		user.updateAccount(username, request.firstName().trim(), request.lastName().trim(), request.roles());
		userRepository.flush();
		replaceAssignments(id, assignments);
		ensureActiveAdministrator();
		return listAccountsById(id);
	}

	@Transactional
	public AccountResponse changeStatus(long id, boolean active) {
		accountMutationLock.acquire();
		User user = getAccount(id);
		if (!active) {
			trainingGroupService.requireReplacedAsMainTrainer(id, List.of());
		}
		user.changeStatus(active);
		userRepository.flush();
		ensureActiveAdministrator();
		return listAccountsById(id);
	}

	@Transactional
	public void resetPassword(long id, ResetAccountPasswordRequest request) {
		String passwordHash = passwordEncoder.encode(request.newPassword());
		accountMutationLock.acquire();
		User user = getAccount(id);
		user.changePassword(passwordHash, OffsetDateTime.now(ZoneOffset.UTC));
		userRepository.flush();
		ensureActiveAdministrator();
	}

	private AccountResponse listAccountsById(long id) {
		return listAccounts(null, null, null).stream()
				.filter(account -> account.id() == id)
				.findFirst()
				.orElseThrow(() -> new AccountNotFoundException(id));
	}

	@Transactional(readOnly = true)
	public User getAccountEntity(long id) {
		return getAccount(id);
	}

	private User getAccount(long id) {
		return userRepository.findById(id).orElseThrow(() -> new AccountNotFoundException(id));
	}

	private Assignments validateAssignments(
			Set<UserRole> roles,
			List<Long> requestedGroupIds,
			Long athleteId,
			Long currentUserId) {
		List<Long> groupIds = requestedGroupIds == null ? List.of() : List.copyOf(requestedGroupIds);
		if (new HashSet<>(groupIds).size() != groupIds.size()) {
			throw new InvalidAccountAssignmentException("Training group IDs must be unique");
		}
		if (!groupIds.isEmpty() && !roles.contains(UserRole.COACH)) {
			throw new InvalidAccountAssignmentException("Only COACH accounts can have training groups");
		}
		if ((athleteId != null) != roles.contains(UserRole.ATHLETE)) {
			throw new InvalidAccountAssignmentException(
					"An athlete assignment is required for ATHLETE accounts and not allowed for other accounts");
		}

		Set<Long> foundIds = trainingGroupService.findAccessibleGroups().stream()
				.map(group -> group.id())
				.collect(java.util.stream.Collectors.toSet());
		if (!foundIds.containsAll(groupIds)) {
			throw new TrainingGroupNotFoundException(groupIds.stream()
					.filter(groupId -> !foundIds.contains(groupId))
					.findFirst()
					.orElseThrow());
		}
		if (athleteId != null) {
			athleteService.getAthlete(athleteId);
			StringBuilder athleteAssignmentQuery = new StringBuilder("""
					SELECT EXISTS (
						SELECT 1
						FROM user_athlete_access
						WHERE athlete_id = :athleteId
					""");
			if (currentUserId != null) {
				athleteAssignmentQuery.append(" AND user_id <> :currentUserId");
			}
			athleteAssignmentQuery.append(")");
			var athleteAssignmentCheck = jdbcClient.sql(athleteAssignmentQuery.toString())
					.param("athleteId", athleteId);
			if (currentUserId != null) {
				athleteAssignmentCheck.param("currentUserId", currentUserId);
			}
			boolean alreadyAssigned = athleteAssignmentCheck
					.query(Boolean.class)
					.single();
			if (alreadyAssigned) {
				throw new DuplicateAthleteAccountException();
			}
		}
		return new Assignments(groupIds, athleteId);
	}

	private List<Long> currentGroupIds(long userId) {
		return jdbcClient.sql("SELECT training_group_id FROM user_training_group WHERE user_id = :userId")
				.param("userId", userId)
				.query(Long.class)
				.list();
	}

	private void replaceAssignments(long userId, Assignments assignments) {
		jdbcTemplate.update("DELETE FROM user_training_group WHERE user_id = ?", userId);
		jdbcTemplate.update("DELETE FROM user_athlete_access WHERE user_id = ?", userId);
		for (Long groupId : assignments.groupIds()) {
			jdbcTemplate.update(
					"INSERT INTO user_training_group (user_id, training_group_id) VALUES (?, ?)",
					userId, groupId);
		}
		if (assignments.athleteId() != null) {
			jdbcTemplate.update(
					"INSERT INTO user_athlete_access (user_id, athlete_id) VALUES (?, ?)",
					userId, assignments.athleteId());
		}
	}

	private void ensureActiveAdministrator() {
		Long activeAdministrators = jdbcTemplate.queryForObject(
				"""
						SELECT COUNT(*)
						FROM users u
						JOIN user_roles r ON r.user_id = u.id
						WHERE r.role = 'ADMIN' AND u.active
						""",
				Long.class);
		if (activeAdministrators == null || activeAdministrators == 0) {
			throw new LastActiveAdministratorException();
		}
	}

	private String normalizeUsername(String username) {
		return username.trim();
	}

	private record Assignments(List<Long> groupIds, Long athleteId) {
	}
}

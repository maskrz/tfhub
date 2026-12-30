package pl.tfhub.api.common.authorization;

import java.util.ArrayList;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import pl.tfhub.api.athlete.exception.AthleteNotFoundException;
import pl.tfhub.api.athlete.exception.InvalidAthleteGroupException;
import pl.tfhub.api.result.exception.ResultNotFoundException;
import pl.tfhub.api.traininggroup.exception.TrainingGroupNotFoundException;
import pl.tfhub.api.user.enums.UserRole;
import pl.tfhub.api.user.service.AuthenticatedUser;

@Service
public class AccessScopeService {

	private final JdbcClient jdbcClient;

	public AccessScopeService(JdbcClient jdbcClient) {
		this.jdbcClient = jdbcClient;
	}

	public AuthenticatedUser currentUser() {
		Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
		if (authentication == null || !(authentication.getPrincipal() instanceof AuthenticatedUser user)) {
			throw new AccessDeniedException("An authenticated application user is required");
		}
		return user;
	}

	public boolean isAdmin() {
		return currentUser().hasRole(UserRole.ADMIN);
	}

	public void requireAdmin() {
		if (!isAdmin()) {
			throw new AccessDeniedException("Administrator access is required");
		}
	}

	/** Guards viewing sports data and managing athlete records. */
	public void requireCoachOrAdmin() {
		if (!currentUser().isStaff()) {
			throw new AccessDeniedException("Coach or administrator access is required");
		}
	}

	/** Guards changes to sports data, which administrators may only view. */
	public void requireCoach() {
		if (!currentUser().hasRole(UserRole.COACH)) {
			throw new AccessDeniedException("Coach access is required");
		}
	}

	/** Groups the current user trains; empty for users without the coach role. */
	public List<Long> assignedGroupIds() {
		AuthenticatedUser user = currentUser();
		if (!user.hasRole(UserRole.COACH)) {
			return List.of();
		}
		return jdbcClient.sql("""
						SELECT training_group_id
						FROM user_training_group
						WHERE user_id = :userId
						ORDER BY training_group_id
						""")
				.param("userId", user.id())
				.query(Long.class)
				.list();
	}

	public List<Long> effectiveGroupIds(List<Long> requestedGroupIds) {
		AuthenticatedUser user = currentUser();
		if (user.hasRole(UserRole.ADMIN)) {
			if (requestedGroupIds == null || requestedGroupIds.isEmpty()) {
				return null;
			}
			return requestedGroupIds;
		}
		if (!user.hasRole(UserRole.COACH)) {
			return List.of(-1L);
		}

		List<Long> assigned = assignedGroupIds();
		if (requestedGroupIds == null || requestedGroupIds.isEmpty()) {
			return querySafeIds(assigned);
		}
		if (requestedGroupIds.stream().anyMatch(id -> !assigned.contains(id))) {
			throw new AccessDeniedException("Requested group is outside the authenticated user's scope");
		}
		return querySafeIds(requestedGroupIds);
	}

	public boolean canAccessAthlete(long athleteId) {
		AuthenticatedUser user = currentUser();
		if (user.hasRole(UserRole.ADMIN)) {
			return jdbcClient.sql("SELECT EXISTS (SELECT 1 FROM athletes WHERE id = :athleteId)")
					.param("athleteId", athleteId).query(Boolean.class).single();
		}
		return trainsAthlete(athleteId) || isOwnAthlete(user, athleteId);
	}

	/** Whether the current user is a coach of the athlete's training group. */
	public boolean trainsAthlete(long athleteId) {
		AuthenticatedUser user = currentUser();
		return user.hasRole(UserRole.COACH) && jdbcClient.sql("""
						SELECT EXISTS (
							SELECT 1
							FROM athletes a
							JOIN user_training_group ug ON ug.training_group_id = a.training_group_id
							WHERE a.id = :athleteId AND ug.user_id = :userId
						)
						""")
				.param("athleteId", athleteId)
				.param("userId", user.id())
				.query(Boolean.class)
				.single();
	}

	private boolean isOwnAthlete(AuthenticatedUser user, long athleteId) {
		return user.hasRole(UserRole.ATHLETE) && jdbcClient.sql("""
						SELECT COUNT(*) = 1 AND COALESCE(BOOL_OR(athlete_id = :athleteId), FALSE)
						FROM user_athlete_access
						WHERE user_id = :userId
						""")
				.param("athleteId", athleteId)
				.param("userId", user.id())
				.query(Boolean.class)
				.single();
	}

	public void requireAthleteAccess(long athleteId) {
		if (!canAccessAthlete(athleteId)) {
			throw new AthleteNotFoundException(athleteId);
		}
	}

	public long currentAthleteId() {
		AuthenticatedUser user = currentUser();
		if (!user.hasRole(UserRole.ATHLETE)) {
			throw new AccessDeniedException("Athlete account access is required");
		}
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
			throw new AccessDeniedException("Athlete account must be linked to exactly one athlete");
		}
		return athleteIds.getFirst();
	}

	/** Allows changing an athlete's training data: only coaches of the athlete's group. */
	public void requireAthleteWriteAccess(long athleteId) {
		requireCoach();
		if (!trainsAthlete(athleteId)) {
			requireAthleteAccess(athleteId);
			throw new AccessDeniedException("Only the athlete's coaches can change this data");
		}
	}

	/** Allows changing the athlete record itself: administrators and coaches of the athlete's group. */
	public void requireAthleteManagement(long athleteId) {
		requireCoachOrAdmin();
		if (isAdmin()) {
			requireAthleteAccess(athleteId);
		} else {
			requireAthleteWriteAccess(athleteId);
		}
	}

	/** Allows changing a group's training data: only the group's coaches. */
	public void requireGroupAssignment(long groupId) {
		if (assignedGroupIds().contains(groupId)) {
			return;
		}
		if (isAdmin()) {
			requireExistingGroup(groupId);
		}
		throw new AccessDeniedException("Training group is outside the authenticated coach's assignments");
	}

	/** Allows managing a group's athletes: administrators and the group's coaches. */
	public void requireGroupManagement(long groupId) {
		if (isAdmin()) {
			requireExistingGroup(groupId);
		} else {
			requireGroupAssignment(groupId);
		}
	}

	private void requireExistingGroup(long groupId) {
		boolean exists = jdbcClient.sql("SELECT EXISTS (SELECT 1 FROM training_groups WHERE id = :groupId)")
				.param("groupId", groupId).query(Boolean.class).single();
		if (!exists) {
			throw new TrainingGroupNotFoundException(groupId);
		}
	}

	public void requireGroupWhenMissing(boolean groupPresent) {
		if (!groupPresent && !isAdmin()) {
			throw new InvalidAthleteGroupException();
		}
	}

	public void requireResultReadAccess(long resultId, long athleteId) {
		if (!canAccessAthlete(athleteId)) {
			throw new ResultNotFoundException(resultId);
		}
	}

	public List<Long> querySafeIds(List<Long> ids) {
		return ids.isEmpty() ? List.of(-1L) : new ArrayList<>(ids);
	}
}

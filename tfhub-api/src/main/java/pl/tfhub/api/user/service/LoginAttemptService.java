package pl.tfhub.api.user.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import org.springframework.stereotype.Service;

/**
 * Limits failed logins in memory. The low limit applies to one account from one address, so mistakes
 * on one account do not block other people behind the same address. The higher limit covers the whole
 * address and stops one client from trying many accounts.
 */
@Service
public class LoginAttemptService {

	static final int MAX_FAILURES_PER_ACCOUNT = 5;
	static final int MAX_FAILURES_PER_ADDRESS = 20;
	private static final Duration WINDOW = Duration.ofMinutes(15);
	private static final Duration COOLDOWN = Duration.ofMinutes(15);

	private final ConcurrentMap<Key, Attempts> attemptsByKey = new ConcurrentHashMap<>();
	private final Clock clock;

	public LoginAttemptService() {
		this(Clock.systemUTC());
	}

	LoginAttemptService(Clock clock) {
		this.clock = clock;
	}

	public boolean isBlocked(String address, String username) {
		Instant now = clock.instant();
		return isBlocked(Key.account(address, username), now) || isBlocked(Key.address(address), now);
	}

	public void recordFailure(String address, String username) {
		Instant now = clock.instant();
		attemptsByKey.values().removeIf(attempts -> attempts.isExpired(now));
		recordFailure(Key.account(address, username), MAX_FAILURES_PER_ACCOUNT, now);
		recordFailure(Key.address(address), MAX_FAILURES_PER_ADDRESS, now);
	}

	/** Keeps the address counter, so that one valid account cannot be used to reset it. */
	public void recordSuccess(String address, String username) {
		attemptsByKey.remove(Key.account(address, username));
	}

	int trackedEntries() {
		return attemptsByKey.size();
	}

	private boolean isBlocked(Key key, Instant now) {
		Attempts attempts = attemptsByKey.get(key);
		return attempts != null && attempts.blockedUntil() != null && now.isBefore(attempts.blockedUntil());
	}

	private void recordFailure(Key key, int limit, Instant now) {
		attemptsByKey.compute(key, (ignored, previous) -> {
			Attempts current = previous == null || previous.isExpired(now)
					? new Attempts(now, 0, null)
					: previous;
			int failures = current.failures() + 1;
			return new Attempts(current.windowStarted(), failures,
					failures >= limit ? now.plus(COOLDOWN) : null);
		});
	}

	private record Key(String address, String username) {

		static Key account(String address, String username) {
			return new Key(address, username.trim().toLowerCase(Locale.ROOT));
		}

		static Key address(String address) {
			return new Key(address, null);
		}
	}

	private record Attempts(Instant windowStarted, int failures, Instant blockedUntil) {

		boolean isExpired(Instant now) {
			return blockedUntil != null
					? !now.isBefore(blockedUntil)
					: now.isAfter(windowStarted.plus(WINDOW));
		}
	}
}

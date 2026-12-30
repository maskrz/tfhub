package pl.tfhub.api.user.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class LoginAttemptServiceTests {

	private static final String ADDRESS = "192.0.2.1";

	private final Clock clock = mock(Clock.class);
	private final LoginAttemptService service = new LoginAttemptService(clock);
	private Instant now = Instant.parse("2026-01-01T10:00:00Z");

	@BeforeEach
	void startClock() {
		when(clock.instant()).thenAnswer(invocation -> now);
	}

	@Test
	void blocksOnlyTheAccountAndAddressWithFiveFailures() {
		fail(ADDRESS, "coach", 4);
		assertFalse(service.isBlocked(ADDRESS, "coach"));

		fail(ADDRESS, " COACH ", 1);

		assertTrue(service.isBlocked(ADDRESS, "coach"));
		assertFalse(service.isBlocked(ADDRESS, "other"));
		assertFalse(service.isBlocked("192.0.2.2", "coach"));
	}

	@Test
	void blocksTheWholeAddressAfterTwentyFailuresEvenWithSuccessfulLoginsInBetween() {
		for (int account = 0; account < 19; account++) {
			service.recordFailure(ADDRESS, "account-" + account);
			service.recordSuccess(ADDRESS, "own-account");
		}
		assertFalse(service.isBlocked(ADDRESS, "own-account"));

		service.recordFailure(ADDRESS, "account-19");

		assertTrue(service.isBlocked(ADDRESS, "own-account"));
		assertFalse(service.isBlocked("192.0.2.2", "own-account"));
	}

	@Test
	void successClearsTheFailuresOfThatAccount() {
		fail(ADDRESS, "coach", 4);
		service.recordSuccess(ADDRESS, "coach");
		fail(ADDRESS, "coach", 4);

		assertFalse(service.isBlocked(ADDRESS, "coach"));
	}

	@Test
	void endsTheBlockAfterFifteenMinutesAndStartsCountingAgain() {
		fail(ADDRESS, "coach", 5);
		advance(Duration.ofMinutes(14));
		assertTrue(service.isBlocked(ADDRESS, "coach"));

		advance(Duration.ofMinutes(1));
		assertFalse(service.isBlocked(ADDRESS, "coach"));
		fail(ADDRESS, "coach", 4);
		assertFalse(service.isBlocked(ADDRESS, "coach"));
	}

	@Test
	void removesExpiredEntries() {
		fail(ADDRESS, "first", 1);
		fail(ADDRESS, "second", 5);
		assertEquals(3, service.trackedEntries());

		advance(Duration.ofMinutes(16));
		fail("192.0.2.2", "third", 1);

		assertEquals(2, service.trackedEntries());
	}

	private void fail(String address, String username, int times) {
		for (int attempt = 0; attempt < times; attempt++) {
			service.recordFailure(address, username);
		}
	}

	private void advance(Duration duration) {
		now = now.plus(duration);
	}
}

package pl.tfhub.api.user.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Serializes changes to accounts and trainer assignments until the current transaction ends. */
@Component
public class AccountMutationLock {

	private static final long LOCK_ID = 402_001_001L;

	private final JdbcTemplate jdbcTemplate;

	public AccountMutationLock(JdbcTemplate jdbcTemplate) {
		this.jdbcTemplate = jdbcTemplate;
	}

	public void acquire() {
		jdbcTemplate.execute("SELECT pg_advisory_xact_lock(" + LOCK_ID + ")");
	}
}

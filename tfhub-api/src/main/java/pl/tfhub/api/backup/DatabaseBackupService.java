package pl.tfhub.api.backup;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
public class DatabaseBackupService {
	private static final Logger LOG = LoggerFactory.getLogger(DatabaseBackupService.class);
	private static final long LOCK_KEY = 6072616946282573396L;
	private static final DateTimeFormatter FILE_TIME =
			DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmssSSS'Z'").withZone(ZoneOffset.UTC);
	private final DataSource dataSource;
	private final JdbcTemplate jdbc;
	private final DatabaseBackupStorage storage;
	private final BackupProperties properties;
	private final PostgresDatabaseDump postgresDump;
	private final boolean scheduledEnabled;
	private final AtomicBoolean starting = new AtomicBoolean();
	private final ExecutorService executor = Executors.newSingleThreadExecutor();

	public DatabaseBackupService(DataSource dataSource, JdbcTemplate jdbc, DatabaseBackupStorage storage,
			BackupProperties properties, PostgresDatabaseDump postgresDump,
			@Value("${database-backup.scheduled-enabled:false}") boolean scheduledEnabled) {
		this.dataSource = dataSource;
		this.jdbc = jdbc;
		this.storage = storage;
		this.properties = properties;
		this.postgresDump = postgresDump;
		this.scheduledEnabled = scheduledEnabled;
	}

	public void start() {
		if (!starting.compareAndSet(false, true)) throw new BackupAlreadyRunningException();
		Connection lock = null;
		boolean submitted = false;
		try {
			lock = acquireDatabaseLock();
			if (lock == null) throw new BackupAlreadyRunningException();
			markInterruptedJobs();
			Instant now = Instant.now();
			String name = "tfhub-db-" + FILE_TIME.format(now) + "-"
					+ UUID.randomUUID().toString().replace("-", "") + ".dump";
			Long id = jdbc.queryForObject("""
					INSERT INTO database_backup_jobs (file_name, status, started_at)
					VALUES (?, 'RUNNING', CURRENT_TIMESTAMP) RETURNING id
					""", Long.class, name);
			Connection acquired = lock;
			executor.execute(() -> runJob(id, name, acquired));
			submitted = true;
			lock = null;
		} catch (SQLException exception) {
			throw new BackupStorageException("Unable to start database backup", exception);
		} finally {
			if (lock != null) releaseDatabaseLock(lock);
			if (!submitted) starting.set(false);
		}
	}

	@Scheduled(cron = "${database-backup.schedule:0 0 3 * * *}")
	public void scheduledBackup() {
		if (!scheduledEnabled) return;
		try {
			start();
		} catch (BackupAlreadyRunningException exception) {
			LOG.warn("Scheduled database backup skipped: another backup is running");
		} catch (RuntimeException exception) {
			LOG.error("Scheduled database backup could not start", exception);
		}
	}

	public DatabaseBackupStatus status() {
		recoverInterruptedJob();
		List<Job> jobs = jdbc.query("""
				SELECT id, file_name, status, started_at, finished_at, file_size, error_message, stored, stored_count
				FROM database_backup_jobs ORDER BY id DESC
				""", (rs, row) -> new Job(rs.getLong("id"), rs.getString("file_name"), rs.getString("status"),
				rs.getTimestamp("started_at").toInstant(),
				rs.getTimestamp("finished_at") == null ? null : rs.getTimestamp("finished_at").toInstant(),
				(Long) rs.getObject("file_size"), rs.getString("error_message"), rs.getBoolean("stored"),
				(Integer) rs.getObject("stored_count")));
		Job latest = jobs.isEmpty() ? null : jobs.getFirst();
		Job lastSuccess = jobs.stream().filter(job -> job.status().equals("SUCCESS")).findFirst().orElse(null);
		// Only the newest finished job counts: a later success makes an earlier error irrelevant.
		Job lastFinished = jobs.stream().filter(job -> !job.status().equals("RUNNING")).findFirst().orElse(null);
		return new DatabaseBackupStatus(latest == null ? "NEVER" : latest.status(),
				lastSuccess == null ? null : lastSuccess.finishedAt(),
				lastSuccess == null ? null : lastSuccess.fileSize(),
				lastFinished == null ? null : lastFinished.errorMessage(),
				lastSuccess != null && lastSuccess.storedCount() != null ? lastSuccess.storedCount()
						: jobs.stream().filter(Job::stored).count());
	}

	private void runJob(long id, String name, Connection lock) {
		Path dump = null;
		try {
			dump = Files.createTempFile(properties.getTemporaryDirectory(), "tfhub-db-", ".dump");
			postgresDump.create(dump);
			long size = Files.size(dump);
			if (size == 0) throw new BackupStorageException("Database backup was empty");
			postgresDump.verify(dump);
			storage.uploadAndVerify(dump, name, size);
			applyRetention(id, name, size);
			jdbc.update("""
					UPDATE database_backup_jobs SET status='SUCCESS', finished_at=CURRENT_TIMESTAMP,
					file_size=?, stored=TRUE WHERE id=?
					""", size, id);
		} catch (Exception exception) {
			if (exception instanceof InterruptedException) Thread.currentThread().interrupt();
			LOG.error("Database backup failed: job={}", id, exception);
			jdbc.update("""
					UPDATE database_backup_jobs SET status='FAILED', finished_at=CURRENT_TIMESTAMP,
					error_message='Nie udało się wykonać kopii bazy danych.' WHERE id=? AND status='RUNNING'
					""", id);
		} finally {
			if (dump != null) {
				try {
					Files.deleteIfExists(dump);
				} catch (IOException exception) {
					LOG.error("Could not remove temporary database backup", exception);
				}
			}
			releaseDatabaseLock(lock);
			starting.set(false);
		}
	}

	private void applyRetention(long jobId, String name, long size) {
		try {
			List<DatabaseBackupStorage.RemoteBackup> verified = storage.list().stream()
					.sorted(java.util.Comparator.comparing(DatabaseBackupStorage.RemoteBackup::fileName).reversed())
					.toList();
			if (verified.stream().noneMatch(backup -> backup.fileName().equals(name) && backup.size() == size)) {
				throw new BackupStorageException("New verified database backup was not listed");
			}
			Set<String> kept = DatabaseBackupRetention.namesToKeep(
					verified.stream().map(DatabaseBackupStorage.RemoteBackup::fileName).toList());
			List<DatabaseBackupStorage.RemoteBackup> older = verified.stream()
					.filter(backup -> !backup.fileName().equals(name) && !kept.contains(backup.fileName())).toList();
			for (var backup : older) {
				storage.delete(backup.fileName());
				jdbc.update("UPDATE database_backup_jobs SET stored=FALSE WHERE file_name=?", backup.fileName());
			}
			jdbc.update("UPDATE database_backup_jobs SET stored_count=? WHERE id=?", verified.size() - older.size(), jobId);
		} catch (RuntimeException exception) {
			LOG.error("Database backup retention could not be completed", exception);
			jdbc.update("""
					UPDATE database_backup_jobs SET error_message='Kopia została zapisana, ale nie udało się sprawdzić lub uporządkować starszych kopii.'
					WHERE id=?
					""", jobId);
		}
	}

	private boolean hasRunningJob() {
		Integer count = jdbc.queryForObject("SELECT count(*) FROM database_backup_jobs WHERE status='RUNNING'",
				Integer.class);
		return count != null && count > 0;
	}

	private void recoverInterruptedJob() {
		if (!hasRunningJob() || starting.get()) return;
		try {
			Connection lock = acquireDatabaseLock();
			if (lock != null) {
				try { markInterruptedJobs(); } finally { releaseDatabaseLock(lock); }
			}
		} catch (SQLException exception) {
			throw new BackupStorageException("Unable to inspect database backup state", exception);
		}
	}

	private void markInterruptedJobs() {
		jdbc.update("""
				UPDATE database_backup_jobs SET status='FAILED', finished_at=CURRENT_TIMESTAMP,
				error_message='Kopia została przerwana. Uruchom ją ponownie.' WHERE status='RUNNING'
				""");
	}

	private Connection acquireDatabaseLock() throws SQLException {
		Connection connection = dataSource.getConnection();
		try (var statement = connection.prepareStatement("SELECT pg_try_advisory_lock(?)")) {
			statement.setLong(1, LOCK_KEY);
			try (var result = statement.executeQuery()) {
				if (result.next() && result.getBoolean(1)) return connection;
			}
		} catch (SQLException exception) {
			connection.close();
			throw exception;
		}
		connection.close();
		return null;
	}

	private void releaseDatabaseLock(Connection connection) {
		try (var statement = connection.prepareStatement("SELECT pg_advisory_unlock(?)")) {
			statement.setLong(1, LOCK_KEY);
			try (var result = statement.executeQuery()) {
				if (!result.next() || !result.getBoolean(1)) throw new SQLException("Backup lock was not held");
			}
		} catch (SQLException exception) {
			LOG.error("Could not release database backup lock", exception);
			try {
				connection.abort(Runnable::run);
			} catch (SQLException abortFailure) {
				LOG.error("Could not discard database backup connection", abortFailure);
			}
		} finally {
			try {
				connection.close();
			} catch (SQLException exception) {
				LOG.error("Could not close database backup connection", exception);
			}
		}
	}

	@PreDestroy
	public void stop() {
		executor.shutdown();
	}

	public record DatabaseBackupStatus(String status, Instant lastSuccessfulAt, Long fileSize,
			String lastError, long storedCount) {}
	private record Job(long id, String fileName, String status, Instant startedAt, Instant finishedAt,
			Long fileSize, String errorMessage, boolean stored, Integer storedCount) {}
}

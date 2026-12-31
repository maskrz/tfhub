package pl.tfhub.api.backup;

import java.nio.file.Files;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SpringBootTest
@Testcontainers
class DatabaseBackupServiceTests {
	@Container
	private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:17-alpine");

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
		registry.add("spring.datasource.username", POSTGRES::getUsername);
		registry.add("spring.datasource.password", POSTGRES::getPassword);
	}

	@Autowired DatabaseBackupService service;
	@Autowired JdbcTemplate jdbc;
	@MockitoBean PostgresDatabaseDump dump;
	@MockitoBean DatabaseBackupStorage storage;

	@BeforeEach
	void setup() throws Exception {
		jdbc.execute("DELETE FROM database_backup_jobs");
		doAnswer(call -> { Files.writeString(call.getArgument(0), "test archive"); return null; })
				.when(dump).create(any());
		when(storage.list()).thenReturn(List.of());
	}

	/** A job releases its lock only after it saved its status, so the next test could still find it running. */
	@AfterEach
	void waitUntilTheJobReleasedItsLock() throws Exception {
		ExecutorService jobs = (ExecutorService) ReflectionTestUtils.getField(service, "executor");
		jobs.submit(() -> { }).get(20, TimeUnit.SECONDS);
	}

	@Test
	void successfulBackupIsRecordedAfterUploadAndValidation() throws Exception {
		service.start();
		await("SUCCESS");
		verify(dump).verify(any());
		verify(storage).uploadAndVerify(any(), anyString(), eq(12L));
		assertEquals(1, service.status().storedCount());
		assertNotNull(service.status().lastSuccessfulAt());
	}

	@Test
	void verificationFailureIsRecordedWithoutPruning() throws Exception {
		doThrow(new BackupStorageException("verification failed")).when(dump).verify(any());
		service.start();
		await("FAILED");
		verify(storage, never()).uploadAndVerify(any(), anyString(), anyLong());
		verify(storage, never()).delete(anyString());
		assertNotNull(service.status().lastError());
	}

	@Test
	void uploadFailureIsRecordedWithoutPruning() {
		doThrow(new BackupStorageException("upload failed")).when(storage).uploadAndVerify(any(), anyString(), anyLong());
		service.start();
		await("FAILED");
		verify(storage, never()).delete(anyString());
	}

	@Test
	void retentionDoesNotDeleteAnythingWhenNewBackupIsMissingFromListing() throws Exception {
		when(storage.list()).thenReturn(List.of());
		service.start();
		await("SUCCESS");
		Instant deadline = Instant.now().plusSeconds(10);
		while (Instant.now().isBefore(deadline) && service.status().lastError() == null) Thread.sleep(50);
		verify(storage, never()).delete(anyString());
		assertNotNull(service.status().lastError());
	}

	@Test
	void removesOnlyExpiredVerifiedBackupsAfterSuccessfulUpload() throws Exception {
		List<DatabaseBackupStorage.RemoteBackup> remote = new ArrayList<>();
		for (int i = 0; i < 31; i++) {
			String name = "tfhub-db-202601" + String.format("%02d", i + 1) + "T000000000Z-" + String.format("%032x", i) + ".dump";
			jdbc.update("""
					INSERT INTO database_backup_jobs
					(file_name, status, started_at, finished_at, file_size, stored)
					VALUES (?, 'SUCCESS', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 12, TRUE)
					""", name);
			remote.add(new DatabaseBackupStorage.RemoteBackup(name, 12));
		}
		doAnswer(call -> {
			remote.add(new DatabaseBackupStorage.RemoteBackup(call.getArgument(1), call.getArgument(2)));
			return null;
		}).when(storage).uploadAndVerify(any(), anyString(), anyLong());
		when(storage.list()).thenReturn(remote);
		service.start();
		await("SUCCESS");
		var deadline = Instant.now().plusSeconds(10);
		while (Instant.now().isBefore(deadline) && service.status().storedCount() != 30) Thread.sleep(50);
		verify(storage).delete(remote.getFirst().fileName());
		verify(storage, never()).delete(remote.get(2).fileName());
		assertEquals(30, service.status().storedCount());
	}

	@Test
	void anEarlierErrorIsHiddenAfterALaterSuccess() {
		jdbc.update("""
				INSERT INTO database_backup_jobs (file_name, status, started_at, finished_at, error_message) VALUES
				('failed.dump', 'FAILED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'Błąd')
				""");
		assertEquals("Błąd", service.status().lastError());
		jdbc.update("""
				INSERT INTO database_backup_jobs (file_name, status, started_at, finished_at, file_size, stored) VALUES
				('later.dump', 'SUCCESS', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 12, TRUE)
				""");
		assertNull(service.status().lastError());
	}

	@Test
	void preventsConcurrentBackups() throws Exception {
		CountDownLatch entered = new CountDownLatch(1);
		CountDownLatch release = new CountDownLatch(1);
		doAnswer(call -> {
			entered.countDown();
			assertTrue(release.await(10, TimeUnit.SECONDS));
			Files.writeString(call.getArgument(0), "test archive");
			return null;
		}).when(dump).create(any());
		try {
			service.start();
			assertTrue(entered.await(10, TimeUnit.SECONDS));
			assertThrows(BackupAlreadyRunningException.class, service::start);
		} finally {
			release.countDown();
		}
		await("SUCCESS");
	}

	@Test
	void interruptedJobIsReportedAsFailed() {
		jdbc.update("""
				INSERT INTO database_backup_jobs (file_name, status, started_at)
				VALUES ('interrupted.dump', 'RUNNING', CURRENT_TIMESTAMP)
				""");
		assertEquals("FAILED", service.status().status());
	}

	private void await(String expected) {
		Instant deadline = Instant.now().plus(Duration.ofSeconds(15));
		while (Instant.now().isBefore(deadline)) {
			if (expected.equals(service.status().status())) return;
			try { Thread.sleep(50); } catch (InterruptedException exception) {
				Thread.currentThread().interrupt();
				fail(exception);
			}
		}
		fail("Database backup did not reach " + expected);
	}
}

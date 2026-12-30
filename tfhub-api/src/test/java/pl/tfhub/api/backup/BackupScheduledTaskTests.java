package pl.tfhub.api.backup;

import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

class BackupScheduledTaskTests {

	@Test
	void doesNothingWhenTheScheduleIsSwitchedOff() {
		BackupService service = mock(BackupService.class);

		new BackupScheduledTask(service, false).runWeeklyBackup();

		verifyNoInteractions(service);
	}

	@Test
	void delegatesScheduledExecutionToTheSharedBackupService() throws Exception {
		BackupService service = mock(BackupService.class);
		BackupScheduledTask task = new BackupScheduledTask(service, true);

		task.runWeeklyBackup();

		verify(service).execute(BackupExecutionSource.SCHEDULED);
		Scheduled scheduled = BackupScheduledTask.class
				.getMethod("runWeeklyBackup")
				.getAnnotation(Scheduled.class);
		org.junit.jupiter.api.Assertions.assertEquals("Europe/Warsaw", scheduled.zone());
		org.junit.jupiter.api.Assertions.assertTrue(scheduled.cron().contains("0 0 4 * * SUN"));
	}
}

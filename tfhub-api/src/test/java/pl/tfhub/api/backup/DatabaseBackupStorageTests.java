package pl.tfhub.api.backup;

import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DatabaseBackupStorageTests {
	@Test
	void rejectsAWrongRemoteSizeAndRemovesTheUpload() {
		RcloneBackupStorage rclone = mock(RcloneBackupStorage.class);
		when(rclone.remotePath("database-backups")).thenReturn("tfhub-crypt:database-backups");
		when(rclone.run(eq("lsjson"), eq("--stat"), anyString())).thenReturn("{\"Size\":42}");
		DatabaseBackupStorage storage = new DatabaseBackupStorage(rclone, new ObjectMapper(), new BackupProperties());
		String name = "tfhub-db-20260101T000000000Z-00000000000000000000000000000000.dump";
		assertThrows(BackupStorageException.class, () -> storage.uploadAndVerify(Path.of("x"), name, 41));
		verify(rclone).run("deletefile", "tfhub-crypt:database-backups/" + name);
		verify(rclone).run("deletefile", "tfhub-crypt:database-backups/" + name + ".verified");
	}

	@Test
	void listsOnlyFilesWithMatchingVerifiedMarkers() {
		RcloneBackupStorage rclone = mock(RcloneBackupStorage.class);
		when(rclone.remotePath("database-backups")).thenReturn("tfhub-crypt:database-backups");
		String name = "tfhub-db-20260101T000000000Z-00000000000000000000000000000000.dump";
		String other = "tfhub-db-20260102T000000000Z-00000000000000000000000000000001.dump";
		when(rclone.run("lsjson", "--files-only", "tfhub-crypt:database-backups")).thenReturn("""
				[{"Name":"%s","Size":42},{"Name":"%s.verified","Size":28},
				 {"Name":"%s","Size":77}]
				""".formatted(name, name, other));
		when(rclone.run("cat", "tfhub-crypt:database-backups/" + name + ".verified"))
				.thenReturn("tfhub-database-backup-v1:42\n");
		DatabaseBackupStorage storage = new DatabaseBackupStorage(rclone, new ObjectMapper(), new BackupProperties());
		assertEquals(List.of(new DatabaseBackupStorage.RemoteBackup(name, 42)), storage.list());
	}

	@Test
	void rejectsPathsAndUnencryptedRemote() {
		RcloneBackupStorage rclone = mock(RcloneBackupStorage.class);
		BackupProperties properties = new BackupProperties();
		DatabaseBackupStorage storage = new DatabaseBackupStorage(rclone, new ObjectMapper(), properties);
		assertThrows(IllegalArgumentException.class, () -> storage.delete("../other.dump"));
		properties.setRcloneRemote("gdrive");
		assertThrows(BackupStorageException.class, storage::list);
		verifyNoInteractions(rclone);
	}
}

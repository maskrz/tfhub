package pl.tfhub.api.backup;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedConstruction;
import org.mockito.Mockito;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

class RcloneBackupStorageTests {

	@TempDir
	Path directory;

	private BackupProperties properties;
	private RcloneBackupStorage storage;

	@BeforeEach
	void setUp() throws Exception {
		Path config = Files.createFile(directory.resolve("rclone.conf"));
		properties = new BackupProperties();
		properties.setRcloneConfig(config.toString());
		storage = new RcloneBackupStorage(properties);
	}

	@Test
	void runsCommandsWithTheConfiguredFileAndReturnsTheirOutput() throws Exception {
		List<List<String>> commands = new ArrayList<>();
		try (MockedConstruction<ProcessBuilder> ignored = processes(commands, "content", 0)) {
			assertEquals("content", storage.run("cat", "tfhub-crypt:file"));
		}
		assertEquals(List.of(List.of("rclone", "--config", properties.getRcloneConfig(), "--log-level", "ERROR",
				"cat", "tfhub-crypt:file")), commands);
	}

	@Test
	void failsWhenRcloneFailsOrItsConfigurationIsMissing() throws Exception {
		try (MockedConstruction<ProcessBuilder> ignored = processes(new ArrayList<>(), "", 1)) {
			assertThrows(BackupStorageException.class, () -> storage.run("cat", "tfhub-crypt:file"));
		}
		properties.setRcloneConfig(directory.resolve("missing.conf").toString());
		assertThrows(BackupStorageException.class, () -> storage.run("cat", "tfhub-crypt:file"));
	}

	@Test
	void buildsPathsInTheRemoteRootOrAConfiguredSubdirectory() {
		for (String path : List.of(".", "")) {
			properties.setRclonePath(path);
			assertEquals("tfhub-crypt:database-backups", storage.remotePath("database-backups"));
		}
		properties.setRclonePath("archive/nested/");
		assertEquals("tfhub-crypt:archive/nested/database-backups", storage.remotePath("database-backups"));
	}

	@Test
	void rejectsPathsThatEscapeTheConfiguredRemote() {
		for (String path : List.of("/absolute", "../other", "archive/../other")) {
			properties.setRclonePath(path);
			assertThrows(BackupStorageException.class, () -> storage.remotePath("database-backups"));
		}
	}

	private MockedConstruction<ProcessBuilder> processes(
			List<List<String>> commands, String output, int exitCode) {
		return Mockito.mockConstruction(ProcessBuilder.class, (builder, context) -> {
			@SuppressWarnings("unchecked")
			List<String> command = List.copyOf((List<String>) context.arguments().getFirst());
			commands.add(command);
			Process process = Mockito.mock(Process.class);
			when(builder.redirectErrorStream(true)).thenReturn(builder);
			when(builder.start()).thenReturn(process);
			when(process.getInputStream()).thenReturn(new ByteArrayInputStream(
					output.getBytes(StandardCharsets.UTF_8)));
			when(process.waitFor(anyLong(), eq(TimeUnit.SECONDS))).thenReturn(true);
			when(process.exitValue()).thenReturn(exitCode);
		});
	}
}

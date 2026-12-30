package pl.tfhub.api.backup;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
public class DatabaseBackupStorage {

	private static final Logger LOG = LoggerFactory.getLogger(DatabaseBackupStorage.class);
	private final RcloneBackupStorage rclone;
	private final ObjectMapper objectMapper;
	private final BackupProperties properties;

	public DatabaseBackupStorage(RcloneBackupStorage rclone, ObjectMapper objectMapper, BackupProperties properties) {
		this.rclone = rclone;
		this.objectMapper = objectMapper;
		this.properties = properties;
	}

	public void uploadAndVerify(Path file, String name, long size) {
		String remote = remoteFile(name);
		try {
			upload(file, remote, size);
		} catch (RuntimeException exception) {
			// Without a confirmation the file would never be listed, so retention could not remove it later.
			deleteQuietly(remote, exception);
			deleteQuietly(remote + ".verified", exception);
			throw exception;
		}
	}

	private void deleteQuietly(String remote, RuntimeException cause) {
		try {
			rclone.run("deletefile", remote);
		} catch (BackupStorageException exception) {
			cause.addSuppressed(exception);
		}
	}

	private void upload(Path file, String remote, long size) {
		rclone.run("copyto", "--immutable", file.toString(), remote);
		JsonNode entry = objectMapper.readTree(rclone.run("lsjson", "--stat", remote));
		if (!entry.has("Size") || entry.get("Size").asLong(-1) != size) {
			throw new BackupStorageException("Uploaded database backup size did not match");
		}
		Path marker = null;
		try {
			marker = Files.createTempFile(file.getParent(), "tfhub-db-marker-", ".txt");
			String content = markerContent(size);
			Files.writeString(marker, content, StandardCharsets.UTF_8);
			rclone.run("copyto", "--immutable", marker.toString(), remote + ".verified");
			if (!content.equals(rclone.run("cat", remote + ".verified"))) {
				throw new BackupStorageException("Database backup confirmation could not be verified");
			}
		} catch (IOException exception) {
			throw new BackupStorageException("Unable to create database backup confirmation", exception);
		} finally {
			if (marker != null) {
				try {
					Files.deleteIfExists(marker);
				} catch (IOException exception) {
					LOG.error("Could not remove temporary database backup confirmation", exception);
				}
			}
		}
	}

	public List<RemoteBackup> list() {
		String directory = directory();
		rclone.run("mkdir", directory);
		JsonNode entries = objectMapper.readTree(rclone.run("lsjson", "--files-only", directory));
		if (!entries.isArray()) {
			throw new BackupStorageException("Invalid database backup listing");
		}
		Map<String, Long> sizes = new HashMap<>();
		for (JsonNode entry : entries) {
			String name = entry.path("Name").asText("");
			long size = entry.path("Size").asLong(-1);
			if (size >= 0) sizes.put(name, size);
		}
		List<RemoteBackup> backups = new ArrayList<>();
		for (var entry : sizes.entrySet()) {
			String name = entry.getKey();
			long size = entry.getValue();
			if (validName(name) && size > 0 && sizes.containsKey(name + ".verified")) {
				String content = rclone.run("cat", remoteFile(name) + ".verified");
				if (markerContent(size).equals(content)) backups.add(new RemoteBackup(name, size));
				else LOG.warn("Database backup confirmation did not match an uploaded file");
			}
		}
		return backups;
	}

	public void delete(String name) {
		rclone.run("deletefile", remoteFile(name));
		rclone.run("deletefile", remoteFile(name) + ".verified");
	}

	private String markerContent(long size) {
		return "tfhub-database-backup-v1:" + size + "\n";
	}

	private String directory() {
		if (!"tfhub-crypt".equals(properties.getRcloneRemote().trim())) {
			throw new BackupStorageException("Database backups require the encrypted rclone remote");
		}
		return rclone.remotePath("database-backups");
	}

	private String remoteFile(String name) {
		if (!validName(name)) throw new IllegalArgumentException("Invalid database backup name");
		return directory() + "/" + name;
	}

	private boolean validName(String name) {
		return name != null && name.matches("tfhub-db-[0-9]{8}T[0-9]{9}Z-[0-9a-f]{32}\\.dump");
	}

	public record RemoteBackup(String fileName, long size) {}
}

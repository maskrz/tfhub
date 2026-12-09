package pl.tfhub.api.backup;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class PostgresDatabaseDump {
	private final BackupProperties properties;
	private final String jdbcUrl;
	private final String username;
	private final String password;

	public PostgresDatabaseDump(BackupProperties properties, @Value("${spring.datasource.url}") String jdbcUrl,
			@Value("${spring.datasource.username}") String username,
			@Value("${spring.datasource.password}") String password) {
		this.properties = properties;
		this.jdbcUrl = jdbcUrl;
		this.username = username;
		this.password = password;
	}

	public void create(Path dump) throws IOException, InterruptedException {
		run(dump, true);
	}

	public void verify(Path dump) throws IOException, InterruptedException {
		run(dump, false);
	}

	private void run(Path dump, boolean create) throws IOException, InterruptedException {
		URI uri = URI.create(jdbcUrl.substring("jdbc:".length()));
		if (!"postgresql".equals(uri.getScheme()) || uri.getHost() == null
				|| uri.getPath() == null || uri.getPath().length() < 2) {
			throw new BackupStorageException("Database connection configuration is invalid");
		}
		ProcessBuilder builder = create
				? new ProcessBuilder("pg_dump", "--format=custom", "--compress=6", "--no-password",
						"--file", dump.toString())
				: new ProcessBuilder("pg_restore", "--list", dump.toString());
		Map<String, String> env = builder.environment();
		env.put("PGHOST", uri.getHost());
		env.put("PGPORT", Integer.toString(uri.getPort() < 0 ? 5432 : uri.getPort()));
		env.put("PGDATABASE", uri.getPath().substring(1));
		env.put("PGUSER", username);
		env.put("PGPASSWORD", password);
		builder.redirectOutput(ProcessBuilder.Redirect.DISCARD);
		builder.redirectError(ProcessBuilder.Redirect.DISCARD);
		Process process = builder.start();
		try {
			if (!process.waitFor(properties.getCommandTimeoutSeconds(), TimeUnit.SECONDS)) {
				process.destroyForcibly();
				process.waitFor();
				throw new BackupStorageException("Database backup command timed out");
			}
		} catch (InterruptedException exception) {
			process.destroyForcibly();
			throw exception;
		}
		if (process.exitValue() != 0) {
			throw new BackupStorageException(create ? "Database dump failed" : "Database dump validation failed");
		}
	}
}

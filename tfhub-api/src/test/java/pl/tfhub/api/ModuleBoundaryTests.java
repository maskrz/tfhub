package pl.tfhub.api;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** A module uses another module's service, never its repository (docs/backend/architecture.md). */
class ModuleBoundaryTests {

	private static final Path SOURCES = Path.of("src/main/java/pl/tfhub/api");
	private static final Pattern REPOSITORY = Pattern.compile("pl\\.tfhub\\.api\\.(\\w+)(?:\\.\\w+)*\\.repository\\b");

	@Test
	void modulesDoNotUseRepositoriesOfOtherModules() throws IOException {
		List<Path> files;
		try (Stream<Path> paths = Files.walk(SOURCES)) {
			files = paths.filter(path -> path.toString().endsWith(".java")).sorted().toList();
		}
		assertTrue(files.size() > 100, "The backend sources were not found");

		List<String> violations = files.stream()
				.flatMap(file -> violations(SOURCES.relativize(file).getName(0).toString(), file))
				.toList();
		assertEquals(List.of(), violations);
	}

	private static Stream<String> violations(String module, Path file) {
		try {
			return REPOSITORY.matcher(Files.readString(file)).results()
					.filter(match -> !match.group(1).equals(module))
					.map(match -> SOURCES.relativize(file) + " uses the repository of " + match.group(1))
					.distinct();
		} catch (IOException exception) {
			throw new java.io.UncheckedIOException(exception);
		}
	}
}

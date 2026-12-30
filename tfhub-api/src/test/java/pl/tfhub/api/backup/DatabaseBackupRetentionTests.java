package pl.tfhub.api.backup;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class DatabaseBackupRetentionTests {

	@Test
	void keepsThirtyDaysAndTwelveMonthsWhenAppliedEveryNight() {
		LocalDate first = LocalDate.of(2025, 1, 1);
		Set<String> stored = new TreeSet<>();
		for (int day = 0; day < 700; day++) {
			stored.add(name(first.plusDays(day), "010000000"));
			stored = new TreeSet<>(DatabaseBackupRetention.namesToKeep(stored));
		}

		LocalDate last = first.plusDays(699); // 2026-12-01
		List<String> expected = new ArrayList<>();
		for (int day = 0; day < 30; day++) expected.add(name(last.minusDays(day), "010000000"));
		// December and November are among the daily copies; ten earlier month ends remain.
		for (int month = 1; month <= 10; month++) {
			expected.add(name(LocalDate.of(2026, month, 1).plusMonths(1).minusDays(1), "010000000"));
		}
		assertEquals(new TreeSet<>(expected), stored);
	}

	@Test
	void keepsEveryBackupOfTheTwoLatestDaysAndTheNewestOfEarlierDays() {
		LocalDate day = LocalDate.of(2026, 5, 20);
		List<String> names = new ArrayList<>();
		for (int back = 0; back < 3; back++) {
			names.add(name(day.minusDays(back), "010000000"));
			names.add(name(day.minusDays(back), "120000000"));
		}

		Set<String> keep = DatabaseBackupRetention.namesToKeep(names);

		names.remove(name(day.minusDays(2), "010000000"));
		assertEquals(new TreeSet<>(names), new TreeSet<>(keep));
	}

	private String name(LocalDate date, String time) {
		return "tfhub-db-" + date.format(DateTimeFormatter.BASIC_ISO_DATE) + "T" + time + "Z-"
				+ "0".repeat(32) + ".dump";
	}
}

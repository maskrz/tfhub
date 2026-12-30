package pl.tfhub.api.backup;

import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Chooses which database backups to keep: the newest of each of the last 30 days that have a backup, and the newest
 * of each of the last 12 such months. The two latest days keep every backup, so a manual one does not replace the
 * nightly one at once. Days and months are read from the UTC time in the file name.
 */
final class DatabaseBackupRetention {

	static final int DAILY = 30;
	static final int MONTHLY = 12;
	private static final int COMPLETE_DAYS = 2;
	private static final int DATE_START = "tfhub-db-".length();

	private DatabaseBackupRetention() {
	}

	static Set<String> namesToKeep(Collection<String> names) {
		List<String> newestFirst = names.stream().sorted(Comparator.reverseOrder()).toList();
		Set<String> keep = new HashSet<>();
		Set<String> days = new HashSet<>();
		Set<String> months = new HashSet<>();
		for (String name : newestFirst) {
			boolean newestOfDay = days.add(name.substring(DATE_START, DATE_START + 8));
			boolean newestOfMonth = months.add(name.substring(DATE_START, DATE_START + 6));
			if (days.size() <= COMPLETE_DAYS
					|| newestOfDay && days.size() <= DAILY
					|| newestOfMonth && months.size() <= MONTHLY) {
				keep.add(name);
			}
		}
		return keep;
	}
}

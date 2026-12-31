package pl.tfhub.api.training.dto.request;

import java.time.LocalDate;
import java.util.List;
import pl.tfhub.api.common.search.ListSearch;
import pl.tfhub.api.training.enums.TrainingStatus;
import pl.tfhub.api.training.enums.TrainingType;

/** Filters, order and requested part of the trainings list; null filters are not applied. */
public record TrainingSearch(
        String query,
        TrainingStatus status,
        TrainingType trainingType,
        LocalDate fromDate,
        LocalDate toDate,
        List<Long> groupIds,
        Sort sort,
        boolean ascending,
        int offset,
        int limit) {

    public enum Sort { NAME, DATE, GROUP, PARTICIPANTS }

    /** The newest trainings. */
    public static TrainingSearch first() {
        return new TrainingSearch(null, null, null, null, null, null, Sort.DATE, false, 0, ListSearch.DEFAULT_LIMIT);
    }
}

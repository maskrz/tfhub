package pl.tfhub.api.training.dto.response;

import java.util.List;

/** Planned trainings of one day, the most recent overdue ones and the number of all overdue ones. */
public record DueTrainingsResponse(
        List<TrainingListItemResponse> today,
        List<TrainingListItemResponse> overdue,
        long overdueCount) {
}

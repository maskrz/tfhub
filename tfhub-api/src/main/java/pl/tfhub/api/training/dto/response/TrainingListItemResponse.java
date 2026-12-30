package pl.tfhub.api.training.dto.response;

import java.time.LocalDate;
import pl.tfhub.api.training.enums.TrainingStatus;
import pl.tfhub.api.training.enums.TrainingAssignmentType;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.traininggroup.dto.response.TrainingGroupResponse;

public record TrainingListItemResponse(
        long id,
        String name,
        LocalDate trainingDate,
        TrainingGroupResponse trainingGroup,
        long definitionCount,
        long participantCount,
        TrainingStatus status,
        TrainingType trainingType,
        TrainingAssignmentType assignmentType,
        long assignedAthleteCount,
        boolean canManage) {

    public TrainingListItemResponse(long id, String name, LocalDate trainingDate, TrainingGroupResponse trainingGroup,
            long definitionCount, long participantCount, TrainingStatus status, TrainingType trainingType,
            TrainingAssignmentType assignmentType, long assignedAthleteCount) {
        this(id, name, trainingDate, trainingGroup, definitionCount, participantCount, status, trainingType,
                assignmentType, assignedAthleteCount, false);
    }

    public TrainingListItemResponse manageable() {
        return new TrainingListItemResponse(id, name, trainingDate, trainingGroup, definitionCount, participantCount,
                status, trainingType, assignmentType, assignedAthleteCount, true);
    }
}

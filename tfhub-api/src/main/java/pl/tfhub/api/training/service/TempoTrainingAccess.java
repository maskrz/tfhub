package pl.tfhub.api.training.service;

import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.training.entity.Training;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.training.exception.InvalidTrainingRequestException;
import pl.tfhub.api.training.exception.TrainingNotFoundException;
import pl.tfhub.api.training.repository.TrainingAssignmentRepository;

/** Access check for operations that change TEMPO trainings only. */
final class TempoTrainingAccess {

    private TempoTrainingAccess() {
    }

    static void require(
            Training training,
            TrainingAssignmentRepository assignmentRepository,
            AccessScopeService accessScopeService,
            String wrongTypeMessage) {
        if (training.getTrainingType() == TrainingType.TEMPO) {
            accessScopeService.requireGroupAssignment(training.getTrainingGroup().getId());
            return;
        }
        // FREE_TEXT trainings may have no group. Do not reveal the ones the coach cannot access.
        if (!assignmentRepository.canCoachManage(training.getId(), accessScopeService.currentUser().id())) {
            throw new TrainingNotFoundException(training.getId());
        }
        throw new InvalidTrainingRequestException(wrongTypeMessage);
    }
}

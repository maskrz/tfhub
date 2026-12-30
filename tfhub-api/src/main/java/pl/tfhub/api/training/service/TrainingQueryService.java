package pl.tfhub.api.training.service;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.training.dto.response.TrainingListItemResponse;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.training.repository.TrainingListRepository;
import pl.tfhub.api.user.enums.UserRole;

@Service
public class TrainingQueryService {

    private static final Comparator<TrainingListItemResponse> NEWEST_FIRST = Comparator
            .comparing(TrainingListItemResponse::trainingDate,
                    Comparator.nullsFirst(Comparator.<LocalDate>reverseOrder()))
            .thenComparing(TrainingListItemResponse::id, Comparator.reverseOrder());

    private final TrainingListRepository trainingListRepository;
    private final AccessScopeService accessScopeService;

    public TrainingQueryService(
            TrainingListRepository trainingListRepository,
            AccessScopeService accessScopeService) {
        this.trainingListRepository = trainingListRepository;
        this.accessScopeService = accessScopeService;
    }

    @Transactional(readOnly = true)
    public List<TrainingListItemResponse> listTrainings(boolean includeCompleted, TrainingType trainingType) {
        return listTrainings(includeCompleted, trainingType, null, false);
    }

    @Transactional(readOnly = true)
    public List<TrainingListItemResponse> listTrainings(
            boolean includeCompleted,
            TrainingType trainingType,
            YearMonth month,
            boolean includeUndated) {
        var user = accessScopeService.currentUser();
        Map<Long, TrainingListItemResponse> trainings = new LinkedHashMap<>();
        if (user.hasRole(UserRole.ADMIN)) {
            trainingListRepository.findAll(includeCompleted, trainingType, month, includeUndated)
                    .forEach(training -> trainings.put(training.id(), training));
        }
        if (user.hasRole(UserRole.COACH)) {
            trainingListRepository.findForCoach(user.id(), includeCompleted, trainingType, month, includeUndated)
                    .forEach(training -> trainings.put(training.id(), training.manageable()));
        }
        if (user.hasRole(UserRole.ATHLETE)) {
            trainingListRepository.findForAthlete(accessScopeService.currentAthleteId(),
                            includeCompleted, trainingType, month, includeUndated)
                    .forEach(training -> trainings.putIfAbsent(training.id(), training));
        }
        return trainings.values().stream().sorted(NEWEST_FIRST).toList();
    }
}

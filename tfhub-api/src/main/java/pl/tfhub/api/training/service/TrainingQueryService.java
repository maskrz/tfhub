package pl.tfhub.api.training.service;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.common.authorization.AccessScopeService;
import pl.tfhub.api.common.search.ListSearch;
import pl.tfhub.api.common.search.PageResponse;
import pl.tfhub.api.training.dto.request.TrainingSearch;
import pl.tfhub.api.training.dto.response.DueTrainingsResponse;
import pl.tfhub.api.training.dto.response.TrainingListItemResponse;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.training.repository.TrainingListRepository;
import pl.tfhub.api.training.repository.TrainingListRepository.TrainingScope;
import pl.tfhub.api.user.enums.UserRole;

@Service
public class TrainingQueryService {

    private static final int OVERDUE_LIMIT = 5;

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
        return trainingListRepository.find(currentScope(), includeCompleted, trainingType, month, includeUndated);
    }

    @Transactional(readOnly = true)
    public PageResponse<TrainingListItemResponse> searchTrainings(TrainingSearch search) {
        ListSearch.requireValid(search.offset(), search.limit(), search.fromDate(), search.toDate());
        TrainingScope scope = currentScope();
        return new PageResponse<>(
                trainingListRepository.search(scope, search), trainingListRepository.count(scope, search));
    }

    /** Planned trainings of the main panel: those of the given day, and the overdue ones the user can complete. */
    @Transactional(readOnly = true)
    public DueTrainingsResponse dueTrainings(LocalDate date, List<Long> groupIds) {
        var user = accessScopeService.currentUser();
        List<TrainingListItemResponse> today = trainingListRepository.findPlannedOn(currentScope(), date, groupIds);
        if (!user.hasRole(UserRole.COACH)) {
            return new DueTrainingsResponse(today, List.of(), 0);
        }
        return new DueTrainingsResponse(today,
                trainingListRepository.findOverdue(user.id(), date, groupIds, OVERDUE_LIMIT),
                trainingListRepository.countOverdue(user.id(), date, groupIds));
    }

    private TrainingScope currentScope() {
        var user = accessScopeService.currentUser();
        return new TrainingScope(
                user.hasRole(UserRole.ADMIN),
                user.hasRole(UserRole.COACH) ? user.id() : null,
                user.hasRole(UserRole.ATHLETE) ? accessScopeService.currentAthleteId() : null);
    }
}

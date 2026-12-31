package pl.tfhub.api.training.controller;

import java.net.URI;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import pl.tfhub.api.common.search.ListSearch;
import pl.tfhub.api.common.search.PageResponse;
import pl.tfhub.api.training.dto.request.EditTrainingRequest;
import pl.tfhub.api.training.dto.request.TrainingIdsRequest;
import pl.tfhub.api.training.dto.request.TrainingSearch;
import pl.tfhub.api.training.dto.response.BulkTrainingCompletionResponse;
import pl.tfhub.api.training.dto.response.TrainingPrintResponse;
import pl.tfhub.api.training.dto.request.TrainingJsonImportRequest;
import pl.tfhub.api.training.dto.response.TrainingJsonDocumentResponse;
import pl.tfhub.api.training.dto.response.TrainingJsonImportResponse;
import pl.tfhub.api.training.service.TrainingBulkService;
import pl.tfhub.api.training.service.TrainingPrintService;
import pl.tfhub.api.training.service.TrainingJsonImportService;
import pl.tfhub.api.training.service.TrainingJsonTransferService;
import pl.tfhub.api.training.dto.request.CreateTrainingRequest;
import pl.tfhub.api.training.dto.request.CompleteTrainingRequest;
import pl.tfhub.api.training.dto.request.CreateFreeTextTrainingRequest;
import pl.tfhub.api.training.dto.request.EditFreeTextTrainingRequest;
import pl.tfhub.api.training.dto.response.CreateTrainingResponse;
import pl.tfhub.api.training.dto.response.DueTrainingsResponse;
import pl.tfhub.api.training.dto.response.TrainingListItemResponse;
import pl.tfhub.api.training.dto.response.TrainingDetailsResponse;
import pl.tfhub.api.training.dto.response.UpdateTrainingResponse;
import pl.tfhub.api.training.enums.TrainingStatus;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.training.service.TrainingCreationService;
import pl.tfhub.api.training.service.TrainingDetailsService;
import pl.tfhub.api.training.service.TrainingDeletionService;
import pl.tfhub.api.training.service.TrainingCompletionService;
import pl.tfhub.api.training.service.TrainingQueryService;
import pl.tfhub.api.training.service.TrainingUpdateService;
import pl.tfhub.api.training.service.FreeTextTrainingService;

@RestController
@RequestMapping("/api/trainings")
public class TrainingController {

    private final TrainingQueryService trainingQueryService;
    private final TrainingCreationService trainingCreationService;
    private final TrainingUpdateService trainingUpdateService;
    private final TrainingDetailsService trainingDetailsService;
    private final TrainingDeletionService trainingDeletionService;
    private final TrainingCompletionService trainingCompletionService;
    private final FreeTextTrainingService freeTextTrainingService;
    private final TrainingBulkService trainingBulkService;
    private final TrainingPrintService trainingPrintService;
    private final TrainingJsonTransferService trainingJsonTransferService;
    private final TrainingJsonImportService trainingJsonImportService;

    public TrainingController(
            TrainingQueryService trainingQueryService,
            TrainingCreationService trainingCreationService,
            TrainingUpdateService trainingUpdateService,
            TrainingDetailsService trainingDetailsService,
            TrainingDeletionService trainingDeletionService,
            TrainingCompletionService trainingCompletionService,
            FreeTextTrainingService freeTextTrainingService,
            TrainingBulkService trainingBulkService,
            TrainingPrintService trainingPrintService,
            TrainingJsonTransferService trainingJsonTransferService,
            TrainingJsonImportService trainingJsonImportService) {
        this.trainingQueryService = trainingQueryService;
        this.trainingCreationService = trainingCreationService;
        this.trainingUpdateService = trainingUpdateService;
        this.trainingDetailsService = trainingDetailsService;
        this.trainingDeletionService = trainingDeletionService;
        this.trainingCompletionService = trainingCompletionService;
        this.freeTextTrainingService = freeTextTrainingService;
        this.trainingBulkService = trainingBulkService;
        this.trainingPrintService = trainingPrintService;
        this.trainingJsonTransferService = trainingJsonTransferService;
        this.trainingJsonImportService = trainingJsonImportService;
    }

    @PostMapping("/bulk-delete")
    public ResponseEntity<Void> bulkDelete(@Valid @RequestBody TrainingIdsRequest request) {
        trainingBulkService.delete(request.trainingIds());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/bulk-complete")
    public BulkTrainingCompletionResponse bulkComplete(@Valid @RequestBody TrainingIdsRequest request) {
        return trainingBulkService.complete(request.trainingIds());
    }

    @PostMapping("/print-preview")
    public TrainingPrintResponse printPreview(@Valid @RequestBody TrainingIdsRequest request) {
        return trainingPrintService.getPrintData(request.trainingIds());
    }

    @PostMapping("/export")
    public ResponseEntity<byte[]> exportTrainings(@Valid @RequestBody TrainingIdsRequest request) {
        byte[] content = trainingJsonTransferService.export(request);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setContentLength(content.length);
        headers.setContentDisposition(ContentDisposition.attachment().filename("trainings.json").build());
        return ResponseEntity.ok().headers(headers).body(content);
    }

    @PostMapping(path = "/import/validate", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public TrainingJsonDocumentResponse validateTrainingImport(@RequestPart("file") MultipartFile file) {
        return trainingJsonTransferService.validateFile(file);
    }

    @PostMapping(path = "/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public TrainingJsonImportResponse importTrainings(
            @RequestPart("file") MultipartFile file,
            @Valid @RequestPart("metadata") TrainingJsonImportRequest request) {
        return trainingJsonImportService.importFile(file, request);
    }

    @GetMapping
    public List<TrainingListItemResponse> listTrainings(
            @RequestParam(defaultValue = "false") boolean includeCompleted,
            @RequestParam(required = false) TrainingType trainingType,
            @RequestParam(required = false) @DateTimeFormat(pattern = "yyyy-MM") YearMonth month,
            @RequestParam(defaultValue = "false") boolean includeUndated) {
        if (month != null) {
            return trainingQueryService.listTrainings(includeCompleted, trainingType, month, includeUndated);
        }
        return trainingQueryService.listTrainings(includeCompleted, trainingType);
    }

    @GetMapping("/search")
    public PageResponse<TrainingListItemResponse> searchTrainings(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) TrainingStatus status,
            @RequestParam(required = false) TrainingType trainingType,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @RequestParam(required = false) List<Long> groupIds,
            @RequestParam(defaultValue = "DATE") TrainingSearch.Sort sort,
            @RequestParam(defaultValue = "false") boolean ascending,
            @RequestParam(defaultValue = "0") int offset,
            @RequestParam(defaultValue = "" + ListSearch.DEFAULT_LIMIT) int limit) {
        return trainingQueryService.searchTrainings(new TrainingSearch(
                query, status, trainingType, fromDate, toDate, groupIds, sort, ascending, offset, limit));
    }

    @GetMapping("/due")
    public DueTrainingsResponse dueTrainings(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(required = false) List<Long> groupIds) {
        return trainingQueryService.dueTrainings(date, groupIds);
    }

    @GetMapping("/{trainingId}")
    public TrainingDetailsResponse getTraining(@PathVariable long trainingId) {
        return trainingDetailsService.getTraining(trainingId);
    }

    @DeleteMapping("/{trainingId}")
    public ResponseEntity<Void> deleteTraining(@PathVariable long trainingId) {
        trainingDeletionService.deleteTraining(trainingId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping
    public ResponseEntity<CreateTrainingResponse> createTraining(
            @Valid @RequestBody CreateTrainingRequest request) {
        CreateTrainingResponse response = trainingCreationService.createTraining(request);
        return ResponseEntity.created(URI.create("/api/trainings/" + response.id())).body(response);
    }

    @PostMapping("/free-text")
    public ResponseEntity<CreateTrainingResponse> createFreeTextTraining(
            @Valid @RequestBody CreateFreeTextTrainingRequest request) {
        CreateTrainingResponse response = freeTextTrainingService.create(request);
        return ResponseEntity.created(URI.create("/api/trainings/" + response.id())).body(response);
    }

    @PutMapping("/{trainingId}")
    public UpdateTrainingResponse updateTraining(
            @PathVariable long trainingId,
            @Valid @RequestBody EditTrainingRequest request) {
        return trainingUpdateService.updateTraining(trainingId, request);
    }

    @PutMapping("/{trainingId}/free-text")
    public UpdateTrainingResponse updateFreeTextTraining(
            @PathVariable long trainingId,
            @Valid @RequestBody EditFreeTextTrainingRequest request) {
        return freeTextTrainingService.update(trainingId, request);
    }

    @PatchMapping("/{trainingId}/complete")
    public UpdateTrainingResponse markFreeTextTrainingCompleted(@PathVariable long trainingId) {
        return freeTextTrainingService.markCompleted(trainingId);
    }

    @PatchMapping("/{trainingId}/participations")
    public UpdateTrainingResponse completeTraining(
            @PathVariable long trainingId,
            @Valid @RequestBody CompleteTrainingRequest request) {
        return trainingCompletionService.completeTraining(trainingId, request);
    }
}

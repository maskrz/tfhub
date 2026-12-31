package pl.tfhub.api.training.controller;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.result.MockMvcResultMatchers;
import pl.tfhub.api.common.search.PageResponse;
import pl.tfhub.api.training.dto.request.TrainingSearch;
import pl.tfhub.api.training.dto.response.TrainingListItemResponse;
import pl.tfhub.api.training.dto.response.CreateTrainingResponse;
import pl.tfhub.api.training.dto.response.TrainingDetailsResponse;
import pl.tfhub.api.training.dto.response.UpdateTrainingResponse;
import pl.tfhub.api.training.dto.request.CreateFreeTextTrainingRequest;
import pl.tfhub.api.training.dto.request.EditFreeTextTrainingRequest;
import pl.tfhub.api.training.enums.TrainingStatus;
import pl.tfhub.api.training.enums.TrainingAssignmentType;
import pl.tfhub.api.training.enums.TrainingType;
import pl.tfhub.api.training.service.TrainingCreationService;
import pl.tfhub.api.training.service.TrainingCompletionService;
import pl.tfhub.api.training.service.TrainingDetailsService;
import pl.tfhub.api.training.service.TrainingDeletionService;
import pl.tfhub.api.training.service.TrainingQueryService;
import pl.tfhub.api.training.service.TrainingUpdateService;
import pl.tfhub.api.training.service.FreeTextTrainingService;
import pl.tfhub.api.training.service.TrainingBulkService;
import pl.tfhub.api.training.service.TrainingPrintService;
import pl.tfhub.api.training.service.TrainingJsonImportService;
import pl.tfhub.api.training.service.TrainingJsonTransferService;
import pl.tfhub.api.training.dto.response.TrainingJsonDocumentResponse;
import pl.tfhub.api.training.dto.response.TrainingJsonImportResponse;
import pl.tfhub.api.traininggroup.dto.response.TrainingGroupResponse;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(TrainingController.class)
class TrainingControllerTests {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private TrainingQueryService trainingQueryService;

    @MockitoBean
    private TrainingCreationService trainingCreationService;

    @MockitoBean
    private TrainingUpdateService trainingUpdateService;

    @MockitoBean
    private TrainingDetailsService trainingDetailsService;

    @MockitoBean
    private TrainingDeletionService trainingDeletionService;

    @MockitoBean
    private TrainingCompletionService trainingCompletionService;

    @MockitoBean
    private FreeTextTrainingService freeTextTrainingService;

    @MockitoBean
    private TrainingBulkService trainingBulkService;

    @MockitoBean
    private TrainingPrintService trainingPrintService;

    @MockitoBean
    private TrainingJsonTransferService trainingJsonTransferService;

    @MockitoBean
    private TrainingJsonImportService trainingJsonImportService;

    @Test
    void bulkEndpointsValidateIdsAndDelegate() throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings/bulk-delete")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"trainingIds\":[1,2]}"))
                .andExpect(status().isNoContent());
        verify(trainingBulkService).delete(List.of(1L, 2L));
        for (String body : List.of("{\"trainingIds\":[]}", "{\"trainingIds\":[0]}", "{\"trainingIds\":[1.5]}")) {
            mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings/print-preview")
                            .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest());
        }
    }

    @Test
    void exportsSelectedTrainingsAsJsonAttachment() throws Exception {
        byte[] json = "{\"formatVersion\":1,\"trainings\":[]}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        when(trainingJsonTransferService.export(org.mockito.ArgumentMatchers.any())).thenReturn(json);

        mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings/export")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"trainingIds\":[1,2]}"))
                .andExpect(status().isOk())
                .andExpect(MockMvcResultMatchers.content().bytes(json))
                .andExpect(MockMvcResultMatchers.header().string(
                        "Content-Disposition", org.hamcrest.Matchers.containsString("trainings.json")));
    }

    @Test
    void validatesJsonTrainingFileWithoutCreatingTrainings() throws Exception {
        when(trainingJsonTransferService.validateFile(org.mockito.ArgumentMatchers.any()))
                .thenReturn(new TrainingJsonDocumentResponse(1, List.of()));

        mockMvc.perform(MockMvcRequestBuilders.multipart("/api/trainings/import/validate")
                        .file(new MockMultipartFile("file", "trainings.json", "application/json", "{}".getBytes())))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"formatVersion\":1,\"trainings\":[]}", true));
    }

    @Test
    void createsJsonTrainingImportFromFileAndMetadata() throws Exception {
        when(trainingJsonImportService.importFile(
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any()))
                .thenReturn(new TrainingJsonImportResponse(List.of(51L, 52L)));

        mockMvc.perform(MockMvcRequestBuilders.multipart("/api/trainings/import")
                        .file(new MockMultipartFile("file", "trainings.json", "application/json", "{}".getBytes()))
                        .file(new MockMultipartFile(
                                "metadata",
                                "",
                                MediaType.APPLICATION_JSON_VALUE,
                                """
                                        {"formatVersion":1,"trainings":[
                                          {"selected":true,"trainingDate":null,"assignmentType":"GROUP",
                                           "trainingGroupId":3,"athleteIds":[]}
                                        ]}
                                        """.getBytes(java.nio.charset.StandardCharsets.UTF_8))))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"createdTrainingIds\":[51,52],\"createdCount\":2}", true));
    }

    @Test
    void distinguishesOmittedEquipmentFromExplicitNullInFreeTextUpdates() throws Exception {
        when(freeTextTrainingService.update(org.mockito.ArgumentMatchers.eq(43L), org.mockito.ArgumentMatchers.any()))
                .thenReturn(new UpdateTrainingResponse(43));
        String base = """
                {"name":"Session","assignmentType":"GROUP","trainingGroupId":3,"athleteIds":[],
                 "sections":[{"title":"Warmup","content":"Run","sequenceNumber":1}]%s}
                """;
        for (String equipment : List.of("", ",\"equipment\":null", ",\"equipment\":\"Ball\\nBands\"")) {
            mockMvc.perform(MockMvcRequestBuilders.put("/api/trainings/43/free-text")
                            .contentType(MediaType.APPLICATION_JSON).content(base.formatted(equipment)))
                    .andExpect(status().isOk());
        }
        var requests = org.mockito.ArgumentCaptor.forClass(EditFreeTextTrainingRequest.class);
        verify(freeTextTrainingService, org.mockito.Mockito.times(3)).update(
                org.mockito.ArgumentMatchers.eq(43L), requests.capture());
        assertNull(requests.getAllValues().get(0).equipment());
        assertTrue(requests.getAllValues().get(1).equipment().isNull());
        org.junit.jupiter.api.Assertions.assertEquals("Ball\nBands",
                requests.getAllValues().get(2).equipment().textValue());
    }

    @Test
    void createsTrainingAndReturnsItsIdentifierAndLocation() throws Exception {
        when(trainingCreationService.createTraining(org.mockito.ArgumentMatchers.any()))
                .thenReturn(new CreateTrainingResponse(42));

        mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "  Intervals ",
                                  "trainingDate": "2026-11-10",
                                  "trainingGroupId": 3,
                                  "definitions": [{
                                    "name": "Main set",
                                    "sequenceNumber": 1,
                                    "segments": [
                                      {"sequenceNumber": 1, "distanceM": 400, "restAfterSeconds": 60}
                                    ]
                                  }]
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(MockMvcResultMatchers.header().string("Location", "/api/trainings/42"))
                .andExpect(content().json("{\"id\":42}", true));
    }

    @Test
    void rejectsMissingGroupAndEmptyDefinitionsInRequest() throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"Intervals","trainingDate":"2026-11-10","definitions":[]}
                                """))
                .andExpect(status().isBadRequest());
    }

    @Test
    void createsFreeTextTrainingThroughItsDedicatedEndpoint() throws Exception {
        when(freeTextTrainingService.create(org.mockito.ArgumentMatchers.any()))
                .thenReturn(new CreateTrainingResponse(43));

        mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings/free-text")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Trening ogólny",
                                  "trainingDate": "2026-11-10",
                                  "assignmentType": "GROUP",
                                  "trainingGroupId": 3,
                                  "athleteIds": [],
                                  "sections": [
                                    {"title": "Rozgrzewka", "content": "Trucht 10 minut", "sequenceNumber": 1}
                                  ]
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(MockMvcResultMatchers.header().string("Location", "/api/trainings/43"))
                .andExpect(content().json("{\"id\":43}", true));
    }

    @Test
    void rejectsFreeTextTrainingWithoutSections() throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings/free-text")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Trening ogólny",
                                  "trainingDate": "2026-11-10",
                                  "assignmentType": "GROUP",
                                  "trainingGroupId": 3,
                                  "athleteIds": [],
                                  "sections": []
                                }
                                """))
                .andExpect(status().isBadRequest());
    }

    @Test
    void marksFreeTextTrainingCompletedWithoutUsingParticipationEndpoint() throws Exception {
        when(freeTextTrainingService.markCompleted(43)).thenReturn(new UpdateTrainingResponse(43));

        mockMvc.perform(MockMvcRequestBuilders.patch("/api/trainings/43/complete"))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"id\":43}", true));

        verify(freeTextTrainingService).markCompleted(43);
    }

    @Test
    void rejectsDefinitionWithoutSegmentsAndInvalidSegmentValues() throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name":"Intervals","trainingDate":"2026-11-10","trainingGroupId":1,
                                  "definitions":[{"name":"Main","sequenceNumber":1,"segments":[]}]
                                }
                                """))
                .andExpect(status().isBadRequest());
        mockMvc.perform(MockMvcRequestBuilders.post("/api/trainings")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name":"Intervals","trainingDate":"2026-11-10","trainingGroupId":1,
                                  "definitions":[{"name":"Main","sequenceNumber":1,"segments":[
                                    {"sequenceNumber":1,"distanceM":0,"restAfterSeconds":-1}
                                  ]}]
                                }
                                """))
                .andExpect(status().isBadRequest());
    }

    @Test
    void updatesTrainingAndReturnsItsIdentifier() throws Exception {
        when(trainingUpdateService.updateTraining(
                org.mockito.ArgumentMatchers.eq(42L), org.mockito.ArgumentMatchers.any()))
                .thenReturn(new UpdateTrainingResponse(42));

        mockMvc.perform(MockMvcRequestBuilders.put("/api/trainings/42")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Updated session",
                                  "trainingDate": "2026-11-11",
                                  "definitions": [{
                                    "name": "Main set",
                                    "sequenceNumber": 1,
                                    "segments": [{
                                      "sequenceNumber": 1,
                                      "distanceM": 400
                                    }]
                                  }]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"id\":42}", true));

        verify(trainingUpdateService).updateTraining(
                org.mockito.ArgumentMatchers.eq(42L), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void completesTrainingUsingExplicitParticipationOperations() throws Exception {
        when(trainingCompletionService.completeTraining(
                org.mockito.ArgumentMatchers.eq(42L), org.mockito.ArgumentMatchers.any()))
                .thenReturn(new UpdateTrainingResponse(42));

        mockMvc.perform(MockMvcRequestBuilders.patch("/api/trainings/42/participations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "add": [{"definitionId": 5, "athleteId": 11, "executionUpdates": []}],
                                  "update": [],
                                  "removeParticipationIds": []
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"id\":42}", true));

        verify(trainingCompletionService).completeTraining(
                org.mockito.ArgumentMatchers.eq(42L), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void returnsTrainingDetailsFromTheService() throws Exception {
        when(trainingDetailsService.getTraining(42)).thenReturn(
                new TrainingDetailsResponse(
                        42,
                        "Intervals",
                        LocalDate.parse("2026-11-10"),
                        TrainingStatus.PLANNED,
                        new TrainingGroupResponse(3, "Group A"),
                        TrainingAssignmentType.GROUP,
                        List.of(),
                        List.of(),
                        TrainingType.TEMPO,
                        List.of()));

        mockMvc.perform(get("/api/trainings/42"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        {
                          "id": 42,
                          "name": "Intervals",
                          "trainingDate": "2026-11-10",
                          "status": "PLANNED",
                          "trainingGroup": {"id": 3, "name": "Group A"},
                          "assignmentType": "GROUP",
                          "assignedAthletes": [],
                          "definitions": [],
                          "trainingType": "TEMPO",
                          "sections": [],
                          "canManage": false
                        }
                        """, true));

        verify(trainingDetailsService).getTraining(42);
    }

    @Test
    void deletesTrainingAndReturnsNoContent() throws Exception {
        mockMvc.perform(MockMvcRequestBuilders.delete("/api/trainings/42"))
                .andExpect(status().isNoContent())
                .andExpect(content().string(""));

        verify(trainingDeletionService).deleteTraining(42);
    }

    @Test
    void returnsTrainingSummariesFromTheService() throws Exception {
        when(trainingQueryService.listTrainings(false, null)).thenReturn(List.of(
                new TrainingListItemResponse(7, "Intervals", LocalDate.parse("2026-11-10"),
                        new TrainingGroupResponse(3, "Group A"), 2, 12,
                        TrainingStatus.PLANNED, TrainingType.TEMPO, TrainingAssignmentType.GROUP, 0)));

        mockMvc.perform(get("/api/trainings"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        [{
                          "id": 7,
                          "name": "Intervals",
                          "trainingDate": "2026-11-10",
                          "trainingGroup": {"id": 3, "name": "Group A"},
                          "definitionCount": 2,
                          "participantCount": 12,
                          "status": "PLANNED",
                          "trainingType": "TEMPO",
                          "assignmentType": "GROUP",
                          "assignedAthleteCount": 0,
                          "canManage": false
                        }]
                        """, true));

        verify(trainingQueryService).listTrainings(false, null);
    }

    @Test
    void returnsTrainingsOfTheMainPanelAndRequiresAValidDate() throws Exception {
        when(trainingQueryService.dueTrainings(LocalDate.parse("2026-12-31"), List.of(3L, 4L)))
                .thenReturn(new pl.tfhub.api.training.dto.response.DueTrainingsResponse(List.of(), List.of(), 7));

        mockMvc.perform(get("/api/trainings/due").param("date", "2026-12-31").param("groupIds", "3", "4"))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"today\":[],\"overdue\":[],\"overdueCount\":7}", true));
        mockMvc.perform(get("/api/trainings/due")).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/trainings/due").param("date", "31.12.2026")).andExpect(status().isBadRequest());
    }

    @Test
    void searchesTrainingsWithDefaultsAndAllParameters() throws Exception {
        when(trainingQueryService.searchTrainings(TrainingSearch.first())).thenReturn(new PageResponse<>(List.of(), 7));
        when(trainingQueryService.searchTrainings(new TrainingSearch("bieg", TrainingStatus.PLANNED, TrainingType.TEMPO,
                LocalDate.parse("2026-01-01"), LocalDate.parse("2026-12-31"), List.of(3L, 4L),
                TrainingSearch.Sort.NAME, true, 25, 50))).thenReturn(new PageResponse<>(List.of(), 60));

        mockMvc.perform(get("/api/trainings/search")).andExpect(status().isOk())
                .andExpect(content().json("{\"items\":[],\"total\":7}", true));
        mockMvc.perform(get("/api/trainings/search").param("query", "bieg").param("status", "PLANNED")
                        .param("trainingType", "TEMPO").param("fromDate", "2026-01-01").param("toDate", "2026-12-31")
                        .param("groupIds", "3", "4").param("sort", "NAME").param("ascending", "true")
                        .param("offset", "25").param("limit", "50"))
                .andExpect(status().isOk()).andExpect(content().json("{\"items\":[],\"total\":60}", true));
        mockMvc.perform(get("/api/trainings/search").param("sort", "id")).andExpect(status().isBadRequest());
    }

    @Test
    void includesCompletedTrainingsWhenRequested() throws Exception {
        when(trainingQueryService.listTrainings(true, null)).thenReturn(List.of(
                new TrainingListItemResponse(8, "Archived", LocalDate.parse("2026-11-09"),
                        new TrainingGroupResponse(3, "Group A"), 1, 4,
                        TrainingStatus.COMPLETED, TrainingType.TEMPO, TrainingAssignmentType.GROUP, 0)));

        mockMvc.perform(get("/api/trainings").param("includeCompleted", "true"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        [{
                          "id": 8,
                          "name": "Archived",
                          "trainingDate": "2026-11-09",
                          "trainingGroup": {"id": 3, "name": "Group A"},
                          "definitionCount": 1,
                          "participantCount": 4,
                          "status": "COMPLETED",
                          "trainingType": "TEMPO",
                          "assignmentType": "GROUP",
                          "assignedAthleteCount": 0,
                          "canManage": false
                        }]
                        """, true));

        verify(trainingQueryService).listTrainings(true, null);
    }

    @Test
    void filtersTrainingsByTypeWhenRequested() throws Exception {
        when(trainingQueryService.listTrainings(true, TrainingType.FREE_TEXT)).thenReturn(List.of());

        mockMvc.perform(get("/api/trainings")
                        .param("includeCompleted", "true")
                        .param("trainingType", "FREE_TEXT"))
                .andExpect(status().isOk())
                .andExpect(content().json("[]", true));

        verify(trainingQueryService).listTrainings(true, TrainingType.FREE_TEXT);
    }

    @Test
    void retrievesOneCalendarMonthAndOptionallyIncludesUndatedTrainings() throws Exception {
        when(trainingQueryService.listTrainings(true, null, YearMonth.of(2026, 11), true)).thenReturn(List.of(
                new TrainingListItemResponse(9, "Undated", null,
                        new TrainingGroupResponse(3, "Group A"), 0, 0,
                        TrainingStatus.PLANNED, TrainingType.FREE_TEXT, TrainingAssignmentType.GROUP, 0)));

        mockMvc.perform(get("/api/trainings")
                        .param("includeCompleted", "true")
                        .param("month", "2026-11")
                        .param("includeUndated", "true"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        [{
                          "id": 9,
                          "name": "Undated",
                          "trainingDate": null,
                          "trainingGroup": {"id": 3, "name": "Group A"},
                          "definitionCount": 0,
                          "participantCount": 0,
                          "status": "PLANNED",
                          "trainingType": "FREE_TEXT",
                          "assignmentType": "GROUP",
                          "assignedAthleteCount": 0,
                          "canManage": false
                        }]
                        """, true));

        verify(trainingQueryService).listTrainings(true, null, YearMonth.of(2026, 11), true);
    }

    @Test
    void rejectsInvalidCalendarMonth() throws Exception {
        mockMvc.perform(get("/api/trainings").param("month", "2026-13"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void rejectsUnknownTrainingTypeFilter() throws Exception {
        mockMvc.perform(get("/api/trainings").param("trainingType", "UNKNOWN"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void returnsAnEmptyCollectionWhenNoTrainingsAreVisible() throws Exception {
        when(trainingQueryService.listTrainings(false, null)).thenReturn(List.of());

        mockMvc.perform(get("/api/trainings"))
                .andExpect(status().isOk())
                .andExpect(content().json("[]", true));
    }
}

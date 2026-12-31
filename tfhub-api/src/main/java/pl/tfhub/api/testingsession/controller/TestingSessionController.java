package pl.tfhub.api.testingsession.controller;

import jakarta.validation.Valid;
import java.net.URI;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import pl.tfhub.api.common.search.ListSearch;
import pl.tfhub.api.common.search.PageResponse;
import pl.tfhub.api.testingsession.dto.TestingSessionDtos.*;
import pl.tfhub.api.testingsession.service.TestingSessionService;

@RestController
@RequestMapping("/api/testing-sessions")
public class TestingSessionController {
	private final TestingSessionService service;
	public TestingSessionController(TestingSessionService service) { this.service = service; }

	@GetMapping public PageResponse<SessionSummary> list(
			@RequestParam(required = false) String query,
			@RequestParam(required = false) SessionStatus status,
			@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
			@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
			@RequestParam(defaultValue = "DATE") SessionSort sort,
			@RequestParam(defaultValue = "false") boolean ascending,
			@RequestParam(defaultValue = "0") int offset,
			@RequestParam(defaultValue = "" + ListSearch.DEFAULT_LIMIT) int limit) {
		return service.list(new SessionSearch(query, status, fromDate, toDate, sort, ascending, offset, limit));
	}
	@GetMapping("/running") public List<SessionSummary> running() { return service.running(); }
	@GetMapping("/{id}") public Session get(@PathVariable long id) { return service.detail(id); }
	@DeleteMapping("/{id}") public ResponseEntity<Void> delete(@PathVariable long id) {
		service.delete(id);
		return ResponseEntity.noContent().build();
	}
	@PostMapping public ResponseEntity<Session> create(@Valid @RequestBody CreateRequest request) {
		Session session = service.create(request);
		return ResponseEntity.created(URI.create("/api/testing-sessions/" + session.id())).body(session);
	}
	@PostMapping("/{id}/start") public Session start(@PathVariable long id) { return service.start(id); }
	@PatchMapping("/{id}/date") public Session date(@PathVariable long id, @Valid @RequestBody DateRequest request) {
		return service.changeDate(id, request.date());
	}
	@PutMapping("/{id}/owner") public Session owner(@PathVariable long id, @Valid @RequestBody OwnerRequest request) {
		return service.changeOwner(id, request.userId());
	}
	@PostMapping("/{id}/participants") public Session add(@PathVariable long id, @Valid @RequestBody AddParticipantRequest request) {
		return service.addParticipant(id, request);
	}
	@PutMapping("/{id}/participants/order") public Session reorder(@PathVariable long id, @Valid @RequestBody ReorderRequest request) {
		return service.reorder(id, request.participationIds());
	}
	@PatchMapping("/{id}/participants/{participantId}") public Session participant(@PathVariable long id,
			@PathVariable long participantId, @Valid @RequestBody StatusRequest request) {
		return service.participantStatus(id, participantId, request.status());
	}
	@DeleteMapping("/{id}/participants/{participantId}") public Session remove(@PathVariable long id,
			@PathVariable long participantId) {
		return service.removeParticipant(id, participantId);
	}
	@PostMapping("/{id}/participants/{participantId}/attempts") public Session capture(@PathVariable long id,
			@PathVariable long participantId, @Valid @RequestBody CaptureRequest request) {
		return service.capture(id, participantId, request);
	}
	@PutMapping("/{id}/attempts/{attemptId}/measurement") public Session measurement(@PathVariable long id,
			@PathVariable UUID attemptId, @Valid @RequestBody MeasurementRequest request) {
		return service.measurement(id, attemptId, request.rawJson());
	}
	@PostMapping("/{id}/attempts/{attemptId}/decision") public Session decision(@PathVariable long id,
			@PathVariable UUID attemptId, @Valid @RequestBody DecisionRequest request) {
		return service.decision(id, attemptId, request.decision());
	}
	@PostMapping("/{id}/attempts/{attemptId}/acknowledge") public Session acknowledge(@PathVariable long id,
			@PathVariable UUID attemptId) {
		return service.acknowledge(id, attemptId);
	}
	@PostMapping("/{id}/attempts/{attemptId}/abandon") public Session abandon(@PathVariable long id,
			@PathVariable UUID attemptId) {
		return service.abandon(id, attemptId);
	}
	@PostMapping("/{id}/end") public Session end(@PathVariable long id) { return service.end(id); }
}

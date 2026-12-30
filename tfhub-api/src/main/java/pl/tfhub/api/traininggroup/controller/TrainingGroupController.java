package pl.tfhub.api.traininggroup.controller;

import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import pl.tfhub.api.traininggroup.dto.request.SaveTrainingGroupRequest;
import pl.tfhub.api.traininggroup.dto.response.TrainingGroupManagementResponse;
import pl.tfhub.api.traininggroup.dto.response.TrainingGroupResponse;
import pl.tfhub.api.traininggroup.service.TrainingGroupService;

@RestController
@RequestMapping("/api/training-groups")
public class TrainingGroupController {

	private final TrainingGroupService trainingGroupService;

	public TrainingGroupController(TrainingGroupService trainingGroupService) {
		this.trainingGroupService = trainingGroupService;
	}

	@GetMapping("/accessible")
	public List<TrainingGroupResponse> findAccessibleGroups() {
		return trainingGroupService.findAccessibleGroups();
	}

	@GetMapping("/assigned")
	public List<TrainingGroupResponse> findAssignedGroups() {
		return trainingGroupService.findAssignedGroups();
	}

	@GetMapping
	public List<TrainingGroupManagementResponse> findAll() {
		return trainingGroupService.findAll();
	}

	@PostMapping
	public ResponseEntity<TrainingGroupManagementResponse> create(@Valid @RequestBody SaveTrainingGroupRequest request) {
		TrainingGroupManagementResponse response = trainingGroupService.create(request);
		return ResponseEntity.created(URI.create("/api/training-groups/" + response.id())).body(response);
	}

	@PutMapping("/{id}")
	public TrainingGroupManagementResponse update(@PathVariable long id,
			@Valid @RequestBody SaveTrainingGroupRequest request) {
		return trainingGroupService.update(id, request);
	}

	@DeleteMapping("/{id}")
	public ResponseEntity<Void> delete(@PathVariable long id) {
		trainingGroupService.delete(id);
		return ResponseEntity.noContent().build();
	}
}

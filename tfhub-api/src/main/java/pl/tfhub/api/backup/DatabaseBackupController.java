package pl.tfhub.api.backup;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/database-backups")
public class DatabaseBackupController {
	private final DatabaseBackupService service;

	public DatabaseBackupController(DatabaseBackupService service) {
		this.service = service;
	}

	@GetMapping
	public DatabaseBackupService.DatabaseBackupStatus status() {
		return service.status();
	}

	@PostMapping
	@ResponseStatus(HttpStatus.ACCEPTED)
	public void start() {
		service.start();
	}
}

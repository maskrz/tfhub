package pl.tfhub.api.common.exception;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import pl.tfhub.api.test.exception.ContactMatCodeConflictException;
import pl.tfhub.api.test.exception.InvalidTestDefinitionException;
import pl.tfhub.api.testingsession.exception.InvalidTestingSessionRequestException;
import pl.tfhub.api.testingsession.exception.TestingSessionConflictException;
import pl.tfhub.api.testingsession.exception.TestingSessionNotFoundException;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The testing-session page shows these messages, so their status and text must reach the browser. */
class RejectedRequestTests {

	private final MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new ThrowingController())
			.setControllerAdvice(new ApiExceptionHandler())
			.build();

	@Test
	void keepsTheStatusAndTheMessage() throws Exception {
		expect("search", 400, "Invalid search parameters");
		expect("test", 400, "Invalid contact mat code");
		expect("code", 409, "Contact mat code is already assigned");
		expect("session-request", 400, "Nieprawidłowa decyzja.");
		expect("session-conflict", 409, "Test jest nieaktywny.");
		expect("session-missing", 404, "Nie znaleziono danych sesji testowej.");
	}

	private void expect(String problem, int status, String detail) throws Exception {
		mockMvc.perform(get("/problems/{problem}", problem))
				.andExpect(status().is(status))
				.andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
				.andExpect(jsonPath("$.title").value("Request rejected"))
				.andExpect(jsonPath("$.detail").value(detail));
	}

	@RestController
	static class ThrowingController {

		@GetMapping("/problems/{problem}")
		void fail(@PathVariable("problem") String problem) {
			throw switch (problem) {
				case "search" -> new InvalidSearchException();
				case "test" -> new InvalidTestDefinitionException("Invalid contact mat code");
				case "code" -> new ContactMatCodeConflictException("Contact mat code is already assigned");
				case "session-request" -> new InvalidTestingSessionRequestException("Nieprawidłowa decyzja.");
				case "session-conflict" -> new TestingSessionConflictException("Test jest nieaktywny.");
				case "session-missing" -> new TestingSessionNotFoundException();
				default -> new IllegalArgumentException(problem);
			};
		}
	}
}

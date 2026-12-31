package pl.tfhub.api.testingsession.exception;

/** The session does not allow this now. The message is shown to the coach, so it is in Polish. */
public class TestingSessionConflictException extends RuntimeException {

	public TestingSessionConflictException(String message) {
		super(message);
	}
}
